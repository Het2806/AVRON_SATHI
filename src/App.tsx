import { BrandMark, ChapterClauseForms, downloadCsv } from './Extras';
import Records from './Records';
import Registers, { Calendar, Approvals } from './Registers';
import { Search as GlobalSearch } from './More';
import LiveStats from './LiveStats';
import Tickets, { RoleManager } from './Tickets';
import Certificates from './Certificates';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertCircle, AlertTriangle, ArrowUpRight, BarChart3, Bell, BookOpenCheck, CalendarDays, Check, Download,
  CheckCircle2, ChevronDown, ClipboardCheck, FileCheck2, FileText, Hospital, LayoutDashboard,
  ListChecks, LockKeyhole, LogOut, Menu, PanelLeftClose, Plus, ShieldCheck,
  Target, UsersRound, X, type LucideIcon,
} from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase } from '@/lib/supabase';
import * as db from '@/lib/queries';
import { canInstallApp, isIos, isStandalone, promptInstall } from '@/lib/pwa';

type ViewKey = 'dashboard' | 'tasks' | 'standards' | 'departments' | 'employees' | 'documents' | 'certificates' | 'audits' | 'capa' | 'reports' | 'activity' | 'training' | 'registers' | 'calendar' | 'approvals' | 'search';
type Screen = 'auth' | 'setup' | 'workspace';

const navSections: { label: string; items: { label: string; key: ViewKey; icon: LucideIcon }[] }[] = [
  { label: 'Workspace', items: [
    { label: 'Overview', key: 'dashboard', icon: LayoutDashboard },
    { label: 'Compliance tasks', key: 'tasks', icon: ClipboardCheck },
    { label: 'Standards & clauses', key: 'standards', icon: BookOpenCheck },
  ] },
  { label: 'Hospital operations', items: [
    { label: 'Departments', key: 'departments', icon: Hospital },
    { label: 'Employees', key: 'employees', icon: UsersRound },
    { label: 'Documents & SOPs', key: 'documents', icon: FileText }, { label: 'Certificates', key: 'certificates', icon: FileText },
  ] },
  { label: 'Assurance', items: [
    { label: 'Registers & safety', key: 'registers', icon: ShieldCheck },
    { label: 'Search', key: 'search', icon: ListChecks },
    { label: 'Calendar', key: 'calendar', icon: CalendarDays },
    { label: 'Approval centre', key: 'approvals', icon: CheckCircle2 },
    { label: 'Internal audits', key: 'audits', icon: ListChecks },
    { label: 'CAPA register', key: 'capa', icon: Target },
    { label: 'Staff training', key: 'training', icon: UsersRound },
    { label: 'Reports', key: 'reports', icon: BarChart3 },
  ] },
];

function App() {
  const [session, setSession] = useState<Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<db.Profile | null>(null);
  const [hospital, setHospital] = useState<db.Hospital | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [screen, setScreen] = useState<Screen>('auth');

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session?.user) {
        try {
          const p = await db.fetchProfile(data.session.user.id);
          if (!mounted) return;
          setProfile(p);
          if (p?.hospital_id) setHospital(await db.fetchHospital(p.hospital_id));
        } catch {
          if (mounted) setProfile(null);
        }
      }
      if (mounted) { setProfileLoading(false); setAuthLoading(false); }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') {
        const password = window.prompt('New password (at least 8 characters)');
        if (password && password.length >= 8) setTimeout(() => supabase.auth.updateUser({ password }).then(({ error }) => window.alert(error ? error.message : 'Password updated.')), 0);
      }
      if (mounted) setSession(nextSession);
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!session?.user) return;
    const p = await db.fetchProfile(session.user.id);
    setProfile(p);
    if (p?.hospital_id) setHospital(await db.fetchHospital(p.hospital_id));
  }, [session?.user?.id]);

  if (authLoading || profileLoading) return <LoadingScreen />;

  if (!session) return <AuthScreen onAuthed={async () => {
    const { data } = await supabase.auth.getSession();
    setSession(data.session);
    if (data.session?.user) {
      const p = await db.fetchProfile(data.session.user.id);
      setProfile(p);
      if (p?.hospital_id) setHospital(await db.fetchHospital(p.hospital_id));
      setScreen(p?.hospital_id ? 'workspace' : 'setup');
    }
  }} />;

  if (screen === 'setup' || (profile && !profile.hospital_id)) {
    return <SetupScreen profile={profile} hospital={hospital} onDone={async () => { await refreshProfile(); setScreen('workspace'); }} />;
  }

  return (
    <Workspace
      profile={profile}
      hospital={hospital}
      onSignOut={async () => { await supabase.auth.signOut(); setSession(null); setProfile(null); setHospital(null); setScreen('auth'); }}
    />
  );
}

function LoadingScreen() {
  return <div className="flex min-h-screen items-center justify-center bg-[#f4f8f9]">
    <div className="flex items-center gap-3 text-[#0b2f7a]">
      <BrandMark />
      <span className="font-display text-xl font-semibold tracking-tight">Nabh Sathi</span>
    </div>
  </div>;
}

function InstallAppControl({ compact = false }: { compact?: boolean }) {
  const [available, setAvailable] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [showIosHint, setShowIosHint] = useState(false);
  const ios = isIos();

  useEffect(() => {
    const refresh = () => {
      setAvailable(canInstallApp());
      setInstalled(isStandalone());
    };
    refresh();
    window.addEventListener('pwa-install-available', refresh);
    window.addEventListener('appinstalled', refresh);
    return () => {
      window.removeEventListener('pwa-install-available', refresh);
      window.removeEventListener('appinstalled', refresh);
    };
  }, []);

  if (installed || (!available && !ios)) return null;
  if (ios) return <div className={compact ? 'px-4 pb-3' : 'mb-6'}>
    <button type="button" onClick={() => setShowIosHint((value) => !value)} className={`flex items-center gap-2 rounded-lg border border-[#c9d9ef] text-xs font-semibold text-[#0b2f7a] transition hover:bg-[#eef5ff] ${compact ? 'w-full px-3 py-2.5' : 'px-3.5 py-2.5'}`}><Download size={15} />Install app</button>
    {showIosHint && <p className="mt-2 max-w-xs text-[11px] leading-5 text-[#9db0c8]">On iPhone or iPad, tap Share, then choose Add to Home Screen.</p>}
  </div>;
  return <button type="button" onClick={async () => { await promptInstall(); setAvailable(false); }} className={`flex items-center gap-2 rounded-lg bg-white text-xs font-semibold text-[#0b2f7a] shadow-sm transition hover:bg-[#eef5ff] ${compact ? 'mx-4 mb-3 px-3 py-2.5' : 'mb-6 px-3.5 py-2.5'}`}><Download size={15} />Install app</button>;
}

function AuthScreen({ onAuthed }: { onAuthed: () => Promise<void> }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'error' | 'info'>('error');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      if (mode === 'signup') {
        if (!fullName.trim()) { setMessage('Please enter your full name.'); setBusy(false); return; }
        if (password.length < 8) { setMessage('Please choose a password of at least 8 characters.'); setBusy(false); return; }
        const { error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: fullName.trim() } } });
        if (error) throw error;
        setMessageTone('info');
        setMessage('Your account has been created. You can sign in now.');
        setMode('signin');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await onAuthed();
      }
    } catch {
      setMessage(db.friendlyError('We could not complete that request. Please check your details and try again.'));
    } finally {
      setBusy(false);
    }
  }

  return <main className="relative flex min-h-screen overflow-hidden bg-[#f4f8f9] text-[#0b2f7a]">
    <div className="absolute -left-32 -top-32 h-96 w-96 rounded-full bg-[#b8e3dc]/50 blur-3xl" />
    <div className="absolute -bottom-40 -right-20 h-[30rem] w-[30rem] rounded-full bg-[#d9eff4]/70 blur-3xl" />
    <section className="relative hidden w-[46%] flex-col justify-between overflow-hidden bg-[#0b2f7a] px-14 py-12 text-white lg:flex">
      <div className="absolute right-[-8rem] top-[-8rem] h-[25rem] w-[25rem] rounded-full border border-white/10" />
      <div className="absolute bottom-[-12rem] left-[-6rem] h-[32rem] w-[32rem] rounded-full border border-[#14b89a]/20" />
      <BrandLockup light large />
      <div className="relative max-w-lg pb-12">
        <p className="mb-5 text-xs font-semibold uppercase tracking-[0.28em] text-[#5fe0c4]">Quality, made visible</p>
        <h1 className="font-display text-5xl font-semibold leading-[1.08] tracking-[-0.04em]">Your Smart Accreditation Partner</h1>
        <p className="mt-6 max-w-md text-base leading-7 text-white/65">Bring standards, evidence, audits, and corrective actions into one calm command centre for AVRON Hospital.</p>
        <p className="mt-10 flex items-center gap-2 text-xs text-white/50"><ShieldCheck size={14} className="text-[#5fe0c4]" /> Manages NABH preparation workflows; does not certify accreditation.</p>
      </div>
      <p className="relative text-xs text-white/35">AVRON Hospital · Internal quality workspace</p>
    </section>
    <section className="relative flex w-full items-center justify-center px-6 py-12 lg:w-[54%]">
      <div className="w-full max-w-md">
        <div className="mb-10 lg:hidden"><BrandLockup large /></div>
        <InstallAppControl />
        <div className="mb-8">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.24em] text-[#0b8f77]">Secure workspace</p>
          <h2 className="font-display text-3xl font-semibold tracking-[-0.03em] text-[#0b2f7a]">{mode === 'signup' ? 'Create your account' : 'Welcome back'}</h2>
          <p className="mt-2 text-sm leading-6 text-[#61747b]">{mode === 'signup' ? 'Create an account, then link it to your hospital.' : 'Sign in to continue to Nabh Sathi.'}</p>
        </div>
        <form onSubmit={submit} className="space-y-5">
          {mode === 'signup' && <Field label="Full name" value={fullName} onChange={setFullName} placeholder="e.g. Priya Shah" />}
          <Field label="Work email" type="email" value={email} onChange={setEmail} placeholder="name@avronhospital.in" />
          <Field label="Password" type="password" value={password} onChange={setPassword} placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'} />
          {message && <div className={`rounded-xl border px-4 py-3 text-sm ${messageTone === 'info' ? 'border-[#c3e4de] bg-[#effaf7] text-[#0a7a66]' : 'border-[#d5e5e7] bg-white text-[#49636a]'}`}>{message}</div>}
          <button disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0b2f7a] text-sm font-semibold text-white shadow-lg shadow-[#0b2f7a]/15 transition hover:bg-[#0a4bb5] disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in securely'}
            {!busy && <ArrowUpRight size={16} />}
          </button>
        </form>
        <button onClick={() => { setMode(mode === 'signup' ? 'signin' : 'signup'); setMessage(''); }} className="mt-6 block w-full text-center text-sm font-medium text-[#0b8f77] hover:text-[#0b2f7a]">
          {mode === 'signup' ? 'Already have an account? Sign in' : 'Need an account? Create one'}
        </button>
        {mode === 'signin' && <button onClick={async () => { if (!email) { setMessage('Enter your email first.'); return; } const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin }); setMessage(error ? error.message : 'If that account exists, a reset link has been sent.'); }} className="mt-3 block w-full text-center text-xs underline">Forgot password?</button>}
        <div className="mt-10 flex items-center justify-center gap-2 text-xs text-[#85979c]"><LockKeyhole size={13} /> Protected hospital workspace</div>
      </div>
    </section>
  </main>;
}

