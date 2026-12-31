import { supabase } from '@/lib/supabase';

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  hospital_id: string | null;
  department_id: string | null;
  job_title: string | null;
  is_active: boolean;
};

export type Hospital = { id: string; name: string; code: string };

export type Department = { id: string; name: string; code: string; description: string | null; is_active?: boolean };

export type Standard = { id: string; code: string; name: string; edition: string; description: string | null };

export type Chapter = { id: string; standard_id: string; code: string; name: string; sort_order: number };

export type Clause = {
  id: string;
  chapter_id: string;
  code: string;
  title: string;
  requirement: string;
  risk_level: string;
  compliance_status: string;
  is_objective_element: boolean;
  responsible_department_id: string | null;
};

export type Task = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  due_at?: string | null;
  department_id: string;
  clause_id: string | null;
  review_remarks: string | null;
  created_at: string;
  department?: { name: string } | null;
};

export type Assignment = { id: string; task_id: string; user_id: string; status: string; due_date: string | null };

export type DocumentRow = {
  id: string;
  title: string;
  document_code: string;
  document_type: string;
  status: string;
  current_version: number;
  review_due_date: string | null;
  department_id: string | null;
  owner_id: string;
};

export type Audit = {
  id: string;
  title: string;
  audit_type: string;
  status: string;
  scheduled_date: string | null;
  completed_date: string | null;
  department_id: string;
};

export type Capa = {
  id: string;
  title: string;
  description: string;
  action_type: string;
  status: string;
  due_date: string | null;
  department_id: string;
};

export type NotificationRow = { id: string; title: string; body: string; type: string; read_at: string | null; created_at: string };

export type ActivityRow = { id: string; action: string; entity_type: string; entity_id: string | null; created_at: string; metadata: Record<string, unknown> };

export type WorkflowHistoryRow = {
  id: string;
  entity_type: string;
  entity_id: string;
  previous_status: string | null;
  new_status: string;
  remarks: string | null;
  created_at: string;
};

export function isSetup(profile: Profile | null): boolean {
  return Boolean(profile && profile.hospital_id);
}

export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw new Error('profile_read_failed');
  return data;
}

export async function fetchHospital(hospitalId: string): Promise<Hospital | null> {
  const { data, error } = await supabase.from('hospitals').select('id, name, code').eq('id', hospitalId).maybeSingle();
  if (error) throw new Error('hospital_read_failed');
  return data;
}

export async function registerHospital(name: string, code: string, fullName: string): Promise<string> {
  const { data, error } = await supabase.rpc('register_hospital', { p_name: name, p_code: code, p_full_name: fullName });
  if (error) throw error;
  return data as string;
}

export async function enrollMember(email: string, role: string, departmentId: string | null): Promise<void> {
  const { error } = await supabase.rpc('enroll_member', { p_email: email, p_role: role, p_department_id: departmentId });
  if (error) throw error;
}

export async function fetchMembers(): Promise<Profile[]> {
  const { data, error } = await supabase.from('profiles').select('id, email, full_name, role, hospital_id, department_id, job_title, is_active').order('full_name');
  if (error) throw new Error('members_read_failed');
  return data ?? [];
}

export async function fetchDepartments(): Promise<Department[]> {
  const { data, error } = await supabase.from('departments').select('id, name, code, description, is_active').order('name');
  if (error) throw new Error('departments_read_failed');
  return data ?? [];
}

