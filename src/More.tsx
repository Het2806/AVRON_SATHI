import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export function Files({ id, closed, onNotice }: { id: string; closed: boolean; onNotice: (m: string) => void }) {
  const [files, setFiles] = useState<{ id: string; path: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const load = () => supabase.from('register_files').select('id, path, name').eq('register_id', id).then(({ data }) => setFiles(data ?? []));
  useEffect(() => { load(); }, [id]);
  async function add(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    const hospital = await supabase.rpc('current_hospital_id');
    const path = `${hospital.data}/${id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g, '_')}`;
    const up = await supabase.storage.from('nabh-register').upload(path, file);
    const error = up.error ?? (await supabase.from('register_files').insert({ register_id: id, path, name: file.name })).error;
    setBusy(false); input.value = '';
    if (error) onNotice(error.message); else load();
  }
  async function open(path: string) {
    const { data, error } = await supabase.storage.from('nabh-register').createSignedUrl(path, 60);
    if (error) onNotice(error.message); else window.location.assign(data.signedUrl);
  }
  return <div className="space-y-1">
    {files.map((f) => <button key={f.id} onClick={() => open(f.path)} className="block text-left underline">📎 {f.name}</button>)}
    {!closed && <label className="block text-xs">{busy ? 'Uploading…' : 'Add photo or PDF (no patient faces or identifiers)'}<input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => add(e.currentTarget)} className="block w-full" /></label>}
  </div>;
}

export function RiskMatrix({ rows }: { rows: { likelihood: number | null; impact: number | null; status: string }[] }) {
  return <div className="rounded-xl border bg-white p-4">
    <p className="mb-2 text-sm font-semibold">Open risk matrix (rows: likelihood, columns: impact)</p>
    <div className="grid grid-cols-6 gap-1 text-center text-xs">
      {[5, 4, 3, 2, 1].map((l) => [<b key={l} className="p-2">L{l}</b>, ...[1, 2, 3, 4, 5].map((i) => <span key={`${l}-${i}`} className={`rounded p-2 ${l * i >= 15 ? 'bg-red-500 text-white' : l * i >= 10 ? 'bg-orange-400' : l * i >= 5 ? 'bg-yellow-300' : 'bg-green-200'}`}>{rows.filter((r) => r.status !== 'closed' && r.likelihood === l && r.impact === i).length || ''}</span>)])}
      <span />{[1, 2, 3, 4, 5].map((i) => <b key={i}>I{i}</b>)}
    </div>
  </div>;
}

const sources = [['compliance_tasks', 'title', 'Task'], ['documents', 'title', 'Document'], ['clauses', 'title', 'Clause'], ['hospital_certificates', 'name', 'Certificate'], ['audits', 'title', 'Audit'], ['capa_records', 'title', 'CAPA'], ['record_entries', 'title', 'Evidence / record'], ['registers', 'title', 'Register'], ['profiles', 'full_name', 'Employee']];
export function Search() {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<{ type: string; text: string }[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    let current = true;
    const timer = setTimeout(async () => {
      const like = `%${q.trim().replace(/[%_\\]/g, '\\$&')}%`;
      const all = await Promise.all(sources.map(async ([table, column, type]) => ((await supabase.from(table).select(column).ilike(column, like).limit(8)).data ?? []).map((r) => ({ type, text: (r as unknown as Record<string, string>)[column] }))));
      if (current) setHits(all.flat());
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [q]);
  return <div className="space-y-2">
    <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks, documents, certificates…" className="w-full rounded-lg border p-3" />
    {hits && !hits.length && <p className="text-sm text-gray-500">No matches.</p>}
    {hits?.map((h, n) => <p key={n} className="rounded-lg border bg-white p-3 text-sm"><b>{h.type}</b> · {h.text}</p>)}
  </div>;
}