function SetupScreen({ profile, hospital, onDone }: { profile: db.Profile | null; hospital: db.Hospital | null; onDone: () => Promise<void> }) {
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [hName, setHName] = useState('');
  const [hCode, setHCode] = useState('');
  const [adminName, setAdminName] = useState(profile?.full_name && profile.full_name !== 'Hospital User' ? profile.full_name : '');
  const joinEmail = profile?.email ?? '';
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setErr('');
    try {
      await db.registerHospital(hName.trim(), hCode.trim().toLowerCase(), adminName.trim());
      await onDone();
    } catch (e) { setErr(db.friendlyError(e)); } finally { setBusy(false); }
  }

  return <main className="flex min-h-screen items-center justify-center bg-[#f4f8f9] px-6 py-12 text-[#0b2f7a]">
    <div className="w-full max-w-lg rounded-2xl border border-[#dce8e9] bg-white p-8 shadow-xl shadow-[#0b2f7a]/[0.06]">
      <BrandLockup />
      <div className="mt-8 mb-2 flex rounded-xl border border-[#dce8e9] bg-[#f4f8f9] p-1">
        <button onClick={() => setTab('create')} className={`flex-1 rounded-lg px-4 py-2 text-xs font-semibold transition ${tab === 'create' ? 'bg-[#0b2f7a] text-white' : 'text-[#527078]'}`}>Register a new hospital</button>
        <button onClick={() => setTab('join')} className={`flex-1 rounded-lg px-4 py-2 text-xs font-semibold transition ${tab === 'join' ? 'bg-[#0b2f7a] text-white' : 'text-[#527078]'}`}>I was enrolled in one</button>
      </div>
      {tab === 'create' ? <form onSubmit={create} className="mt-6 space-y-5">
        <p className="text-sm leading-6 text-[#61747b]">Registering creates your hospital workspace and makes you its Hospital Administrator. Only do this once for your hospital.</p>
        <Field label="Hospital name" value={hName} onChange={setHName} placeholder="AVRON Hospital" />
        <Field label="Hospital code" value={hCode} onChange={(v) => setHCode(v.toLowerCase())} placeholder="e.g. avron-main" />
        <Field label="Your full name" value={adminName} onChange={setAdminName} placeholder="e.g. Dr. Arjun Mehta" />
        {err && <div className="rounded-xl border border-[#eecac2] bg-[#fdf1ee] px-4 py-3 text-sm text-[#b0503f]">{err}</div>}
        <button disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0b2f7a] text-sm font-semibold text-white shadow-lg shadow-[#0b2f7a]/15 transition hover:bg-[#0a4bb5] disabled:opacity-60">
          {busy ? 'Setting up…' : <>Create hospital workspace <ArrowUpRight size={16} /></>}
        </button>
      </form> : <div className="mt-6 space-y-5">
        <p className="text-sm leading-6 text-[#61747b]">If your Hospital Administrator has already added your email to <strong>{hospital?.name ?? 'the hospital'}</strong>, you are all set. Sign out and sign back in to refresh your access.</p>
        <div className="rounded-xl border border-[#dce8e9] bg-[#f4f8f9] px-4 py-3 text-sm text-[#49636a]">Your account email: <strong>{joinEmail}</strong></div>
        <button onClick={onDone} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0b2f7a] text-sm font-semibold text-white transition hover:bg-[#0a4bb5]">I have been enrolled — continue <ArrowUpRight size={16} /></button>
        <button onClick={async () => { await supabase.auth.signOut(); window.location.reload(); }} className="block w-full text-center text-sm font-medium text-[#0b8f77] hover:text-[#0b2f7a]">Sign out and sign back in</button>
      </div>}
      <p className="mt-6 text-center text-[11px] text-[#85979c]">This portal manages NABH preparation and documentation only. It does not certify accreditation.</p>
    </div>
  </main>;
}

