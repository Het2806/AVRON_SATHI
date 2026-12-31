import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import * as db from '@/lib/queries';
import { RiskMatrix } from './More';
import WorkflowCard, { scale, type Flow } from './Workflows';

type Row = { id: string; title: string; details: string | null; due_date: string | null; priority: string; status: string; remarks: string | null };
type P = { onNotice: (m: string) => void };
const kinds = ['risk', 'incident', 'complaint', 'grievance', 'meeting', 'vendor', 'infection', 'biomedical_waste', 'fire_safety', 'facility', 'equipment', 'emergency', 'legal', 'quality_indicator', 'survey'];
const label = (k: string) => k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const box = 'w-full rounded-lg border p-2 text-sm';
const card = 'rounded-xl border bg-white p-4 text-sm';

export default function Registers({ onNotice }: P & { profile: db.Profile | null }) {
  const [kind, setKind] = useState('risk');
  const [rows, setRows] = useState<Row[]>([]);
  const [depts, setDepts] = useState<db.Department[]>([]);
  const [people, setPeople] = useState<db.Profile[]>([]);
  const [search, setSearch] = useState('');
  async function load() {
    const { data, error } = await supabase.from('registers').select('*').eq('kind', kind).order('created_at', { ascending: false });
    if (error) onNotice(error.message); else setRows(data as Row[]);
  }
  useEffect(() => { setRows([]); load(); }, [kind]);
  useEffect(() => { db.fetchDepartments().then(setDepts).catch(() => onNotice('Could not load departments.')); db.fetchMembers().then(setPeople).catch(() => setPeople([])); }, []);
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const el = e.currentTarget;
    const { error } = await supabase.from('registers').insert({ ...Object.fromEntries([...new FormData(el)].filter(([, v]) => v !== '')), kind });
    if (error) onNotice(error.message); else { el.reset(); load(); }
  }
  async function update(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const { error } = await supabase.rpc('update_register', { p_id: id, p_status: f.get('status'), p_remarks: f.get('remarks') });
    if (error) onNotice(error.message); else load();
  }
  return <div className="space-y-4">
    <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Register" className={box}>{kinds.map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
    <form onSubmit={add} className={`${card} grid gap-2 sm:grid-cols-3`}>
      <input name="title" required placeholder={`${label(kind)} title`} className={box} />
      <select name="department_id" aria-label="Department" className={box}><option value="">Department</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
      <select name="owner_id" aria-label="Owner" className={box}><option value="">Responsible person</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
      <input name="due_date" type="date" aria-label="Due date" className={box} />
      <select name="priority" defaultValue="medium" aria-label="Priority" className={box}>{['low', 'medium', 'high', 'critical'].map((p) => <option key={p}>{p}</option>)}</select>
      {kind === 'risk' && <>{scale('likelihood', 'Likelihood (1–5)', true)}{scale('impact', 'Impact (1–5)', true)}<input name="category" placeholder="Risk category" className={box} /></>}
      {kind === 'incident' && <select name="category" aria-label="Incident type" className={box}>{['Clinical', 'Non-clinical', 'Near miss', 'Patient safety', 'Staff safety'].map((t) => <option key={t}>{t}</option>)}</select>}
      <textarea name="details" placeholder="Details (no patient identifiers)" className={box} />
      <button className="rounded-lg bg-[#0b2f7a] p-2 text-white">Add</button>
    </form>
    {kind === 'risk' && <RiskMatrix rows={rows as unknown as Flow[]} />}
    <button onClick={() => window.print()} className="rounded-lg border bg-white px-4 py-2 text-sm print:hidden">Print / Save PDF</button>
    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search this register" className={box} />
    {!rows.length && <p className="text-sm text-gray-500">No records yet.</p>}
    {rows.filter((r) => `${r.title} ${r.details}`.toLowerCase().includes(search.toLowerCase())).map((r) => kind === 'risk' || kind === 'incident' ? <WorkflowCard key={r.id} kind={kind} row={r as unknown as Flow} onDone={load} onNotice={onNotice} /> : <div key={r.id} className={card}>
      <b>{r.title}</b> · {r.priority} · {r.status}{r.due_date && ` · due ${r.due_date}`}
      <p className="text-gray-600">{r.details}</p>{r.remarks && <p>Action: {r.remarks}</p>}
      {r.status !== 'closed' && <form onSubmit={(e) => update(e, r.id)} className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input name="remarks" required placeholder="Action taken / remarks" className={box} />
        <select name="status" className={box}>{['in_progress', 'resolved', 'closed'].map((s) => <option key={s}>{s}</option>)}</select>
        <button className="rounded-lg border px-4">Update</button>
      </form>}
    </div>)}
  </div>;
}

