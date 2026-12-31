import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import * as db from '@/lib/queries';

type P = { profile: db.Profile | null; onNotice: (m: string) => void };
type Ticket = { id: string; ticket_no: number; title: string; description: string; status: string; priority: string; department_id: string; due_at: string | null; created_by: string;
  task_assignments: { user_id: string }[]; ticket_events: { id: number; kind: string; note: string | null; file_path: string | null; created_at: string }[] };
const box = 'rounded-lg border p-2 text-sm';
const done = ['closed', 'rejected'];

export default function Tickets({ profile, onNotice }: P) {
  const [rows, setRows] = useState<Ticket[]>([]);
  const [depts, setDepts] = useState<db.Department[]>([]);
  const [people, setPeople] = useState<db.Profile[]>([]);
  const [view, setView] = useState('All');
  const [dept, setDept] = useState('');
  const me = profile?.id;
  const boss = ['md', 'super_admin', 'hospital_admin', 'department_head'].includes(profile?.role ?? '');

  async function load() {
    const { data, error } = await supabase.from('compliance_tasks').select('*, task_assignments(user_id), ticket_events(*)').order('created_at', { ascending: false });
    if (error) onNotice(error.message); else setRows(data as Ticket[]);
  }
  useEffect(() => { load(); db.fetchDepartments().then(setDepts).catch(() => onNotice('Could not load departments.')); if (boss) db.fetchMembers().then(setPeople).catch(() => onNotice('Could not load staff.')); }, []);
  async function rpc(name: string, args: object) {
    const { error } = await supabase.rpc(name, args);
    if (error) onNotice(error.message); else await load();
    return !error;
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const el = e.currentTarget, f = Object.fromEntries(new FormData(el)) as Record<string, string>;
    if (await rpc('create_ticket', { p_title: f.title, p_description: f.description, p_source: f.source || null, p_target: f.target, p_priority: f.priority, p_due: f.due ? new Date(f.due).toISOString() : null, p_category: f.category })) el.reset();
  }
  async function attach(id: string, file?: File) {
    if (!file) return;
    const path = `${profile?.hospital_id}/${id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g, '_')}`;
    const { error } = await supabase.storage.from('nabh-tickets').upload(path, file);
    if (error) onNotice(error.message); else rpc('ticket_action', { p_id: id, p_status: null, p_note: file.name, p_file: path });
  }
  async function openFile(path: string) {
    const { data, error } = await supabase.storage.from('nabh-tickets').createSignedUrl(path, 60);
    if (error) onNotice(error.message); else window.location.assign(data.signedUrl);
  }

  const views: Record<string, (t: Ticket) => boolean> = {
    'All': () => true,
    'My Created': (t) => t.created_by === me,
    'My Assigned': (t) => t.task_assignments.some((a) => a.user_id === me),
    'Unassigned': (t) => !t.task_assignments.length,
    'Overdue': (t) => !!t.due_at && new Date(t.due_at) < new Date() && !['resolved', ...done].includes(t.status),
    'Pending Approval': (t) => t.status === 'resolved',
    'Completed': (t) => t.status === 'closed',
    'Reopened': (t) => t.status === 'reopened',
  };
  const inDept = rows.filter((t) => !dept || t.department_id === dept);
  const options = <>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</>;

  return <div className="space-y-4">
    <form onSubmit={create} className="grid gap-2 rounded-xl border bg-white p-4 sm:grid-cols-3">
      <input name="title" required placeholder="Task title" className={box} />
      <input name="category" placeholder="Category" className={box} />
      <select name="priority" defaultValue="medium" className={box}>{['critical', 'high', 'medium', 'low'].map((p) => <option key={p}>{p}</option>)}</select>
      <select name="source" className={box}><option value="">Source department</option>{options}</select>
      <select name="target" required className={box}><option value="">Target department</option>{options}</select>
      <input name="due" type="datetime-local" aria-label="Due date and time" className={box} />
      <textarea name="description" placeholder="Detailed description" className={`${box} sm:col-span-3`} />
      <button className="rounded-lg bg-[#0b2f7a] p-2 text-sm text-white">Create task</button>
    </form>
    <div className="flex flex-wrap gap-2">
      <select value={dept} onChange={(e) => setDept(e.target.value)} className={box}><option value="">All departments</option>{options}</select>
      {Object.keys(views).map((v) => <button key={v} onClick={() => setView(v)} className={`rounded-full border px-3 text-xs ${view === v ? 'bg-[#0b2f7a] text-white' : 'bg-white'}`}>{v} ({inDept.filter(views[v]).length})</button>)}
    </div>
    {inDept.filter(views[view]).map((t) => {
      const manages = boss && (profile?.role !== 'department_head' || t.department_id === profile.department_id);
      const assigned = t.task_assignments.some((a) => a.user_id === me);
      const next = manages ? ['accepted', 'in_progress', 'pending', 'on_hold', 'resolved', 'closed', 'reopened', 'rejected', 'escalated']
        : assigned && !done.includes(t.status) ? ['accepted', 'in_progress', 'pending', 'on_hold', 'resolved', 'escalated']
        : t.created_by === me && ['resolved', 'closed'].includes(t.status) ? ['reopened'] : [];
      return <details key={t.id} className="rounded-xl border bg-white p-4">
        <summary className="cursor-pointer text-sm"><b>#{t.ticket_no} {t.title}</b> · {t.priority} · {t.status} · {depts.find((d) => d.id === t.department_id)?.name}{t.due_at && ` · due ${new Date(t.due_at).toLocaleString()}`}</summary>
        <p className="my-2 text-sm">{t.description}</p>
        {t.ticket_events.sort((a, b) => a.id - b.id).map((ev) => <p key={ev.id} className="text-xs text-gray-600">{new Date(ev.created_at).toLocaleString()} · {ev.kind} {ev.note}{ev.file_path && <button onClick={() => openFile(ev.file_path!)} className="ml-2 underline">Open</button>}</p>)}
        <form onSubmit={async (e) => { e.preventDefault(); const el = e.currentTarget, f = new FormData(el); if (await rpc('ticket_action', { p_id: t.id, p_status: f.get('status') || null, p_note: f.get('note'), p_file: null })) el.reset(); }} className="mt-2 flex flex-wrap gap-2">
          <input name="note" placeholder="Comment or remarks" className={box} />
          <select name="status" className={box}><option value="">Comment only</option>{next.map((s) => <option key={s}>{s}</option>)}</select>
          <button className="rounded-lg border px-3 text-sm">Save</button>
          <input type="file" accept="image/*,.pdf,.doc,.docx" onChange={(e) => attach(t.id, e.target.files?.[0])} className="text-xs" />
        </form>
        {manages && <form onSubmit={(e) => { e.preventDefault(); rpc('assign_ticket', { p_id: t.id, p_users: new FormData(e.currentTarget).getAll('u') }); }} className="mt-3 flex flex-wrap gap-3 text-xs">
          {people.filter((p) => profile?.role !== 'department_head' || p.department_id === t.department_id).map((p) => <label key={p.id}><input type="checkbox" name="u" value={p.id} defaultChecked={t.task_assignments.some((a) => a.user_id === p.id)} /> {p.full_name}</label>)}
          <button className="underline">Assign / reassign</button>
        </form>}
      </details>;
    })}
  </div>;
}

