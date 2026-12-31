import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import * as db from '@/lib/queries';

type Cert = { id: string; name: string; category: string; department_id: string | null; expiry_date: string; days_left: number; status: string; storage_path: string; supersedes_id: string | null };

function level(d: number) {
  if (d < 0) return { key: 'Expired', cls: 'border-red-600 bg-red-50', text: 'EXPIRED – Immediate Renewal Required.' };
  if (d <= 2) return { key: 'Critical', cls: 'border-red-500 shadow-[0_0_14px_#ef4444]', text: 'CRITICAL – Certificate Expiring Within 48 Hours.' };
  if (d <= 7) return { key: 'Urgent', cls: 'border-red-900', text: 'Urgent – Certificate Expires Within 7 Days.' };
  if (d <= 30) return { key: 'Expiring Soon', cls: 'border-yellow-400 bg-yellow-50', text: 'Renewal Required – Expires Within 30 Days.' };
  return { key: 'Valid', cls: 'border-green-500', text: '' };
}
const countdown = (d: number) => d < 0 ? `Expired ${-d} Day${d === -1 ? '' : 's'} Ago` : `${d} Day${d === 1 ? '' : 's'} Remaining`;
const categories = ['NABH', 'Training', 'Calibration', 'Fire Safety', 'License / Permit', 'Maintenance', 'Compliance', 'Other'];
const fields = [['name', 'Certificate name', 'text'], ['nabh_standard', 'NABH chapter / standard', 'text'], ['certificate_number', 'Certificate number', 'text'], ['issuing_authority', 'Issuing authority', 'text'], ['issue_date', 'Issue date', 'date'], ['expiry_date', 'Expiry date', 'date'], ['remarks', 'Remarks', 'text']];
const input = 'w-full rounded-lg border p-2 text-sm';

export default function Certificates({ profile, onNotice }: { profile: db.Profile | null; onNotice: (m: string) => void }) {
  const [rows, setRows] = useState<Cert[]>([]);
  const [departments, setDepartments] = useState<db.Department[]>([]);
  const [filter, setFilter] = useState('All');
  const [renewing, setRenewing] = useState<Cert | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const { data, error } = await supabase.from('certificate_status').select('*').neq('status', 'superseded').order('expiry_date');
    if (error) onNotice(error.message); else setRows(data as Cert[]);
  }
  useEffect(() => { load(); db.fetchDepartments().then(setDepartments).catch(() => onNotice('Could not load departments.')); }, []);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const el = e.currentTarget;
    const form = new FormData(el);
    const file = form.get('file') as File;
    form.delete('file');
    setBusy(true);
    const path = `${profile?.hospital_id}/${profile?.id}/${crypto.randomUUID()}.${file.name.split('.').pop()}`;
    const upload = await supabase.storage.from('nabh-certificates').upload(path, file);
    const error = upload.error ?? (await supabase.from('hospital_certificates').insert({
      ...Object.fromEntries(form), department_id: form.get('department_id') || null, storage_path: path, supersedes_id: renewing?.id ?? null,
    })).error;
    setBusy(false);
    if (error) return onNotice(error.message);
    el.reset(); setRenewing(null); onNotice('Uploaded. Awaiting verification.'); load();
  }
  async function open(path: string) {
    const { data, error } = await supabase.storage.from('nabh-certificates').createSignedUrl(path, 60);
    if (error) onNotice(error.message); else window.location.assign(data.signedUrl);
  }
  async function verify(id: string, approve: boolean) {
    const { error } = await supabase.rpc('verify_certificate', { p_id: id, p_approve: approve });
    if (error) onNotice(error.message); else load();
  }

  const renewalIds = new Set(rows.filter((r) => r.status === 'pending').map((r) => r.supersedes_id));
  const matches = (r: Cert, f: string) => f === 'All' || (f === 'Pending Verification' ? r.status === 'pending'
    : f === 'Renewal In Progress' ? renewalIds.has(r.id) : r.status !== 'rejected' && level(r.days_left).key === f);
  const [canVerify, setCanVerify] = useState(false);
  useEffect(() => { supabase.rpc('can_verify_certificates').then(({ data }) => setCanVerify(data === true)); }, []);

  return <div className="space-y-5">
    <h2 className="text-xl font-semibold">NABH Certificates & Renewal Tracker</h2>
    <div className="flex flex-wrap gap-2">{['All', 'Valid', 'Expiring Soon', 'Urgent', 'Critical', 'Expired', 'Pending Verification', 'Renewal In Progress'].map((f) =>
      <button key={f} onClick={() => setFilter(f)} className={`rounded-full border px-3 py-1 text-xs ${filter === f ? 'bg-[#0b2f7a] text-white' : 'bg-white'}`}>{f} ({rows.filter((r) => matches(r, f)).length})</button>)}</div>
    <form onSubmit={save} className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-3">
      {renewing && <p className="text-sm sm:col-span-3">Renewing: <b>{renewing.name}</b> <button type="button" onClick={() => setRenewing(null)} className="underline">Cancel</button></p>}
      {fields.map(([key, label, type]) => <label key={key} className="text-xs">{label}<input name={key} type={type} required={key === 'name' || type === 'date'} className={input} /></label>)}
      <label className="text-xs">Category<select name="category" className={input}>{categories.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="text-xs">Department<select name="department_id" className={input}><option value="">Hospital-wide</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label className="text-xs">File<input name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx" className={input} /></label>
      <button disabled={busy} className="rounded-lg bg-[#0b2f7a] p-2 text-sm text-white">{busy ? 'Uploading…' : 'Upload certificate'}</button>
    </form>
    {rows.filter((r) => matches(r, filter)).map((r) => { const l = level(r.days_left); return <div key={r.id} className={`rounded-xl border-2 bg-white p-4 ${l.cls}`}>
      <p className="font-semibold">{l.key === 'Critical' && <span className="mr-2 inline-block h-2.5 w-2.5 animate-ping rounded-full bg-red-600" />}{r.name} <span className="text-xs font-normal">· {r.category} · {r.status}</span></p>
      <p className="text-sm">{countdown(r.days_left)} · Expiry {r.expiry_date} {l.text && <b className="block">{l.text}</b>}</p>
      <div className="mt-2 flex gap-4 text-sm underline">
        <button onClick={() => open(r.storage_path)}>View file</button>
        {r.status === 'verified' && <button onClick={async () => { const { error } = await supabase.rpc('create_renewal_task', { p_cert: r.id }); onNotice(error ? error.message : 'Renewal task is in Tasks.'); }}>Create renewal task</button>}
        {r.status === 'verified' && !renewalIds.has(r.id) && <button onClick={() => { setRenewing(r); window.scrollTo(0, 0); }}>Renew</button>}
        {r.status === 'pending' && canVerify && <><button onClick={() => verify(r.id, true)}>Verify</button><button onClick={() => verify(r.id, false)}>Reject</button></>}
      </div>
    </div>; })}
  </div>;
}
