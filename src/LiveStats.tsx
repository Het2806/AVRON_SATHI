import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type C = { days_left: number; status: string; supersedes_id: string | null };
type T = { status: string; due_at: string | null; due_date: string | null; department: { name: string } | null };
const finished = ['closed', 'rejected', 'approved', 'resolved'];

export default function LiveStats() {
  const [data, setData] = useState<{ certs: C[]; tasks: T[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    Promise.all([
      supabase.from('certificate_status').select('days_left, status, supersedes_id').neq('status', 'superseded'),
      supabase.from('compliance_tasks').select('status, due_at, due_date, department:departments!compliance_tasks_department_id_fkey(name)'),
    ]).then(([c, t]) => {
      const e = c.error ?? t.error;
      if (e) setError(e.message); else setData({ certs: c.data as C[], tasks: t.data as unknown as T[] });
    });
  }, []);
  if (error) return <p className="text-sm text-red-700">Statistics unavailable: {error}</p>;
  if (!data) return <p className="text-sm">Loading statistics…</p>;

  const live = data.certs.filter((c) => c.status !== 'rejected');
  const within = (min: number, max: number) => live.filter((c) => c.days_left >= min && c.days_left <= max).length;
  const late = (t: T) => !finished.includes(t.status) && (t.due_at ? new Date(t.due_at) < new Date() : !!t.due_date && new Date(t.due_date) < new Date(new Date().toDateString()));
  const stats: [string, number][] = [
    ['Total certificates', data.certs.length], ['Valid', within(31, Infinity)], ['Expiring in 8–30 days', within(8, 30)], ['Expiring in 3–7 days', within(3, 7)],
    ['Critical (0–2 days)', within(0, 2)], ['Expired', within(-Infinity, -1)], ['Pending verification', live.filter((c) => c.status === 'pending').length],
    ['Renewal in progress', live.filter((c) => c.status === 'pending' && c.supersedes_id).length], ['Total tasks', data.tasks.length], ['Overdue tasks', data.tasks.filter(late).length],
  ];
  const departments = [...new Set(data.tasks.map((t) => t.department?.name ?? 'Unknown'))];

  return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{stats.map(([label, value]) => <div key={label} className="rounded-xl border bg-white p-3"><p className="text-xs text-gray-500">{label}</p><p className="text-2xl font-semibold">{value}</p></div>)}</div>
    {departments.length > 0 && <div className="space-y-2 rounded-xl border bg-white p-4"><h3 className="text-sm font-semibold">Department task progress</h3>
      {departments.map((name) => { const all = data.tasks.filter((t) => (t.department?.name ?? 'Unknown') === name); const done = all.filter((t) => finished.includes(t.status) && t.status !== 'rejected').length;
        return <label key={name} className="flex items-center gap-3 text-xs"><span className="w-36">{name}</span><progress className="flex-1" value={done} max={all.length} />{done}/{all.length}</label>; })}
    </div>}
  </div>;
}