const extraRoles = ['nabh_coordinator', 'quality_executive', 'safety_officer', 'internal_auditor', 'fire_safety_officer', 'bmw_coordinator', 'infection_control'];
export function RoleManager({ profile, onNotice }: P) {
  const [people, setPeople] = useState<db.Profile[]>([]);
  const [held, setHeld] = useState<{ user_id: string; role_key: string }[] | null>(null);
  const allowed = ['md', 'super_admin'].includes(profile?.role ?? '');
  const load = async () => {
    const { data, error } = await supabase.from('user_role_assignments').select('user_id, role_key').is('revoked_at', null);
    if (error) onNotice(error.message); else setHeld(data);
  };
  useEffect(() => { if (allowed) { load(); db.fetchMembers().then(setPeople).catch(() => onNotice('Could not load staff.')); } }, []);
  if (!allowed || !held) return null;
  return <div className="mb-5 space-y-2 rounded-xl border bg-white p-4"><h2 className="font-semibold">Additional roles</h2>
    {people.filter((p) => p.id !== profile?.id).map((p) => <form key={p.id} onSubmit={async (e) => { e.preventDefault(); const { error } = await supabase.rpc('set_user_roles', { p_user: p.id, p_roles: new FormData(e.currentTarget).getAll('r') }); onNotice(error ? error.message : 'Roles saved.'); load(); }} className="flex flex-wrap gap-3 text-xs">
      <b className="w-40">{p.full_name}</b>
      {extraRoles.map((r) => <label key={r}><input type="checkbox" name="r" value={r} defaultChecked={held.some((h) => h.user_id === p.id && h.role_key === r)} /> {r.replace(/_/g, ' ')}</label>)}
      <button className="underline">Save</button>
    </form>)}
  </div>;
}
