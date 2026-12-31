import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import * as db from '@/lib/queries';

type Kind = 'evidence' | 'document_version' | 'audit_finding' | 'capa_note' | 'training';
type Entry = { id: string; parent_id: string | null; title: string; note: string | null; due_date: string | null; owner_id: string | null; file_path: string | null; status: string };
const config: Record<Kind, { heading: string; table?: string; title: string; note: string }> = {
  evidence: { heading: 'Clause evidence', table: 'clauses', title: 'Evidence title', note: 'Remarks' },
  document_version: { heading: 'Document files & versions', table: 'documents', title: 'Version, e.g. v2', note: 'Change summary' },
  audit_finding: { heading: 'Audit findings', table: 'audits', title: 'Finding', note: 'Observation and action required' },
  capa_note: { heading: 'CAPA analysis & effectiveness', table: 'capa_records', title: 'Root cause / action / effectiveness check', note: 'Details' },
  training: { heading: 'Staff training & competency', title: 'Training topic', note: 'Attendance / assessment result' },
};
const box = 'rounded-lg border p-2 text-sm';

export default function Records({ kind, profile, onNotice }: { kind: Kind; profile: db.Profile | null; onNotice: (m: string) => void }) {
  const c = config[kind];
  const [rows, setRows] = useState<Entry[]>([]);
  const [parents, setParents] = useState<{ id: string; title: string }[]>([]);
  const [people, setPeople] = useState<db.Profile[]>([]);
  const [canReview, setCanReview] = useState(false);
  const [busy, setBusy] = useState(false);
  async function load() {
    const { data, error } = await supabase.from('record_entries').select('*').eq('kind', kind).order('created_at', { ascending: false });
    if (error) onNotice(error.message); else setRows(data as Entry[]);
    if (c.table) { const p = await supabase.from(c.table).select('id, title'); if (p.error) onNotice(p.error.message); else setParents(p.data); }
  }
  useEffect(() => {
    load();
    db.fetchMembers().then(setPeople).catch(() => setPeople([]));
    supabase.rpc('can_verify_certificates').then(({ data }) => setCanReview(data === true));
  }, [kind]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const el = e.currentTarget, form = new FormData(el), file = form.get('file') as File;
    form.delete('file');
    setBusy(true);
    let path: string | null = null;
    if (file.size) {
      path = `${profile?.hospital_id}/${profile?.id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g, '_')}`;
      const up = await supabase.storage.from('nabh-records').upload(path, file);
      if (up.error) { setBusy(false); return onNotice(up.error.message); }
    }
    const values = Object.fromEntries([...form].filter(([, v]) => v !== ''));
    const { error } = await supabase.from('record_entries').insert({ ...values, kind, file_path: path });
    setBusy(false);
    if (error) return onNotice(error.message);
    el.reset(); onNotice('Saved.'); load();
  }
  async function open(p: string) {
    const { data, error } = await supabase.storage.from('nabh-records').createSignedUrl(p, 60);
    if (error) onNotice(error.message); else window.location.assign(data.signedUrl);
  }
  async function review(id: string, status: string) {
    const { error } = await supabase.rpc('review_entry', { p_id: id, p_status: status });
    if (error) onNotice(error.message); else load();
  }
  const name = (id: string | null) => people.find((p) => p.id === id)?.full_name;
  return <section className="mt-6 space-y-3 rounded-2xl border bg-white p-5">
    <h3 className="font-semibold">{c.heading}</h3>
    <form onSubmit={save} className="grid gap-2 sm:grid-cols-3">
      {c.table && <select name="parent_id" required aria-label="Related record" className={box}><option value="">Select record</option>{parents.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select>}
      <input name="title" required placeholder={c.title} className={box} />
      <input name="note" placeholder={c.note} className={box} />
      <select name="owner_id" required={kind === 'training'} aria-label="Owner" className={box}><option value="">{kind === 'training' ? 'Staff member' : 'Action owner'}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
      <input name="due_date" type="date" aria-label="Due date" className={box} />
      <input name="file" type="file" required={kind === 'evidence' || kind === 'document_version'} accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx" className={box} />
      <button disabled={busy} className="rounded-lg bg-[#0b2f7a] p-2 text-xs font-semibold text-white">{busy ? 'Saving…' : 'Add'}</button>
    </form>
    {!rows.length && <p className="text-xs text-gray-500">No records yet.</p>}
    {rows.map((r) => <div key={r.id} className="rounded-lg border p-3 text-sm">
      <b>{r.title}</b> · {r.status}{c.table && ` · ${parents.find((p) => p.id === r.parent_id)?.title ?? ''}`}
      <p className="text-xs text-gray-600">{[r.note, name(r.owner_id), r.due_date && `Due ${r.due_date}`].filter(Boolean).join(' · ')}{r.status === 'open' && r.due_date && r.due_date < new Date().toLocaleDateString('en-CA') && <b className="text-red-700"> · Overdue</b>}</p>
      <div className="flex gap-4 text-xs underline">
        {r.file_path && <button onClick={() => open(r.file_path!)}>View file</button>}
        {canReview && r.status === 'open' && ['approved', 'rejected', 'closed'].map((s) => <button key={s} onClick={() => review(r.id, s)}>{s}</button>)}
      </div>
    </div>)}
  </section>;
}