export function Calendar({ onNotice }: P) {
  const [items, setItems] = useState<{ date: string; title: string; type: string }[] | null>(null);
  const [month, setMonth] = useState(new Date().toLocaleDateString('en-CA').slice(0, 7));
  useEffect(() => {
    const sources = [['audits', 'scheduled_date', 'title', 'Audit'], ['capa_records', 'due_date', 'title', 'CAPA'], ['hospital_certificates', 'expiry_date', 'name', 'Certificate'], ['compliance_tasks', 'due_date', 'title', 'Task'], ['record_entries', 'due_date', 'title', 'Record'], ['registers', 'due_date', 'title', 'Register'], ['documents', 'review_due_date', 'title', 'SOP review']];
    Promise.all(sources.map(async ([table, date, title, type]) => {
      const { data, error } = await supabase.from(table).select(`${date}, ${title}`).not(date, 'is', null);
      if (error) throw error;
      return (data as unknown as Record<string, string>[]).map((r) => ({ date: r[date], title: r[title], type }));
    })).then((all) => setItems(all.flat().sort((a, b) => a.date.localeCompare(b.date)))).catch(() => onNotice('Could not load the calendar.'));
  }, []);
  const shown = items?.filter((i) => i.date.startsWith(month));
  return <div className="space-y-3">
    <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" className={box} />
    {!shown ? <p>Loading…</p> : !shown.length ? <p className="text-sm text-gray-500">Nothing scheduled this month.</p> : shown.map((i, n) => <div key={n} className={card}><b>{i.date}</b> · {i.type} · {i.title}</div>)}
  </div>;
}

export function Approvals({ onNotice }: P) {
  const [items, setItems] = useState<{ id: string; title: string; cert: boolean }[] | null>(null);
  async function load() {
    const [a, b] = await Promise.all([supabase.from('record_entries').select('id, title').eq('status', 'open').in('kind', ['evidence', 'document_version', 'capa_note']), supabase.from('hospital_certificates').select('id, name').eq('status', 'pending')]);
    if (a.error || b.error) return onNotice('Could not load approvals.');
    setItems([...a.data.map((r) => ({ id: r.id, title: r.title, cert: false })), ...b.data.map((r) => ({ id: r.id, title: `Certificate: ${r.name}`, cert: true }))]);
  }
  useEffect(() => { load(); }, []);
  async function decide(id: string, cert: boolean, ok: boolean) {
    const { error } = cert ? await supabase.rpc('verify_certificate', { p_id: id, p_approve: ok }) : await supabase.rpc('review_entry', { p_id: id, p_status: ok ? 'approved' : 'rejected' });
    if (error) onNotice(error.message); else load();
  }
  return <div className="space-y-3">
    {!items ? <p>Loading…</p> : !items.length ? <p className="text-sm text-gray-500">Nothing is waiting for approval.</p> : items.map((i) => <div key={i.id} className={`${card} flex flex-wrap items-center justify-between gap-3`}>
      <b>{i.title}</b><span className="flex gap-2"><button onClick={() => decide(i.id, i.cert, true)} className="rounded-lg bg-[#0b8f77] px-4 py-2 text-white">Approve</button><button onClick={() => decide(i.id, i.cert, false)} className="rounded-lg border px-4 py-2">Reject</button></span>
    </div>)}
  </div>;
}
