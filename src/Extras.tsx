import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import * as db from '@/lib/queries';

/** Official logo: public/logo.png. Shield dikhase jyare file na hoy. */
export function BrandMark({ size = 'regular' }: { size?: 'regular' | 'large' }) {
  const [missing, setMissing] = useState(false);
  const dimensions = size === 'large' ? 'h-14 w-14 rounded-2xl' : 'h-11 w-11 rounded-xl';
  return <div className={`grid ${dimensions} shrink-0 place-items-center overflow-hidden bg-[#0b2f7a] text-white`}>
    {missing ? <ShieldCheck size={21} /> : <img src="/mark.png" alt="Nabh Sathi" onError={() => setMissing(true)} className="h-full w-full bg-white object-contain" />}
  </div>;
}

export function downloadCsv(name: string, rows: (string | number)[][]) {
  const cell = (v: string | number) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

export function ChapterClauseForms({ standards, chapters, onDone, onNotice }: { standards: db.Standard[]; chapters: db.Chapter[]; onDone: () => Promise<void>; onNotice: (m: string) => void }) {
  const box = 'rounded-lg border p-2 text-sm';
  const save = (run: (f: Record<string, string>) => Promise<void>) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    try { await run(Object.fromEntries(new FormData(el)) as Record<string, string>); el.reset(); onNotice('Saved.'); await onDone(); }
    catch (err) { onNotice(db.friendlyError(err)); }
  };
  if (!standards.length) return null;
  return <div className="space-y-3 border-b p-5">
    <form onSubmit={save((f) => db.createChapter(f.standard, f.name, f.code, chapters.length + 1))} className="grid gap-2 sm:grid-cols-4">
      <select name="standard" className={box}>{standards.map((s) => <option key={s.id} value={s.id}>{s.code}</option>)}</select>
      <input name="code" required placeholder="Chapter code" className={box} />
      <input name="name" required placeholder="Chapter name" className={box} />
      <button className="rounded-lg bg-[#0b2f7a] p-2 text-xs font-semibold text-white">Add chapter</button>
    </form>
    {chapters.length > 0 && <form onSubmit={save((f) => db.createClause(f.chapter, f.code, f.title, f.requirement, 'medium', true, f.department || null))} className="grid gap-2 sm:grid-cols-3">
      <select name="chapter" className={box}>{chapters.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select>
      <input name="code" required placeholder="Clause / element code" className={box} />
      <input name="title" required placeholder="Short title" className={box} />
      <input name="requirement" required placeholder="Requirement (approved text)" className={`${box} sm:col-span-2`} />
      <DepartmentSelect className={box} />
      <button className="rounded-lg bg-[#0b2f7a] p-2 text-xs font-semibold text-white">Add clause</button>
    </form>}
  </div>;
}

function DepartmentSelect({ className }: { className: string }) {
  const [list, setList] = useState<db.Department[] | null>(null);
  if (!list) db.fetchDepartments().then((d) => setList((old) => old ?? d)).catch(() => setList([]));
  return <select name="department" className={className}><option value="">Responsible department</option>{list?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>;
}