function Field({ label, value, onChange, placeholder, type = 'text' }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; type?: string }) {
  return <label className="block"><span className="mb-2 block text-xs font-semibold uppercase tracking-[0.12em] text-[#5d7178]">{label}</span><input required type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-12 w-full rounded-xl border border-[#d3e0e2] bg-white px-4 text-sm text-[#0b2f7a] outline-none transition placeholder:text-[#a8b5b8] focus:border-[#14b89a] focus:ring-4 focus:ring-[#14b89a]/10" /></label>;
}

function Workspace({ profile, hospital, onSignOut }: { profile: db.Profile | null; hospital: db.Hospital | null; onSignOut: () => void }) {
  const [activeView, setActiveView] = useState<ViewKey>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notice, setNotice] = useState('');

  const role = profile?.role ?? '';
  const [unread, setUnread] = useState(false);
  useEffect(() => { db.fetchNotifications().then((n) => setUnread(n.some((x) => !x.read_at))).catch(() => setUnread(false)); }, [activeView, showNotifications]);
  useEffect(() => { const t = window.setInterval(() => db.fetchNotifications().then((n) => setUnread(n.some((x) => !x.read_at))).catch(() => undefined), 60000); return () => window.clearInterval(t); }, []);
  const activeLabel = useMemo(() => navSections.flatMap((s) => s.items).find((i) => i.key === activeView)?.label ?? 'Overview', [activeView]);

  function navigate(view: ViewKey) { setActiveView(view); setMobileOpen(false); }
  function showNotice(message: string) { setNotice(message); window.setTimeout(() => setNotice(''), 3200); }

  return <div className="min-h-screen bg-[#f4f8f9] text-[#0b2f7a]">
    <div className="flex min-h-screen">
      <Sidebar activeView={activeView} navigate={navigate} collapsed={sidebarCollapsed} mobileOpen={mobileOpen} closeMobile={() => setMobileOpen(false)} profile={profile} hospital={hospital} />
      <div className={`min-w-0 flex-1 transition-[margin] duration-300 lg:ml-[274px] ${sidebarCollapsed ? 'lg:ml-0' : ''}`}>
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-[#e1eaeb] bg-[#f8fbfb]/90 px-3 backdrop-blur-xl sm:px-8">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileOpen(true)} className="hidden rounded-lg p-2"><Menu size={21} /></button>
            <button onClick={() => setSidebarCollapsed(!sidebarCollapsed)} className="hidden rounded-lg p-2 text-[#527078] hover:bg-white lg:block"><PanelLeftClose size={19} className={sidebarCollapsed ? 'rotate-180 transition' : 'transition'} /></button>
            <div><p className="hidden text-xs font-medium text-[#83959a] sm:block">{hospital?.name ?? 'Hospital'} / Quality command centre</p><h1 className="max-w-[45vw] truncate font-display text-lg font-semibold tracking-[-0.02em] sm:text-xl">{activeLabel}</h1></div>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <button onClick={() => setShowNotifications(!showNotifications)} className="relative rounded-lg p-2.5 text-[#527078] transition hover:bg-white"><Bell size={19} />{unread && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full border-2 border-[#f8fbfb] bg-[#ef775f]" />}</button>
            <div className="hidden h-8 w-px bg-[#dce7e8] sm:block" />
            <div className="flex items-center gap-2">
              <div className="grid h-9 w-9 place-items-center rounded-full bg-[#dcefeb] text-xs font-bold text-[#0a7a66]">{(profile?.full_name ?? 'U').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</div>
              <div className="hidden text-left sm:block"><p className="text-xs font-semibold text-[#173f4b]">{profile?.full_name ?? 'User'}</p><p className="text-[10px] text-[#8b9ca0]">{db.roleLabels[role] ?? role}</p></div>
              <button onClick={onSignOut} className="ml-2 rounded-lg p-2 text-[#809499] transition hover:bg-white hover:text-[#0b2f7a]" title="Sign out"><LogOut size={16} /></button>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-[1500px] px-5 pb-24 pt-6 sm:px-8 sm:py-8 sm:pb-24 lg:pb-8">
          {activeView === 'dashboard' ? <Dashboard profile={profile} onNavigate={navigate} />
            : activeView === 'tasks' ? <Tickets profile={profile} onNotice={showNotice} />
            : activeView === 'standards' ? <><StandardsView profile={profile} onNotice={showNotice} /><Records key="evidence" kind="evidence" profile={profile} onNotice={showNotice} /></>
            : activeView === 'departments' ? <DepartmentsView profile={profile} onNotice={showNotice} />
            : activeView === 'employees' ? <><RoleManager profile={profile} onNotice={showNotice} /><EmployeesView profile={profile} onNotice={showNotice} onSignOut={onSignOut} /></>
            : activeView === 'documents' ? <><DocumentsView profile={profile} onNotice={showNotice} /><Records key="document_version" kind="document_version" profile={profile} onNotice={showNotice} /></>
            : activeView === 'certificates' ? <Certificates profile={profile} onNotice={showNotice} />
            : activeView === 'audits' ? <><AuditsView profile={profile} onNotice={showNotice} /><Records key="audit_finding" kind="audit_finding" profile={profile} onNotice={showNotice} /></>
            : activeView === 'capa' ? <><CapaView profile={profile} onNotice={showNotice} /><Records key="capa_note" kind="capa_note" profile={profile} onNotice={showNotice} /></>
            : activeView === 'reports' ? <ReportsView />
            : activeView === 'registers' ? <Registers profile={profile} onNotice={showNotice} />
            : activeView === 'search' ? <GlobalSearch />
            : activeView === 'calendar' ? <Calendar onNotice={showNotice} />
            : activeView === 'approvals' ? <Approvals onNotice={showNotice} />
            : activeView === 'training' ? <Records key="training" kind="training" profile={profile} onNotice={showNotice} />
            : <ActivityView />}
        </main>
      </div>
    </div>
    <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      {([['dashboard', 'Home', LayoutDashboard], ['tasks', 'Tasks', ClipboardCheck], ['certificates', 'Certificates', FileText], ['registers', 'Registers', ShieldCheck]] as const).map(([key, text, Icon]) =>
        <button key={key} onClick={() => navigate(key)} aria-current={activeView === key ? 'page' : undefined} className={`flex min-h-14 flex-col items-center justify-center text-[11px] ${activeView === key ? 'font-semibold text-[#0b2f7a]' : 'text-gray-500'}`}><Icon size={20} />{text}</button>)}
      <button onClick={() => setMobileOpen(true)} className="flex min-h-14 flex-col items-center justify-center text-[11px] text-gray-500"><Menu size={20} />Menu</button>
    </nav>
    {showNotifications && <NotificationPanel close={() => setShowNotifications(false)} onNotice={showNotice} />}
    {notice && <div className="fixed bottom-20 right-3 z-40 lg:bottom-6 lg:right-6 flex max-w-sm items-center gap-3 rounded-xl bg-[#0b2f7a] px-4 py-3 text-sm font-medium text-white shadow-2xl shadow-[#0b2f7a]/25"><CheckCircle2 size={17} className="text-[#5fe0c4]" />{notice}<button onClick={() => setNotice('')} className="ml-2 text-white/50 hover:text-white"><X size={15} /></button></div>}
  </div>;
}

function BrandLockup({ light = false, large = false }: { light?: boolean; large?: boolean }) {
  return <div className="flex items-center gap-3"><BrandMark size={large ? 'large' : 'regular'} /><div><p className={`font-display ${large ? 'text-2xl' : 'text-xl'} font-semibold tracking-tight ${light ? 'text-white' : 'text-[#0b2f7a]'}`}>Nabh Sathi</p><p className={`text-[10px] font-semibold uppercase tracking-[0.18em] ${light ? 'text-white/45' : 'text-[#829398]'}`}>Hospital quality workspace</p></div></div>;
}

function Sidebar({ activeView, navigate, collapsed, mobileOpen, closeMobile, profile, hospital }: { activeView: ViewKey; navigate: (v: ViewKey) => void; collapsed: boolean; mobileOpen: boolean; closeMobile: () => void; profile: db.Profile | null; hospital: db.Hospital | null }) {
  return <><div onClick={closeMobile} className={`fixed inset-0 z-30 bg-[#06163f]/35 backdrop-blur-sm transition lg:hidden ${mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`} />
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-[274px] flex-col bg-[#0b2f7a] text-white transition-transform duration-300 lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'} ${collapsed ? 'lg:w-0 lg:-translate-x-full' : ''}`}>
      <div className="flex h-[76px] items-center justify-between border-b border-white/10 px-6"><BrandLockup light /><button onClick={closeMobile} className="rounded-lg p-2 text-white/50 hover:bg-white/10 lg:hidden"><X size={18} /></button></div>
      <div className="flex items-center gap-3 px-6 py-5">
        <div className="grid h-10 w-10 place-items-center rounded-full bg-[#d5efea] text-sm font-bold text-[#0a7a66]">{(profile?.full_name ?? 'U').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</div>
        <div><p className="text-sm font-semibold">{profile?.full_name ?? 'User'}</p><p className="mt-0.5 text-[11px] text-white/45">{db.roleLabels[profile?.role ?? ''] ?? ''}</p></div>
      </div>
      <nav className="flex-1 space-y-7 overflow-y-auto px-3 py-3">
        {navSections.map((section) => <div key={section.label}>
          <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-white/30">{section.label}</p>
          <div className="space-y-1">{section.items.map((item) => { const Icon = item.icon; const selected = activeView === item.key; return (
            <button key={item.key} onClick={() => navigate(item.key)} className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${selected ? 'bg-white/10 text-white shadow-inner' : 'text-white/55 hover:bg-white/5 hover:text-white'}`}>
              <Icon size={17} strokeWidth={selected ? 2.2 : 1.8} className={selected ? 'text-[#5fe0c4]' : 'text-white/45 group-hover:text-white/80'} /><span className="flex-1">{item.label}</span>
            </button>); })}</div>
        </div>)}
        <div>
          <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-white/30">System</p>
          <button onClick={() => navigate('activity')} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${activeView === 'activity' ? 'bg-white/10 text-white' : 'text-white/55 hover:bg-white/5 hover:text-white'}`}><Activity size={17} /><span>Activity logs</span></button>
        </div>
      </nav>
      <InstallAppControl compact />
      <div className="m-4 rounded-xl border border-white/10 bg-white/5 p-4"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">Workspace</p><p className="mt-1 truncate text-sm font-semibold">{hospital?.name ?? 'Hospital'}</p><p className="mt-0.5 text-[10px] text-white/35">Code · {hospital?.code ?? '—'}</p></div>
    </aside></>;
}

function EmptyState({ icon: Icon, title, hint }: { icon: LucideIcon; title: string; hint: string }) {
  return <div className="flex flex-col items-center justify-center px-6 py-14 text-center"><div className="mb-4 grid h-12 w-12 place-items-center rounded-xl bg-[#eef5f6] text-[#7d979c]"><Icon size={22} /></div><p className="text-sm font-semibold text-[#294d57]">{title}</p><p className="mt-1 max-w-sm text-xs leading-5 text-[#829398]">{hint}</p></div>;
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return <div className="flex flex-col items-center justify-center px-6 py-14 text-center"><div className="mb-4 grid h-12 w-12 place-items-center rounded-xl bg-[#feebe7] text-[#c85e4c]"><AlertCircle size={22} /></div><p className="text-sm font-semibold text-[#294d57]">We could not load this data.</p><p className="mt-1 text-xs text-[#829398]">Check your connection and try again.</p><button onClick={onRetry} className="mt-4 rounded-lg border border-[#cbdcdf] bg-white px-4 py-2 text-xs font-semibold text-[#244a56] hover:border-[#6dbdb4]">Try again</button></div>;
}

function StatusPill({ status }: { status: string }) {
  const map: Record<string, string> = {
    approved: 'bg-[#e5f4ef] text-[#0b8f77]', completed: 'bg-[#e5f4ef] text-[#0b8f77]', closed: 'bg-[#e5f4ef] text-[#0b8f77]', compliant: 'bg-[#e5f4ef] text-[#0b8f77]',
    submitted: 'bg-[#e7f1f6] text-[#4687a4]', pending: 'bg-[#e7f1f6] text-[#4687a4]', pending_verification: 'bg-[#e7f1f6] text-[#4687a4]', in_review: 'bg-[#e7f1f6] text-[#4687a4]',
    rejected: 'bg-[#feebe7] text-[#c85e4c]', overdue: 'bg-[#feebe7] text-[#c85e4c]', non_compliant: 'bg-[#feebe7] text-[#c85e4c]',
    in_progress: 'bg-[#fff3dc] text-[#b27b20]', partially_compliant: 'bg-[#fff3dc] text-[#b27b20]', open: 'bg-[#fff3dc] text-[#b27b20]',
  };
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-bold ${map[status] ?? 'bg-[#eef3f4] text-[#63797f]'}`}>{status.replace(/_/g, ' ')}</span>;
}

function MetricCard({ label, value, detail, icon: Icon, accent }: { label: string; value: string | number; detail?: string; icon: LucideIcon; accent: 'teal' | 'coral' | 'blue' | 'amber' }) {
  const styles = { teal: 'bg-[#e2f3f0] text-[#0b8f77]', coral: 'bg-[#feebe7] text-[#c85e4c]', blue: 'bg-[#e7f1f6] text-[#4687a4]', amber: 'bg-[#fff3dc] text-[#b27b20]' };
  return <div className="rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm shadow-[#0b2f7a]/[0.03] transition hover:-translate-y-0.5 hover:shadow-md">
    <div className="mb-4 flex items-start justify-between"><span className={`grid h-9 w-9 place-items-center rounded-lg ${styles[accent]}`}><Icon size={17} /></span></div>
    <p className="text-xs font-medium text-[#829398]">{label}</p>
    <div className="mt-1 flex items-baseline gap-2"><p className="font-display text-3xl font-semibold tracking-[-0.04em] text-[#0b2f7a]">{value}</p>{detail && <span className="text-[10px] text-[#9aa9ac]">{detail}</span>}</div>
  </div>;
}

function NotificationPanel({ close, onNotice }: { close: () => void; onNotice: (m: string) => void }) {
  const [items, setItems] = useState<db.NotificationRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    db.fetchNotifications().then(setItems).catch(() => setFailed(true));
  }, []);
  async function markRead(id: string) {
    await db.markNotificationRead(id);
    setItems((prev) => prev?.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)) ?? null);
    onNotice('Notification marked as read.');
  }
  const unread = items?.filter((n) => !n.read_at).length ?? 0;
  return <div className="fixed right-3 top-[70px] z-40 w-[340px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-[#dce8e9] bg-white shadow-2xl shadow-[#0b2f7a]/15">
    <div className="flex items-center justify-between border-b border-[#edf2f2] px-5 py-4"><div><p className="text-sm font-semibold">Notifications</p><p className="mt-0.5 text-[10px] text-[#99a8ab]">{items ? `${unread} unread` : 'Loading…'}</p></div><button onClick={close} className="rounded-md p-1.5 text-[#91a2a6] hover:bg-[#f4f8f8]"><X size={15} /></button></div>
    <div className="max-h-[60vh] divide-y divide-[#edf2f2] overflow-y-auto">
      {failed && <p className="px-5 py-6 text-xs text-[#c85e4c]">Could not load notifications. Try again later.</p>}
      {items && items.length === 0 && <p className="px-5 py-6 text-xs text-[#829398]">You have no notifications yet. Task assignments and review outcomes will appear here.</p>}
      {items?.map((n) => <div key={n.id} className="flex gap-3 px-5 py-4">
        <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-[#cfdedd]' : n.type === 'urgent' ? 'bg-[#ef775f]' : n.type === 'warning' ? 'bg-[#e7b35d]' : n.type === 'success' ? 'bg-[#61b7ac]' : 'bg-[#4687a4]'}`} />
        <div className="min-w-0 flex-1"><p className="text-xs font-semibold text-[#294d57]">{n.title}</p><p className="mt-1 text-[11px] leading-4 text-[#809297]">{n.body}</p><p className="mt-2 text-[10px] text-[#a2afb2]">{new Date(n.created_at).toLocaleString()}</p></div>
        {!n.read_at && <button onClick={() => markRead(n.id)} className="self-center rounded-md p-1.5 text-[#91a2a6] hover:bg-[#f4f8f8] hover:text-[#0b8f77]" title="Mark read"><Check size={14} /></button>}
      </div>)}
    </div>
  </div>;
}

function Dashboard({ profile, onNavigate }: { profile: db.Profile | null; onNavigate: (v: ViewKey) => void }) {
  const [data, setData] = useState<{ tasks: db.Task[]; standards: db.Standard[]; chapters: db.Chapter[]; clauses: db.Clause[]; capas: db.Capa[]; activity: db.ActivityRow[]; departments: db.Department[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [tasks, standards, capas, activity, departments] = await Promise.all([db.fetchTasks(), db.fetchStandards(), db.fetchCapas(), db.fetchActivity(), db.fetchDepartments()]);
      const chapters = (await Promise.all(standards.map((s) => db.fetchChapters(s.id)))).flat();
      const clauses = await db.fetchClauses(chapters.map((c) => c.id));
      setData({ tasks, standards, chapters, clauses, capas, activity, departments });
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const total = data?.clauses.length ?? 0;
  const compliant = data?.clauses.filter((c) => c.compliance_status === 'compliant').length ?? 0;
  const partial = data?.clauses.filter((c) => c.compliance_status === 'partially_compliant').length ?? 0;
  const readiness = total > 0 ? Math.round((compliant / total) * 100) : 0;
  const openTasks = data?.tasks.filter((t) => !['approved', 'completed', 'closed', 'rejected', 'resolved'].includes(t.status)) ?? [];
  const overdue = openTasks.filter((t) => t.due_at ? new Date(t.due_at) < new Date() : !!t.due_date && new Date(t.due_date) < new Date(new Date().toDateString()));
  const openCapas = data?.capas.filter((c) => !['closed'].includes(c.status)) ?? [];

  const deptMap = new Map<string, { total: number; done: number }>();
  data?.clauses.forEach((c) => {
    if (!c.responsible_department_id) return;
    const entry = deptMap.get(c.responsible_department_id) ?? { total: 0, done: 0 };
    entry.total += 1;
    if (c.compliance_status === 'compliant') entry.done += 1;
    deptMap.set(c.responsible_department_id, entry);
  });

  const trend = (data?.chapters ?? []).map((ch) => {
    const list = data?.clauses.filter((c) => c.chapter_id === ch.id) ?? [];
    return { month: ch.code, score: list.length ? Math.round((list.filter((c) => c.compliance_status === 'compliant').length / list.length) * 100) : 0 };
  });

  if (failed) return <LoadError onRetry={load} />;

  return <div className="space-y-7 animate-in">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p className="mb-2 text-sm font-medium text-[#0b8f77]">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        <h2 className="font-display text-3xl font-semibold tracking-[-0.04em] text-[#0b2f7a] sm:text-4xl">Welcome, {(profile?.full_name ?? 'User').split(' ')[0]}.</h2>
        <p className="mt-2 text-sm text-[#71858b]">Live readiness across your hospital's NABH preparation.</p>
      </div>
      <button onClick={() => onNavigate('reports')} className="flex items-center gap-2 rounded-lg bg-[#0b2f7a] px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-[#0b2f7a]/10 transition hover:bg-[#0a4bb5]"><FileCheck2 size={15} />Open reports</button>
    </div>
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <MetricCard label="Overall readiness" value={`${readiness}%`} detail={`${compliant} of ${total} clauses compliant`} icon={ShieldCheck} accent="teal" />
      <MetricCard label="Open tasks" value={openTasks.length} detail={`${overdue.length} overdue`} icon={ClipboardCheck} accent="coral" />
      <MetricCard label="Partially compliant" value={partial} detail="clauses need evidence" icon={AlertTriangle} accent="amber" />
      <MetricCard label="Active CAPAs" value={openCapas.length} detail="improvement actions" icon={Target} accent="blue" />
    </div>
    <LiveStats />
    <div className="grid gap-5 xl:grid-cols-[1.45fr_1fr]">
      <section className="rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm shadow-[#0b2f7a]/[0.03] sm:p-6">
        <div className="mb-6 flex items-start justify-between"><div><p className="text-sm font-semibold text-[#0b2f7a]">NABH chapter compliance</p><p className="mt-1 text-xs text-[#89999d]">Compliant clause share by chapter</p></div></div>
        {total === 0 ? <EmptyState icon={BarChart3} title="No compliance data yet" hint="Add NABH standards and clauses first — then this chart fills in automatically." /> : <div className="h-[260px] w-full"><ResponsiveContainer width="100%" height="100%"><AreaChart data={trend} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}><defs><linearGradient id="scoreFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0b8f77" stopOpacity={0.22} /><stop offset="100%" stopColor="#0b8f77" stopOpacity={0} /></linearGradient></defs><CartesianGrid vertical={false} stroke="#edf2f2" /><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: '#91a0a4', fontSize: 11 }} dy={10} /><YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{ fill: '#91a0a4', fontSize: 10 }} tickFormatter={(v: number) => `${v}%`} /><Tooltip contentStyle={{ border: '1px solid #dce8e9', borderRadius: 10, fontSize: 12 }} formatter={(v) => [`${Number(v ?? 0)}%`, '']} /><Area type="monotone" dataKey="score" stroke="#0b8f77" strokeWidth={2.5} fill="url(#scoreFill)" dot={{ r: 3, fill: '#fff', stroke: '#0b8f77', strokeWidth: 2 }} activeDot={{ r: 5 }} /></AreaChart></ResponsiveContainer></div>}
      </section>
      <section className="rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm shadow-[#0b2f7a]/[0.03] sm:p-6">
        <div className="mb-6 flex items-start justify-between"><div><p className="text-sm font-semibold text-[#0b2f7a]">Department pulse</p><p className="mt-1 text-xs text-[#89999d]">Compliant clauses by responsible department</p></div><button onClick={() => onNavigate('departments')} className="text-xs font-semibold text-[#0b8f77] hover:text-[#0b2f7a]">View all</button></div>
        {deptMap.size === 0 ? <EmptyState icon={Hospital} title="No department mapping yet" hint="Assign responsible departments to clauses to see readiness by area." /> : <div className="space-y-5">{[...deptMap.entries()].slice(0, 6).map(([deptId, v]) => {
          const pct = v.total ? Math.round((v.done / v.total) * 100) : 0;
          return <div key={deptId}><div className="mb-2 flex items-center justify-between text-xs"><span className="font-semibold text-[#294d57]">{data?.departments.find((d) => d.id === deptId)?.name ?? 'Unknown'}</span><span className="font-bold text-[#0b2f7a]">{pct}% <span className="ml-1 font-normal text-[#a0adb0]">/ {v.total} clauses</span></span></div><div className="h-2 overflow-hidden rounded-full bg-[#edf3f3]"><div className="h-full rounded-full bg-[#14b89a]" style={{ width: `${pct}%` }} /></div></div>;
        })}</div>}
      </section>
    </div>
    <div className="grid gap-5 xl:grid-cols-[1.45fr_1fr]">
      <section className="overflow-hidden rounded-2xl border border-[#dce8e9] bg-white shadow-sm shadow-[#0b2f7a]/[0.03]">
        <div className="flex items-center justify-between border-b border-[#edf2f2] px-5 py-5 sm:px-6"><div><p className="text-sm font-semibold text-[#0b2f7a]">Priority tasks</p><p className="mt-1 text-xs text-[#89999d]">Items needing review or action</p></div><button onClick={() => onNavigate('tasks')} className="flex items-center gap-1 text-xs font-semibold text-[#0b8f77] hover:text-[#0b2f7a]">Open task board <ArrowUpRight size={14} /></button></div>
        {!data ? <p className="px-6 py-10 text-center text-xs text-[#829398]">Loading tasks…</p> : openTasks.length === 0 ? <EmptyState icon={ClipboardCheck} title="No open tasks" hint="Create a compliance task to get started." /> : <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-left"><thead><tr className="border-b border-[#edf2f2] text-[10px] font-bold uppercase tracking-[0.12em] text-[#9aabad]"><th className="px-5 py-3 font-semibold sm:px-6">Task</th><th className="px-3 py-3 font-semibold">Priority</th><th className="px-3 py-3 font-semibold">Due</th><th className="px-3 py-3 font-semibold">Status</th></tr></thead><tbody>{openTasks.slice(0, 5).map((t) => <tr key={t.id} className="border-b border-[#f0f4f4] last:border-0 transition hover:bg-[#fbfdfd]"><td className="px-5 py-3.5 sm:px-6"><p className="text-xs font-semibold text-[#294d57]">{t.title}</p><p className="mt-1 text-[10px] text-[#a0adb0]">{t.department?.name ?? '—'}</p></td><td className="px-3 py-3.5 text-xs text-[#63797f]">{t.priority}</td><td className="px-3 py-3.5 text-xs text-[#63797f]">{t.due_date ?? '—'}</td><td className="px-3 py-3.5"><StatusPill status={t.status} /></td></tr>)}</tbody></table></div>}
      </section>
      <section className="rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm shadow-[#0b2f7a]/[0.03] sm:p-6">
        <div className="mb-5 flex items-center justify-between"><div><p className="text-sm font-semibold text-[#0b2f7a]">Recent activity</p><p className="mt-1 text-xs text-[#89999d]">Latest workspace updates</p></div><button onClick={() => onNavigate('activity')} className="rounded-lg p-2 text-[#91a2a6] hover:bg-[#f4f8f8]"><ArrowUpRight size={16} /></button></div>
        {!data ? <p className="py-6 text-center text-xs text-[#829398]">Loading…</p> : data.activity.length === 0 ? <EmptyState icon={Activity} title="No activity yet" hint="Workflow changes will appear here as your team works." /> : <div className="space-y-4">{data.activity.slice(0, 5).map((a) => <div key={a.id} className="flex gap-3"><div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#e7f1f6] text-[10px] font-bold text-[#4687a4]"><Activity size={13} /></div><div className="min-w-0 flex-1"><p className="text-xs leading-5 text-[#5a7279]"><strong className="font-semibold text-[#294d57]">{a.action.replace(/_/g, ' ')}</strong> · {a.entity_type.replace(/_/g, ' ')}</p><p className="mt-0.5 text-[10px] text-[#a1afb2]">{new Date(a.created_at).toLocaleString()}</p></div></div>)}</div>}
      </section>
    </div>
  </div>;
}

export function TasksView({ profile, onNotice }: { profile: db.Profile | null; onNotice: (m: string) => void }) {
  const [tasks, setTasks] = useState<db.Task[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', priority: 'medium', due_date: '', assignee_id: '' });
  const [departments, setDepartments] = useState<db.Department[]>([]);
  const [members, setMembers] = useState<db.Profile[]>([]);
  const [assignments, setAssignments] = useState<db.Assignment[]>([]);
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const manager = db.isManagerRole(profile?.role);

  const load = useCallback(async () => {
    setFailed(false);
    try { setTasks(await db.fetchTasks()); setAssignments(await db.fetchAssignments()); } catch { setFailed(true); }
  }, []);
  useEffect(() => {
    load();
    db.fetchDepartments().then(setDepartments).catch(() => setDepartments([]));
    if (manager) db.fetchMembers().then(setMembers).catch(() => setMembers([]));
  }, [load, manager]);

  const assigneeByTask = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of assignments) {
      const name = members.find((m) => m.id === a.user_id)?.full_name;
      if (name) map.set(a.task_id, name);
    }
    return map;
  }, [assignments, members]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!departments[0]) { setFormErr('Add a department first.'); return; }
    setBusy(true); setFormErr('');
    try {
      const taskId = await db.createTask(form.title.trim(), form.description.trim(), departments[0].id, form.priority, form.due_date || null, null);
      if (taskId && form.assignee_id) {
        await db.assignTask(taskId, form.assignee_id, form.due_date || null);
      }
      onNotice(form.assignee_id ? 'Task created and assigned.' : 'Compliance task created.');
      setShowForm(false); setForm({ title: '', description: '', priority: 'medium', due_date: '', assignee_id: '' });
      await load();
    } catch (err) { setFormErr(db.friendlyError(err)); } finally { setBusy(false); }
  }

  async function advance(task: db.Task) {
    const next = task.status === 'not_started' ? 'in_progress' : 'submitted';
    try { await db.updateTaskStatus(task.id, next); await load(); onNotice(`Task marked ${next.replace('_', ' ')}.`); }
    catch { onNotice('You do not have permission to change this task.'); }
  }

  return <ViewShell eyebrow="Compliance operations" title="Compliance task board" description="Assign, track, and review evidence across active NABH clauses." actionLabel={manager ? 'Create task' : undefined} onAction={() => setShowForm(!showForm)} icon={ClipboardCheck}
    stats={[{ label: 'Total tasks', value: tasks?.length ?? 0 }, { label: 'In progress', value: tasks?.filter((t) => t.status === 'in_progress').length ?? 0 }, { label: 'Submitted for review', value: tasks?.filter((t) => t.status === 'submitted').length ?? 0 }]}
    content={<>
      {showForm && manager && <form onSubmit={submit} className="mb-6 space-y-4 rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm">
        <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Task title" className="h-11 w-full rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
        <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description (optional)" className="min-h-20 w-full rounded-lg border border-[#d3e0e2] p-3 text-sm outline-none focus:border-[#14b89a]" />
        <div className="grid gap-4 sm:grid-cols-3">
          <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select>
          <select value={departments[0]?.id ?? ''} disabled className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none"><option>{departments[0]?.name ?? 'No department'}</option></select>
          <input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none" />
        </div>
        <select value={form.assignee_id} onChange={(e) => setForm({ ...form, assignee_id: e.target.value })} className="h-11 w-full rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none">
          <option value="">Assign to… (optional)</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.full_name} — {db.roleLabels[m.role] ?? m.role}</option>)}
        </select>
        {formErr && <p className="text-xs text-[#c85e4c]">{formErr}</p>}
        <button disabled={busy} className="h-10 rounded-lg bg-[#0b2f7a] px-4 text-xs font-semibold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Create task'}</button>
      </form>}
      {failed ? <LoadError onRetry={load} /> : tasks === null ? <p className="py-14 text-center text-xs text-[#829398]">Loading tasks…</p> : tasks.length === 0 ? <EmptyState icon={ClipboardCheck} title="No compliance tasks yet" hint={manager ? 'Create the first task to begin tracking NABH preparation work.' : 'Tasks assigned to you will appear here.'} /> : <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left"><thead><tr className="border-b border-[#edf2f2] text-[10px] font-bold uppercase tracking-[0.12em] text-[#9aabad]"><th className="px-5 py-3 font-semibold sm:px-6">Task</th><th className="px-3 py-3 font-semibold">Department</th><th className="px-3 py-3 font-semibold">Assigned to</th><th className="px-3 py-3 font-semibold">Priority</th><th className="px-3 py-3 font-semibold">Due</th><th className="px-3 py-3 font-semibold">Status</th><th className="px-3 py-3" /></tr></thead><tbody>{tasks.map((t) => <tr key={t.id} className="border-b border-[#f0f4f4] last:border-0 transition hover:bg-[#fbfdfd]">
        <td className="px-5 py-4 sm:px-6"><p className="text-xs font-semibold text-[#294d57]">{t.title}</p>{t.description && <p className="mt-1 max-w-md truncate text-[10px] text-[#a0adb0]">{t.description}</p>}</td>
        <td className="px-3 py-4 text-xs text-[#63797f]">{t.department?.name ?? '—'}</td>
        <td className="px-3 py-4 text-xs text-[#63797f]">{assigneeByTask.get(t.id) ?? '—'}</td>
        <td className="px-3 py-4 text-xs capitalize text-[#63797f]">{t.priority}</td><td className="px-3 py-4 text-xs text-[#63797f]">{t.due_date ?? '—'}</td>
        <td className="px-3 py-4"><StatusPill status={t.status} /></td>
        <td className="px-3 py-4 text-right">{!manager && ['not_started', 'in_progress'].includes(t.status) && <button onClick={() => advance(t)} className="rounded-md border border-[#cbdcdf] px-2.5 py-1.5 text-[10px] font-semibold text-[#244a56] hover:border-[#6dbdb4]">{t.status === 'not_started' ? 'Start' : 'Submit for review'}</button>}</td>
      </tr>)}</tbody></table></div>}
    </>} />;
}

function ViewShell({ eyebrow, title, description, actionLabel, onAction, icon, stats, content }: { eyebrow: string; title: string; description: string; actionLabel?: string; onAction?: () => void; icon: LucideIcon; stats: { label: string; value: string | number }[]; content: React.ReactNode }) {
  const Icon = icon;
  return <div className="space-y-6 animate-in">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div><p className="mb-2 text-sm font-medium text-[#0b8f77]">{eyebrow}</p><h2 className="font-display text-3xl font-semibold tracking-[-0.04em] text-[#0b2f7a]">{title}</h2><p className="mt-2 max-w-2xl text-sm text-[#71858b]">{description}</p></div>
      {actionLabel && <button onClick={onAction} className="flex items-center gap-2 rounded-lg bg-[#0b2f7a] px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-[#0b2f7a]/10 transition hover:bg-[#0a4bb5]"><Plus size={15} />{actionLabel}</button>}
    </div>
    <div className="grid gap-4 sm:grid-cols-3">{stats.map((s) => <div key={s.label} className="flex items-center gap-4 rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm shadow-[#0b2f7a]/[0.03]"><div className="grid h-10 w-10 place-items-center rounded-xl bg-[#e7f1f6] text-[#4687a4]"><Icon size={18} /></div><div><p className="text-xs text-[#829398]">{s.label}</p><p className="mt-1 font-display text-2xl font-semibold text-[#0b2f7a]">{s.value}</p></div></div>)}</div>
    <section className="rounded-2xl border border-[#dce8e9] bg-white shadow-sm shadow-[#0b2f7a]/[0.03]">{content}</section>
  </div>;
}

function StandardsView({ profile, onNotice }: { profile: db.Profile | null; onNotice: (m: string) => void }) {
  const [standards, setStandards] = useState<db.Standard[] | null>(null);
  const [chapters, setChapters] = useState<db.Chapter[]>([]);
  const [clauses, setClauses] = useState<db.Clause[]>([]);
  const [failed, setFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', edition: '6th', description: '' });
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const manager = db.isQualityRole(profile?.role);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const s = await db.fetchStandards();
      setStandards(s);
      const ch = (await Promise.all(s.map((x) => db.fetchChapters(x.id)))).flat();
      setChapters(ch);
      setClauses(await db.fetchClauses(ch.map((c) => c.id)));
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setFormErr('');
    try {
      await db.createStandard(form.name.trim(), form.code.trim(), form.edition, form.description.trim());
      onNotice('Standard added.'); setShowForm(false); setForm({ name: '', code: '', edition: '6th', description: '' }); await load();
    } catch (err) { setFormErr(db.friendlyError(err)); } finally { setBusy(false); }
  }

  const chapterClauses = (chapterId: string) => clauses.filter((c) => c.chapter_id === chapterId);
  const stdChapters = (standardId: string) => chapters.filter((c) => c.standard_id === standardId);

  return <ViewShell eyebrow="NABH framework" title="Standards & clauses" description="Keep applicable standards mapped to the hospital's operating controls." actionLabel={manager ? 'Add standard' : undefined} onAction={() => setShowForm(!showForm)} icon={BookOpenCheck}
    stats={[{ label: 'Standards', value: standards?.length ?? 0 }, { label: 'Chapters', value: chapters.length }, { label: 'Clauses', value: clauses.length }]}
    content={<>
      {showForm && manager && <form onSubmit={submit} className="mb-6 space-y-4 rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm">
        <div className="grid gap-4 sm:grid-cols-2">
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Standard name" className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
          <input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Code, e.g. NABH-6" className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
        </div>
        <input required value={form.edition} onChange={(e) => setForm({ ...form, edition: e.target.value })} placeholder="Edition" className="h-11 w-full rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
        {formErr && <p className="text-xs text-[#c85e4c]">{formErr}</p>}
        <button disabled={busy} className="h-10 rounded-lg bg-[#0b2f7a] px-4 text-xs font-semibold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Add standard'}</button>
      </form>}
      {manager && <ChapterClauseForms standards={standards ?? []} chapters={chapters} onDone={load} onNotice={onNotice} />}
      {failed ? <LoadError onRetry={load} /> : standards === null ? <p className="py-14 text-center text-xs text-[#829398]">Loading standards…</p> : standards.length === 0 ? <EmptyState icon={BookOpenCheck} title="No standards yet" hint={manager ? 'Add your first NABH standard to begin mapping clauses.' : 'Your quality team has not added standards yet.'} /> : <div className="divide-y divide-[#edf2f2]">{standards.map((s) => <div key={s.id}>
        <button onClick={() => setExpanded(expanded === s.id ? null : s.id)} className="flex w-full items-center justify-between px-5 py-4 text-left transition hover:bg-[#fbfdfd] sm:px-6">
          <div><p className="text-sm font-semibold text-[#294d57]">{s.code} — {s.name}</p><p className="mt-0.5 text-[10px] text-[#a0adb0]">{s.edition} edition · {stdChapters(s.id).length} chapters</p></div>
          <ChevronDown size={16} className={`text-[#91a2a6] transition ${expanded === s.id ? 'rotate-180' : ''}`} />
        </button>
        {expanded === s.id && <div className="bg-[#fbfdfd] px-5 pb-5 sm:px-6">
          {stdChapters(s.id).length === 0 ? <p className="py-4 text-xs text-[#829398]">No chapters yet.</p> : stdChapters(s.id).map((ch) => {
            const cl = chapterClauses(ch.id);
            const done = cl.filter((c) => c.compliance_status === 'compliant').length;
            return <div key={ch.id} className="mb-3 rounded-xl border border-[#e7eff0] bg-white p-4">
              <div className="flex items-center justify-between"><p className="text-xs font-semibold text-[#294d57]">{ch.code} · {ch.name}</p><span className="text-[10px] text-[#829398]">{done}/{cl.length} compliant</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#edf3f3]"><div className="h-full rounded-full bg-[#14b89a]" style={{ width: `${cl.length ? (done / cl.length) * 100 : 0}%` }} /></div>
              {cl.length > 0 && <div className="mt-3 space-y-2">{cl.map((c) => <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg bg-[#f8fbfb] px-3 py-2">
                <div className="min-w-0"><p className="truncate text-[11px] font-medium text-[#294d57]">{c.code} · {c.title}</p></div>
                {manager ? <select value={c.compliance_status} onChange={async (e) => { try { await db.updateClauseStatus(c.id, e.target.value); await load(); onNotice('Clause status updated.'); } catch { onNotice('Could not update clause status.'); } }} className="rounded border border-[#d3e0e2] bg-white px-2 py-1 text-[10px] outline-none">
                  {['not_assessed', 'in_progress', 'compliant', 'partially_compliant', 'non_compliant'].map((v) => <option key={v} value={v}>{v.replace(/_/g, ' ')}</option>)}
                </select> : <StatusPill status={c.compliance_status} />}
              </div>)}</div>}
            </div>;
          })}
        </div>}
      </div>)}</div>}
    </>} />;
}

function DepartmentsView({ profile, onNotice }: { profile: db.Profile | null; onNotice: (m: string) => void }) {
  const [departments, setDepartments] = useState<db.Department[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', description: '' });
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const admin = db.isAdminRole(profile?.role);

  const load = useCallback(async () => {
    setFailed(false);
    try { setDepartments(await db.fetchDepartments()); } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setFormErr('');
    try { await db.createDepartment(form.name.trim(), form.code.trim(), form.description.trim()); onNotice('Department added.'); setShowForm(false); setForm({ name: '', code: '', description: '' }); await load(); }
    catch (err) { setFormErr(db.friendlyError(err)); } finally { setBusy(false); }
  }

  async function toggle(d: db.Department) {
    const { data, error } = await supabase.from('departments').update({ is_active: d.is_active === false }).eq('id', d.id).select('id');
    if (error || !data?.length) onNotice('Could not update department.'); else await load();
  }

  return <ViewShell eyebrow="Hospital operations" title="Departments" description="Monitor readiness and ownership across each care and support area." actionLabel={admin ? 'Add department' : undefined} onAction={() => setShowForm(!showForm)} icon={Hospital}
    stats={[{ label: 'Departments', value: departments?.length ?? 0 }]}
    content={<>
      {showForm && admin && <form onSubmit={submit} className="mb-6 space-y-4 rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm">
        <div className="grid gap-4 sm:grid-cols-2">
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Department name" className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
          <input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Code, e.g. nursing" className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
        </div>
        <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description (optional)" className="min-h-20 w-full rounded-lg border border-[#d3e0e2] p-3 text-sm outline-none focus:border-[#14b89a]" />
        {formErr && <p className="text-xs text-[#c85e4c]">{formErr}</p>}
        <button disabled={busy} className="h-10 rounded-lg bg-[#0b2f7a] px-4 text-xs font-semibold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Add department'}</button>
      </form>}
      {admin && <div className="flex flex-wrap gap-2 p-5">{departments?.map((d) => <button key={d.id} onClick={() => toggle(d)} className="rounded-lg border px-3 py-1 text-xs">{d.is_active === false ? 'Activate' : 'Deactivate'} {d.name}</button>)}</div>}
      {failed ? <LoadError onRetry={load} /> : departments === null ? <p className="py-14 text-center text-xs text-[#829398]">Loading departments…</p> : departments.length === 0 ? <EmptyState icon={Hospital} title="No departments yet" hint={admin ? 'Add your first department to start assigning responsibilities.' : 'Your administrator has not added departments yet.'} /> : <div className="divide-y divide-[#edf2f2]">{departments.map((d) => <div key={d.id} className="flex items-center justify-between px-5 py-4 sm:px-6"><div><p className="text-sm font-semibold text-[#294d57]">{d.name}</p><p className="mt-0.5 text-[10px] uppercase tracking-wide text-[#a0adb0]">{d.code}</p></div><span className="rounded-full bg-[#eef3f4] px-2 py-1 text-[10px] font-semibold text-[#63797f]">active</span></div>)}</div>}
    </>} />;
}

function EmployeesView({ profile, onNotice, onSignOut }: { profile: db.Profile | null; onNotice: (m: string) => void; onSignOut: () => void }) {
  const [members, setMembers] = useState<db.Profile[] | null>(null);
  const [departments, setDepartments] = useState<db.Department[]>([]);
  const [failed, setFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ email: '', role: 'department_staff', department_id: '' });
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const admin = db.isAdminRole(profile?.role);
  const roleOptions = db.assignableRoles(profile?.role);

  const load = useCallback(async () => {
    setFailed(false);
    try { setMembers(await db.fetchMembers()); } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); db.fetchDepartments().then(setDepartments).catch(() => setDepartments([])); }, [load]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setFormErr('');
    try { await db.enrollMember(form.email.trim(), form.role, form.department_id || null); onNotice('Team member enrolled.'); setShowForm(false); setForm({ email: '', role: 'department_staff', department_id: '' }); await load(); }
    catch (err) { setFormErr(db.friendlyError(err)); } finally { setBusy(false); }
  }

  async function remove(member: db.Profile) {
    const isSelf = member.id === profile?.id;
    const warning = isSelf
      ? `This will permanently remove your own account "${member.full_name}" (${member.email}) from this hospital and sign you out. This cannot be undone. Continue?`
      : `This will permanently remove "${member.full_name}" (${member.email}) from this hospital. They will immediately lose all access. This cannot be undone. Continue?`;
    if (!window.confirm(warning)) return;
    setRemovingId(member.id);
    try {
      await db.deleteMember(member.id);
      if (isSelf) { onSignOut(); return; }
      onNotice('Account removed.');
      await load();
    } catch (err) {
      onNotice(db.friendlyError(err));
    } finally {
      setRemovingId(null);
    }
  }

  return <ViewShell eyebrow="People & access" title="Employees" description="Manage hospital users, their roles, and department access." actionLabel={admin ? 'Enroll member' : undefined} onAction={() => setShowForm(!showForm)} icon={UsersRound}
    stats={[{ label: 'Members', value: members?.length ?? 0 }, { label: 'Department heads', value: members?.filter((m) => m.role === 'department_head').length ?? 0 }, { label: 'Staff', value: members?.filter((m) => m.role === 'department_staff').length ?? 0 }]}
    content={<>
      {showForm && admin && <form onSubmit={submit} className="mb-6 space-y-4 rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm">
        <p className="text-xs text-[#61747b]">The person must first create an account with that email using the sign-up page. Then enroll them here to give them hospital access.</p>
        <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="work email of an existing account" className="h-11 w-full rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
        <div className="grid gap-4 sm:grid-cols-2">
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none">
            {roleOptions.map((r) => <option key={r} value={r}>{db.roleLabels[r]}</option>)}
          </select>
          <select value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none"><option value="">No department (hospital-wide)</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        </div>
        {!roleOptions.includes('md') && <p className="text-[10px] text-[#a0adb0]">Only a Managing Director account can appoint another M.D. or a Super Administrator.</p>}
        {formErr && <p className="text-xs text-[#c85e4c]">{formErr}</p>}
        <button disabled={busy} className="h-10 rounded-lg bg-[#0b2f7a] px-4 text-xs font-semibold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Enroll member'}</button>
      </form>}
      {failed ? <LoadError onRetry={load} /> : members === null ? <p className="py-14 text-center text-xs text-[#829398]">Loading members…</p> : members.length === 0 ? <EmptyState icon={UsersRound} title="No members yet" hint="Enroll your team to give them access to this hospital workspace." /> : <div className="divide-y divide-[#edf2f2]">{members.map((m) => {
        const canRemove = db.canDeleteMember(profile?.role, m.role);
        return <div key={m.id} className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <div className="min-w-0"><p className="text-sm font-semibold text-[#294d57]">{m.full_name}{m.id === profile?.id && <span className="ml-2 text-[10px] font-normal text-[#a0adb0]">(you)</span>}</p><p className="mt-0.5 truncate text-[10px] text-[#a0adb0]">{m.email}</p></div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded-full bg-[#e7f1f6] px-2.5 py-1 text-[10px] font-semibold text-[#4687a4]">{db.roleLabels[m.role] ?? m.role}</span>
            {canRemove && <button onClick={() => remove(m)} disabled={removingId === m.id} className="rounded-md border border-[#eecac2] px-2.5 py-1.5 text-[10px] font-semibold text-[#b0503f] transition hover:bg-[#fdf1ee] disabled:opacity-60">{removingId === m.id ? 'Removing…' : 'Delete'}</button>}
          </div>
        </div>;
      })}</div>}
    </>} />;
}

function DocumentsView({ profile, onNotice }: { profile: db.Profile | null; onNotice: (m: string) => void }) {
  const [documents, setDocuments] = useState<db.DocumentRow[] | null>(null);
  const [departments, setDepartments] = useState<db.Department[]>([]);
  const [failed, setFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ title: '', document_code: '', document_type: 'sop', department_id: '' });
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const manager = db.isManagerRole(profile?.role);

  const load = useCallback(async () => {
    setFailed(false);
    try { setDocuments(await db.fetchDocuments()); } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); db.fetchDepartments().then(setDepartments).catch(() => setDepartments([])); }, [load]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setFormErr('');
    try { await db.createDocument(form.title.trim(), form.document_code.trim(), form.document_type, form.department_id || null); onNotice('Document registered.'); setShowForm(false); setForm({ title: '', document_code: '', document_type: 'sop', department_id: '' }); await load(); }
    catch (err) { setFormErr(db.friendlyError(err)); } finally { setBusy(false); }
  }

  return <ViewShell eyebrow="Controlled content" title="Documents & SOPs" description="Maintain current, reviewable policies and standard operating procedures." actionLabel={manager ? 'Register document' : undefined} onAction={() => setShowForm(!showForm)} icon={FileText}
    stats={[{ label: 'Documents', value: documents?.length ?? 0 }, { label: 'Approved', value: documents?.filter((d) => d.status === 'approved').length ?? 0 }, { label: 'Drafts', value: documents?.filter((d) => d.status === 'draft').length ?? 0 }]}
    content={<>
      {showForm && manager && <form onSubmit={submit} className="mb-6 space-y-4 rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm">
        <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Document title" className="h-11 w-full rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
        <div className="grid gap-4 sm:grid-cols-3">
          <input required value={form.document_code} onChange={(e) => setForm({ ...form, document_code: e.target.value })} placeholder="Code, e.g. SOP-001" className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
          <select value={form.document_type} onChange={(e) => setForm({ ...form, document_type: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none">{['policy', 'sop', 'form', 'record', 'manual', 'other'].map((t) => <option key={t} value={t}>{t.toUpperCase()}</option>)}</select>
          <select value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none"><option value="">Hospital-wide</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        </div>
        {formErr && <p className="text-xs text-[#c85e4c]">{formErr}</p>}
        <button disabled={busy} className="h-10 rounded-lg bg-[#0b2f7a] px-4 text-xs font-semibold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Register document'}</button>
      </form>}
      {failed ? <LoadError onRetry={load} /> : documents === null ? <p className="py-14 text-center text-xs text-[#829398]">Loading documents…</p> : documents.length === 0 ? <EmptyState icon={FileText} title="No documents yet" hint={manager ? 'Register your first controlled document or SOP.' : 'Your quality team has not registered documents yet.'} /> : <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left"><thead><tr className="border-b border-[#edf2f2] text-[10px] font-bold uppercase tracking-[0.12em] text-[#9aabad]"><th className="px-5 py-3 font-semibold sm:px-6">Document</th><th className="px-3 py-3 font-semibold">Type</th><th className="px-3 py-3 font-semibold">Version</th><th className="px-3 py-3 font-semibold">Review due</th><th className="px-3 py-3 font-semibold">Status</th></tr></thead><tbody>{documents.map((d) => <tr key={d.id} className="border-b border-[#f0f4f4] last:border-0 transition hover:bg-[#fbfdfd]"><td className="px-5 py-4 sm:px-6"><p className="text-xs font-semibold text-[#294d57]">{d.document_code}</p><p className="mt-1 text-[10px] text-[#a0adb0]">{d.title}</p></td><td className="px-3 py-4 text-xs uppercase text-[#63797f]">{d.document_type}</td><td className="px-3 py-4 text-xs text-[#63797f]">v{d.current_version}</td><td className="px-3 py-4 text-xs text-[#63797f]">{d.review_due_date ?? '—'}</td><td className="px-3 py-4"><StatusPill status={d.status} /></td></tr>)}</tbody></table></div>}
    </>} />;
}

function AuditsView({ profile, onNotice }: { profile: db.Profile | null; onNotice: (m: string) => void }) {
  const [audits, setAudits] = useState<db.Audit[] | null>(null);
  const [departments, setDepartments] = useState<db.Department[]>([]);
  const [failed, setFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ title: '', audit_type: 'internal', department_id: '', scheduled_date: '' });
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const manager = db.isManagerRole(profile?.role);

  const load = useCallback(async () => {
    setFailed(false);
    try { setAudits(await db.fetchAudits()); } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); db.fetchDepartments().then(setDepartments).catch(() => setDepartments([])); }, [load]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setFormErr('');
    if (!form.department_id) { setFormErr('Please choose a department.'); setBusy(false); return; }
    try { await db.createAudit(form.title.trim(), form.audit_type, form.department_id, form.scheduled_date || null); onNotice('Audit scheduled.'); setShowForm(false); setForm({ title: '', audit_type: 'internal', department_id: '', scheduled_date: '' }); await load(); }
    catch (err) { setFormErr(db.friendlyError(err)); } finally { setBusy(false); }
  }

  return <ViewShell eyebrow="Assurance programme" title="Internal audits" description="Plan mock audits, record findings, and close the loop on follow-ups." actionLabel={manager ? 'Schedule audit' : undefined} onAction={() => setShowForm(!showForm)} icon={ListChecks}
    stats={[{ label: 'Audits', value: audits?.length ?? 0 }, { label: 'Planned', value: audits?.filter((a) => a.status === 'planned').length ?? 0 }, { label: 'Completed', value: audits?.filter((a) => a.status === 'completed').length ?? 0 }]}
    content={<>
      {showForm && manager && <form onSubmit={submit} className="mb-6 space-y-4 rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm">
        <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Audit title" className="h-11 w-full rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
        <div className="grid gap-4 sm:grid-cols-3">
          <select value={form.audit_type} onChange={(e) => setForm({ ...form, audit_type: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none"><option value="internal">Internal</option><option value="mock">Mock</option><option value="follow_up">Follow-up</option></select>
          <select required value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none"><option value="">Choose department</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <input type="date" value={form.scheduled_date} onChange={(e) => setForm({ ...form, scheduled_date: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none" />
        </div>
        {formErr && <p className="text-xs text-[#c85e4c]">{formErr}</p>}
        <button disabled={busy} className="h-10 rounded-lg bg-[#0b2f7a] px-4 text-xs font-semibold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Schedule audit'}</button>
      </form>}
      {failed ? <LoadError onRetry={load} /> : audits === null ? <p className="py-14 text-center text-xs text-[#829398]">Loading audits…</p> : audits.length === 0 ? <EmptyState icon={ListChecks} title="No audits yet" hint={manager ? 'Schedule your first internal or mock audit.' : 'No audits have been scheduled yet.'} /> : <div className="divide-y divide-[#edf2f2]">{audits.map((a) => <div key={a.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"><div><p className="text-sm font-semibold text-[#294d57]">{a.title}</p><p className="mt-0.5 text-[10px] text-[#a0adb0]">{a.audit_type.replace('_', ' ')} · {a.scheduled_date ? `scheduled ${a.scheduled_date}` : 'unscheduled'}</p></div><StatusPill status={a.status} /></div>)}</div>}
    </>} />;
}

function CapaView({ profile, onNotice }: { profile: db.Profile | null; onNotice: (m: string) => void }) {
  const [capas, setCapas] = useState<db.Capa[] | null>(null);
  const [departments, setDepartments] = useState<db.Department[]>([]);
  const [failed, setFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', action_type: 'corrective', department_id: '', due_date: '' });
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const manager = db.isManagerRole(profile?.role);

  const load = useCallback(async () => {
    setFailed(false);
    try { setCapas(await db.fetchCapas()); } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); db.fetchDepartments().then(setDepartments).catch(() => setDepartments([])); }, [load]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setFormErr('');
    if (!form.department_id) { setFormErr('Please choose a department.'); setBusy(false); return; }
    if (!form.description.trim()) { setFormErr('Please describe the action.'); setBusy(false); return; }
    try { await db.createCapa(form.title.trim(), form.description.trim(), form.action_type, form.department_id, form.due_date || null); onNotice('CAPA created.'); setShowForm(false); setForm({ title: '', description: '', action_type: 'corrective', department_id: '', due_date: '' }); await load(); }
    catch (err) { setFormErr(db.friendlyError(err)); } finally { setBusy(false); }
  }

  async function close(capa: db.Capa) {
    try { await db.updateCapaStatus(capa.id, 'closed'); await load(); onNotice('CAPA closed.'); }
    catch { onNotice('You do not have permission to close this CAPA.'); }
  }

  return <ViewShell eyebrow="Improvement register" title="CAPA register" description="Turn findings into owned corrective and preventive actions." actionLabel={manager ? 'Create CAPA' : undefined} onAction={() => setShowForm(!showForm)} icon={Target}
    stats={[{ label: 'Total CAPAs', value: capas?.length ?? 0 }, { label: 'Open', value: capas?.filter((c) => ['open', 'in_progress'].includes(c.status)).length ?? 0 }, { label: 'Closed', value: capas?.filter((c) => c.status === 'closed').length ?? 0 }]}
    content={<>
      {showForm && manager && <form onSubmit={submit} className="mb-6 space-y-4 rounded-2xl border border-[#dce8e9] bg-white p-5 shadow-sm">
        <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="CAPA title" className="h-11 w-full rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none focus:border-[#14b89a]" />
        <textarea required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Describe the corrective or preventive action" className="min-h-20 w-full rounded-lg border border-[#d3e0e2] p-3 text-sm outline-none focus:border-[#14b89a]" />
        <div className="grid gap-4 sm:grid-cols-3">
          <select value={form.action_type} onChange={(e) => setForm({ ...form, action_type: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none"><option value="corrective">Corrective</option><option value="preventive">Preventive</option></select>
          <select required value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none"><option value="">Choose department</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} className="h-11 rounded-lg border border-[#d3e0e2] px-3 text-sm outline-none" />
        </div>
        {formErr && <p className="text-xs text-[#c85e4c]">{formErr}</p>}
        <button disabled={busy} className="h-10 rounded-lg bg-[#0b2f7a] px-4 text-xs font-semibold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Create CAPA'}</button>
      </form>}
      {failed ? <LoadError onRetry={load} /> : capas === null ? <p className="py-14 text-center text-xs text-[#829398]">Loading CAPA records…</p> : capas.length === 0 ? <EmptyState icon={Target} title="No CAPA records yet" hint={manager ? 'Create a corrective or preventive action to begin the register.' : 'No improvement actions have been recorded yet.'} /> : <div className="divide-y divide-[#edf2f2]">{capas.map((c) => <div key={c.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"><div className="min-w-0"><p className="text-sm font-semibold text-[#294d57]">{c.title}</p><p className="mt-0.5 max-w-xl truncate text-[10px] text-[#a0adb0]">{c.action_type.replace('_', ' ')} · {c.description}</p></div><div className="flex items-center gap-3">{manager && c.status !== 'closed' && <button onClick={() => close(c)} className="rounded-md border border-[#cbdcdf] px-2.5 py-1.5 text-[10px] font-semibold text-[#244a56] hover:border-[#6dbdb4]">Mark closed</button>}<StatusPill status={c.status} /></div></div>)}</div>}
    </>} />;
}

function ReportsView() {
  const [clauses, setClauses] = useState<db.Clause[] | null>(null);
  const [tasks, setTasks] = useState<db.Task[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const standards = await db.fetchStandards();
      const chapters = (await Promise.all(standards.map((s) => db.fetchChapters(s.id)))).flat();
      setClauses(await db.fetchClauses(chapters.map((c) => c.id)));
      setTasks(await db.fetchTasks());
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const byStatus = ['not_assessed', 'in_progress', 'compliant', 'partially_compliant', 'non_compliant'].map((s) => ({ status: s.replace(/_/g, ' '), count: clauses?.filter((c) => c.compliance_status === s).length ?? 0 }));
  const taskByStatus = ['open', 'assigned', 'accepted', 'in_progress', 'pending', 'on_hold', 'resolved', 'closed', 'reopened', 'escalated', 'rejected'].map((s) => ({ status: s.replace(/_/g, ' '), count: tasks?.filter((t) => t.status === s).length ?? 0 }));

  if (failed) return <LoadError onRetry={load} />;

  return <ViewShell eyebrow="Insights" title="Reports & exports" description="Share clear readiness views with hospital leadership and department owners." icon={BarChart3}
    actionLabel="Export CSV" onAction={() => downloadCsv('nabh-sathi-report.csv', [['Type', 'Code / Title', 'Status'], ...(clauses ?? []).map((c) => ['Clause', `${c.code} ${c.title}`, c.compliance_status]), ...(tasks ?? []).map((t) => ['Task', t.title, t.status])])}
    stats={[{ label: 'Clauses tracked', value: clauses?.length ?? 0 }, { label: 'Tasks tracked', value: tasks?.length ?? 0 }]}
    content={<div className="grid gap-5 p-5 sm:p-6 lg:grid-cols-2">
      <div><p className="mb-4 text-sm font-semibold text-[#0b2f7a]">Clauses by compliance status</p>{clauses === null ? <p className="py-8 text-center text-xs text-[#829398]">Loading…</p> : clauses.length === 0 ? <EmptyState icon={BarChart3} title="No clause data" hint="Add standards and clauses first." /> : <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={byStatus} margin={{ top: 8, right: 0, left: -26, bottom: 0 }}><CartesianGrid vertical={false} stroke="#edf2f2" /><XAxis dataKey="status" axisLine={false} tickLine={false} tick={{ fill: '#91a0a4', fontSize: 9 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#91a0a4', fontSize: 10 }} /><Tooltip contentStyle={{ border: '1px solid #dce8e9', borderRadius: 10, fontSize: 11 }} /><Bar dataKey="count" fill="#61b7ac" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>}</div>
      <div><p className="mb-4 text-sm font-semibold text-[#0b2f7a]">Tasks by status</p>{tasks === null ? <p className="py-8 text-center text-xs text-[#829398]">Loading…</p> : tasks.length === 0 ? <EmptyState icon={ClipboardCheck} title="No task data" hint="Create compliance tasks first." /> : <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={taskByStatus} margin={{ top: 8, right: 0, left: -26, bottom: 0 }}><CartesianGrid vertical={false} stroke="#edf2f2" /><XAxis dataKey="status" axisLine={false} tickLine={false} tick={{ fill: '#91a0a4', fontSize: 9 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#91a0a4', fontSize: 10 }} /><Tooltip contentStyle={{ border: '1px solid #dce8e9', borderRadius: 10, fontSize: 11 }} /><Bar dataKey="count" fill="#4687a4" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>}</div>
    </div>} />;
}

function ActivityView() {
  const [logs, setLogs] = useState<db.ActivityRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => { setFailed(false); try { setLogs(await db.fetchActivity()); } catch { setFailed(true); } }, []);
  useEffect(() => { load(); }, [load]);

  return <ViewShell eyebrow="Accountability" title="Activity logs" description="A complete trail of approvals, submissions, and workspace changes." icon={Activity}
    stats={[{ label: 'Logged actions', value: logs?.length ?? 0 }]}
    content={failed ? <LoadError onRetry={load} /> : logs === null ? <p className="py-14 text-center text-xs text-[#829398]">Loading activity…</p> : logs.length === 0 ? <EmptyState icon={Activity} title="No activity yet" hint="Actions performed in the workspace will appear here." /> : <div className="divide-y divide-[#edf2f2]">{logs.map((l) => <div key={l.id} className="flex items-center justify-between px-5 py-3.5 sm:px-6"><div><p className="text-xs font-semibold capitalize text-[#294d57]">{l.action.replace(/_/g, ' ')}</p><p className="mt-0.5 text-[10px] text-[#a0adb0]">{l.entity_type.replace(/_/g, ' ')}</p></div><span className="text-[10px] text-[#a0adb0]">{new Date(l.created_at).toLocaleString()}</span></div>)}</div>} />;
}

export default App;
