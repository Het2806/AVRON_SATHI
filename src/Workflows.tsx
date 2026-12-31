import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { Files } from './More';

export type Flow = { id: string; title: string; details: string | null; due_date: string | null; status: string; category: string | null; stage: string; likelihood: number | null; impact: number | null;
  residual_likelihood: number | null; residual_impact: number | null; mitigation: string | null; root_cause: string | null; corrective_action: string | null; preventive_action: string | null };
const box = 'w-full rounded-lg border p-2 text-sm';
const level = (s: number) => s >= 15 ? ['Critical', 'bg-red-600 text-white'] : s >= 10 ? ['High', 'bg-orange-500 text-white'] : s >= 5 ? ['Medium', 'bg-yellow-300'] : ['Low', 'bg-green-200'];
const Score = ({ l, i, name }: { l: number | null; i: number | null; name: string }) => l && i ? <span className={`rounded-full px-2 py-1 text-xs ${level(l * i)[1]}`}>{name} {l * i} · {level(l * i)[0]}</span> : null;
export const scale = (name: string, text: string, required = false) => <select name={name} required={required} aria-label={text} className={box}><option value="">{text}</option>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select>;

export default function WorkflowCard({ kind, row, onDone, onNotice }: { kind: string; row: Flow; onDone: () => void; onNotice: (m: string) => void }) {
  const [events, setEvents] = useState<{ id: number; step: string; note: string | null; created_at: string }[]>([]);
  useEffect(() => { supabase.from('register_events').select('id, step, note, created_at').eq('register_id', row.id).order('id').then(({ data }) => setEvents(data ?? [])); }, [row]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const step = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement).value;
    const { error } = await supabase.rpc('advance_register', { p_id: row.id, p_step: step, p: Object.fromEntries(new FormData(e.currentTarget)) });
    if (error) onNotice(error.message); else onDone();
  }
  const button = (value: string, text: string) => <button value={value} className="min-h-11 rounded-lg bg-[#0b2f7a] px-4 text-white">{text}</button>;
  const note = <input name="note" placeholder="Remarks" className={box} />;
  return <div className="space-y-2 rounded-xl border bg-white p-4 text-sm">
    <div className="flex flex-wrap items-center gap-2"><b>{row.title}</b>
      {kind === 'risk' ? <><Score l={row.likelihood} i={row.impact} name="Risk" /><Score l={row.residual_likelihood} i={row.residual_impact} name="Residual" /></> : <span className="rounded-full bg-blue-100 px-2 py-1 text-xs">{row.stage}</span>}
    </div>
    <p className="text-gray-600">{[row.category, row.details, row.due_date && `${kind === 'risk' ? 'Review' : 'Due'} ${row.due_date}`].filter(Boolean).join(' · ')}</p>
    {[['Mitigation', row.mitigation], ['Root cause', row.root_cause], ['Corrective', row.corrective_action], ['Preventive', row.preventive_action]].map(([k, v]) => v && <p key={k}><b>{k}:</b> {v}</p>)}
    <Files id={row.id} closed={row.stage === 'closed'} onNotice={onNotice} />
    {row.stage !== 'closed' && <form onSubmit={submit} className="grid gap-2">
      {kind === 'risk' ? <><textarea name="mitigation" placeholder="Mitigation plan" className={box} />
        <div className="grid gap-2 sm:grid-cols-3">{scale('residual_likelihood', 'Residual likelihood')}{scale('residual_impact', 'Residual impact')}<input name="due_date" type="date" aria-label="Next review date" className={box} /></div>
        {note}<div className="flex flex-wrap gap-2">{button('assess', 'Save assessment')}{button('close', 'Close risk')}</div></>
        : row.stage === 'reported' ? button('investigate', 'Start investigation')
        : row.stage === 'investigating' ? <><textarea name="root_cause" required placeholder="Root cause (5 Whys)" className={box} />{button('root_cause', 'Save root cause')}</>
        : row.stage === 'action' ? <><textarea name="corrective_action" required placeholder="Corrective action" className={box} /><textarea name="preventive_action" required placeholder="Preventive action" className={box} />{button('actions', 'Send for verification')}</>
        : <>{note}<div className="flex flex-wrap gap-2">{button('close', 'Verify and close')}{button('return', 'Return for rework')}</div></>}
    </form>}
    {events.length > 0 && <details><summary>History ({events.length})</summary>{events.map((v) => <p key={v.id} className="text-xs">{new Date(v.created_at).toLocaleString()} · {v.step} {v.note}</p>)}</details>}
  </div>;
}