export async function createDepartment(name: string, code: string, description: string): Promise<void> {
  const profile = await fetchProfile((await supabase.auth.getUser()).data.user?.id ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const { error } = await supabase.from('departments').insert({ name, code: code.toLowerCase(), description: description || null, hospital_id: profile.hospital_id });
  if (error) throw error;
}

export async function fetchStandards(): Promise<Standard[]> {
  const { data, error } = await supabase.from('standards').select('id, code, name, edition, description').order('code');
  if (error) throw new Error('standards_read_failed');
  return data ?? [];
}

export async function fetchChapters(standardId: string): Promise<Chapter[]> {
  const { data, error } = await supabase.from('chapters').select('id, standard_id, code, name, sort_order').eq('standard_id', standardId).order('sort_order');
  if (error) throw new Error('chapters_read_failed');
  return data ?? [];
}

export async function fetchClauses(chapterIds: string[]): Promise<Clause[]> {
  if (chapterIds.length === 0) return [];
  const { data, error } = await supabase.from('clauses').select('id, chapter_id, code, title, requirement, risk_level, compliance_status, is_objective_element, responsible_department_id').in('chapter_id', chapterIds).order('code');
  if (error) throw new Error('clauses_read_failed');
  return data ?? [];
}

export async function createStandard(name: string, code: string, edition: string, description: string): Promise<void> {
  const profile = await fetchProfile((await supabase.auth.getUser()).data.user?.id ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const { error } = await supabase.from('standards').insert({ name, code: code.toUpperCase(), edition, description: description || null, hospital_id: profile.hospital_id });
  if (error) throw error;
}

export async function createChapter(standardId: string, name: string, code: string, sortOrder: number): Promise<void> {
  const profile = await fetchProfile((await supabase.auth.getUser()).data.user?.id ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const { error } = await supabase.from('chapters').insert({ standard_id: standardId, name, code: code.toUpperCase(), sort_order: sortOrder, hospital_id: profile.hospital_id });
  if (error) throw error;
}

export async function createClause(
  chapterId: string,
  code: string,
  title: string,
  requirement: string,
  riskLevel: string,
  isObjective: boolean,
  responsibleDepartmentId: string | null,
): Promise<void> {
  const profile = await fetchProfile((await supabase.auth.getUser()).data.user?.id ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const { error } = await supabase.from('clauses').insert({
    chapter_id: chapterId, code: code.toUpperCase(), title, requirement, risk_level: riskLevel,
    is_objective_element: isObjective, responsible_department_id: responsibleDepartmentId, hospital_id: profile.hospital_id,
  });
  if (error) throw error;
}

export async function updateClauseStatus(clauseId: string, status: string): Promise<void> {
  const { error } = await supabase.from('clauses').update({ compliance_status: status }).eq('id', clauseId);
  if (error) throw error;
}

export async function fetchTasks(): Promise<Task[]> {
  const { data, error } = await supabase
    .from('compliance_tasks')
    .select('id, title, description, status, priority, due_date, due_at, department_id, clause_id, review_remarks, created_at, department:departments!compliance_tasks_department_id_fkey(name)')
    .order('created_at', { ascending: false });
  if (error) throw new Error('tasks_read_failed');
  return (data ?? []) as unknown as Task[];
}

export async function createTask(title: string, description: string, departmentId: string, priority: string, dueDate: string | null, clauseId: string | null): Promise<string> {
  const profile = await fetchProfile((await supabase.auth.getUser()).data.user?.id ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const { data, error } = await supabase.from('compliance_tasks').insert({
    title, description: description || null, department_id: departmentId, priority, due_date: dueDate, clause_id: clauseId, hospital_id: profile.hospital_id,
  }).select('id').maybeSingle();
  if (error) throw error;
  return data?.id as string;
}

export async function updateTaskStatus(taskId: string, status: string): Promise<void> {
  const { error } = await supabase.from('compliance_tasks').update({ status }).eq('id', taskId);
  if (error) throw error;
}

export async function assignTask(taskId: string, userId: string, dueDate: string | null): Promise<void> {
  const profile = await fetchProfile((await supabase.auth.getUser()).data.user?.id ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const { error } = await supabase.from('task_assignments').insert({ task_id: taskId, user_id: userId, due_date: dueDate, hospital_id: profile.hospital_id });
  if (error) throw error;
}

export async function fetchAssignments(): Promise<Assignment[]> {
  const { data, error } = await supabase.from('task_assignments').select('id, task_id, user_id, status, due_date');
  if (error) throw new Error('assignments_read_failed');
  return data ?? [];
}

export async function fetchDocuments(): Promise<DocumentRow[]> {
  const { data, error } = await supabase.from('documents').select('id, title, document_code, document_type, status, current_version, review_due_date, department_id, owner_id').order('title');
  if (error) throw new Error('documents_read_failed');
  return data ?? [];
}

export async function createDocument(title: string, documentCode: string, documentType: string, departmentId: string | null): Promise<void> {
  const profile = await fetchProfile((await supabase.auth.getUser()).data.user?.id ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const { error } = await supabase.from('documents').insert({
    title, document_code: documentCode.toUpperCase(), document_type: documentType, department_id: departmentId, hospital_id: profile.hospital_id,
  });
  if (error) throw error;
}

export async function fetchAudits(): Promise<Audit[]> {
  const { data, error } = await supabase.from('audits').select('id, title, audit_type, status, scheduled_date, completed_date, department_id').order('scheduled_date', { ascending: true, nullsFirst: false });
  if (error) throw new Error('audits_read_failed');
  return data ?? [];
}

export async function createAudit(title: string, auditType: string, departmentId: string, scheduledDate: string | null): Promise<void> {
  const profile = await fetchProfile((await supabase.auth.getUser()).data.user?.id ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const { error } = await supabase.from('audits').insert({ title, audit_type: auditType, department_id: departmentId, scheduled_date: scheduledDate, hospital_id: profile.hospital_id });
  if (error) throw error;
}

export async function fetchCapas(): Promise<Capa[]> {
  const { data, error } = await supabase.from('capa_records').select('id, title, description, action_type, status, due_date, department_id').order('created_at', { ascending: false });
  if (error) throw new Error('capa_read_failed');
  return data ?? [];
}

export async function createCapa(title: string, description: string, actionType: string, departmentId: string, dueDate: string | null): Promise<void> {
  const profile = await fetchProfile((await supabase.auth.getUser()).data.user?.id ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const { error } = await supabase.from('capa_records').insert({ title, description, action_type: actionType, department_id: departmentId, due_date: dueDate, hospital_id: profile.hospital_id });
  if (error) throw error;
}

export async function updateCapaStatus(capaId: string, status: string): Promise<void> {
  const { error } = await supabase.from('capa_records').update({ status }).eq('id', capaId);
  if (error) throw error;
}

export async function fetchNotifications(): Promise<NotificationRow[]> {
  const { data, error } = await supabase.from('notifications').select('id, title, body, type, read_at, created_at').order('created_at', { ascending: false }).limit(20);
  if (error) throw new Error('notifications_read_failed');
  return data ?? [];
}

export async function markNotificationRead(id: string): Promise<void> {
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

export async function fetchActivity(): Promise<ActivityRow[]> {
  const { data, error } = await supabase.from('activity_logs').select('id, action, entity_type, entity_id, created_at, metadata').order('created_at', { ascending: false }).limit(50);
  if (error) throw new Error('activity_read_failed');
  return data ?? [];
}

export async function fetchWorkflowHistory(entityType: string, entityId: string): Promise<WorkflowHistoryRow[]> {
  const { data, error } = await supabase
    .from('workflow_history')
    .select('id, entity_type, entity_id, previous_status, new_status, remarks, created_at')
    .match({ entity_type: entityType, entity_id: entityId })
    .order('created_at', { ascending: false });
  if (error) throw new Error('history_read_failed');
  return data ?? [];
}

export async function logActivity(hospitalId: string, action: string, entityType: string, entityId: string | null, metadata: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.from('activity_logs').insert({ hospital_id: hospitalId, action, entity_type: entityType, entity_id: entityId, metadata });
  if (error) throw error;
}

export async function fetchEvidenceForSubmission(submissionId: string) {
  const { data, error } = await supabase.from('evidence_files').select('id, submission_id, storage_path, file_name, content_type, file_size_bytes, uploaded_by, created_at').eq('submission_id', submissionId);
  if (error) throw new Error('evidence_read_failed');
  return data ?? [];
}

export async function createSubmission(taskId: string, response: string) {
  const profile = await fetchProfile((await supabase.auth.getUser()).data.user?.id ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const { data, error } = await supabase.from('submissions').insert({ task_id: taskId, response, submitted_by: (await supabase.auth.getUser()).data.user?.id, hospital_id: profile.hospital_id, status: 'pending', submitted_at: new Date().toISOString() }).select('id').maybeSingle();
  if (error) throw error;
  return data?.id as string;
}

export async function fetchSubmissionsForTask(taskId: string) {
  const { data, error } = await supabase.from('submissions').select('id, task_id, status, response, reviewer_remarks, submitted_by, reviewed_at, created_at').eq('task_id', taskId).order('created_at', { ascending: false });
  if (error) throw new Error('submissions_read_failed');
  return data ?? [];
}

export async function reviewSubmission(submissionId: string, newStatus: 'approved' | 'rejected', remarks: string): Promise<void> {
  const userId = (await supabase.auth.getUser()).data.user?.id;
  const { error } = await supabase
    .from('submissions')
    .update({ status: newStatus, reviewer_remarks: remarks, reviewed_by: userId, reviewed_at: new Date().toISOString() })
    .eq('id', submissionId);
  if (error) throw error;
}

export async function uploadEvidence(submissionId: string, file: File): Promise<void> {
  const user = await supabase.auth.getUser();
  const userId = user.data.user?.id;
  const profile = await fetchProfile(userId ?? '');
  if (!profile?.hospital_id) throw new Error('no_hospital');
  const path = `${profile.hospital_id}/${userId}/${submissionId}/${file.name}`;
  const { error: upErr } = await supabase.storage.from('nabh-evidence').upload(path, file, { upsert: false });
  if (upErr) throw upErr;
  const { error: rowErr } = await supabase.from('evidence_files').insert({
    submission_id: submissionId, storage_path: path, file_name: file.name, content_type: file.type || 'application/octet-stream',
    file_size_bytes: file.size, uploaded_by: userId, hospital_id: profile.hospital_id,
  });
  if (rowErr) {
    await supabase.storage.from('nabh-evidence').remove([path]);
    throw rowErr;
  }
}

export async function getEvidenceSignedUrl(storagePath: string): Promise<string> {
  const { data, error } = await supabase.storage.from('nabh-evidence').createSignedUrl(storagePath, 300);
  if (error) throw new Error('signed_url_failed');
  return data.signedUrl;
}

export const roleLabels: Record<string, string> = {
  md: 'Managing Director',
  super_admin: 'Super Administrator',
  hospital_admin: 'Hospital Administrator',
  nabh_coordinator: 'NABH Coordinator',
  quality_manager: 'Quality Manager',
  department_head: 'Department Head (HOD)',
  department_staff: 'Department Staff',
  auditor: 'Auditor',
  admin: 'Hospital Administrator',
  staff: 'Department Head',
  user: 'Department Staff',
};

// Roles that the signed-in role is allowed to assign to someone else during enrollment.
// Only an M.D. may appoint another M.D. or a Super Admin; everyone else can appoint the rest.
export function assignableRoles(actorRole: string | undefined | null): string[] {
  const base = ['hospital_admin', 'nabh_coordinator', 'quality_manager', 'department_head', 'department_staff', 'auditor'];
  return actorRole === 'md' ? ['md', 'super_admin', ...base] : base;
}

// Deletion hierarchy enforced again here for UI gating (the database enforces it for real).
export function canDeleteMember(actorRole: string | undefined | null, targetRole: string | undefined | null): boolean {
  if (actorRole === 'md') return true;
  if (actorRole === 'super_admin') return targetRole !== 'md';
  return false;
}

export async function deleteMember(userId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_member', { p_user_id: userId });
  if (error) throw error;
}

export function friendlyError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('duplicate key') || raw.includes('already exists') || raw.includes('already belongs')) {
    return 'That record already exists. Please use a different name or code.';
  }
  if (raw.includes('row-level security') || raw.includes('Not authorized') || raw.includes('42501')) {
    return 'You do not have permission to do that.';
  }
  if (raw.includes('Invalid hospital code')) return 'Hospital code must be 3-32 lowercase letters, numbers, or dashes.';
  if (raw.includes('Invalid hospital name')) return 'Please enter a hospital name between 2 and 160 characters.';
  if (raw.includes('No eligible account')) return 'No eligible account was found with that email. Ask them to create an account first, then enroll them here.';
  if (raw.includes('Account not found')) return 'That account could not be found.';
  if (raw.includes('Invalid department')) return 'Please choose a valid department for your hospital.';
  if (raw.includes('Invalid role')) return 'Please choose a valid role.';
  if (raw.includes('no_hospital') || raw.includes('No hospital configured')) return 'Your account is not linked to a hospital yet.';
  if (raw.includes('Failed to fetch') || raw.includes('NetworkError')) return 'We could not reach the server. Please check your connection and try again.';
  if (raw.includes('Password')) return 'Please choose a stronger password (at least 6 characters).';
  if (raw.includes('already registered') || raw.includes('already been taken')) return 'That email already has an account. Try signing in instead.';
  if (raw.includes('Email not confirmed')) return 'Please confirm your email address before signing in.';
  return 'Something went wrong. Please check your entries and try again.';
}

export function isManagerRole(role: string | undefined | null): boolean {
  return ['hospital_admin', 'admin', 'nabh_coordinator', 'quality_manager', 'department_head', 'staff', 'md', 'super_admin'].includes(role ?? '');
}

export function isAdminRole(role: string | undefined | null): boolean {
  return ['hospital_admin', 'admin', 'md', 'super_admin'].includes(role ?? '');
}

export function isQualityRole(role: string | undefined | null): boolean {
  return ['hospital_admin', 'admin', 'nabh_coordinator', 'quality_manager', 'md', 'super_admin'].includes(role ?? '');
}
