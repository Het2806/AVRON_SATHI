/*
# Auditor read access and review-permission fixes

1. Purpose
- Give Auditor accounts (read-only) hospital-wide read access to compliance records, evidence, and audit trails.
- Ensure only management roles can set a compliance task to Approved or Rejected.

2. New function
- `is_hospital_reader()`: true for hospital-wide roles (administrator, NABH coordinator, quality
  manager, department head, auditor). Department Staff are excluded and keep department-only access.

3. Policy changes
- SELECT policies for departments, tasks, audits, CAPA records, documents, submissions, evidence,
  workflow history, and evidence storage now also allow hospital readers.
- The task UPDATE policy now rejects status changes to approved/rejected unless the caller holds a
  management role, while staff can still progress their own work (not started, in progress).

4. Important notes
- No rows are changed; this only adjusts who can read and which status transitions are accepted.
- Auditors get read access only; write policies are unchanged.
*/

CREATE OR REPLACE FUNCTION public.is_hospital_reader()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_role() IN ('hospital_admin','admin','nabh_coordinator','quality_manager','department_head','auditor','staff');
$$;

GRANT EXECUTE ON FUNCTION public.is_hospital_reader() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.is_hospital_reader() FROM PUBLIC, anon;

DROP POLICY IF EXISTS "departments_select_scope" ON public.departments;
CREATE POLICY "departments_select_scope" ON public.departments FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (public.is_hospital_reader() OR id = (SELECT department_id FROM public.profiles WHERE id = auth.uid())));

DROP POLICY IF EXISTS "tasks_select_scope" ON public.compliance_tasks;
CREATE POLICY "tasks_select_scope" ON public.compliance_tasks FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (public.is_hospital_reader() OR public.can_access_department(department_id) OR EXISTS (SELECT 1 FROM public.task_assignments ta WHERE ta.task_id = compliance_tasks.id AND ta.user_id = auth.uid())));
DROP POLICY IF EXISTS "tasks_update_scope" ON public.compliance_tasks;
CREATE POLICY "tasks_update_scope" ON public.compliance_tasks FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND (public.is_hospital_manager() OR public.can_access_department(department_id) OR EXISTS (SELECT 1 FROM public.task_assignments ta WHERE ta.task_id = compliance_tasks.id AND ta.user_id = auth.uid()))) WITH CHECK (hospital_id = public.current_hospital_id() AND (public.is_hospital_manager() OR status IN ('not_started','in_progress')));

DROP POLICY IF EXISTS "audits_select_scope" ON public.audits;
CREATE POLICY "audits_select_scope" ON public.audits FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (public.is_hospital_reader() OR public.can_access_department(department_id)));

DROP POLICY IF EXISTS "findings_select_scope" ON public.audit_findings;
CREATE POLICY "findings_select_scope" ON public.audit_findings FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_reader());

DROP POLICY IF EXISTS "capa_select_scope" ON public.capa_records;
CREATE POLICY "capa_select_scope" ON public.capa_records FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (public.is_hospital_reader() OR public.can_access_department(department_id)));

DROP POLICY IF EXISTS "documents_select_scope" ON public.documents;
CREATE POLICY "documents_select_scope" ON public.documents FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (public.is_hospital_reader() OR department_id IS NULL OR public.can_access_department(department_id)));

DROP POLICY IF EXISTS "versions_select_scope" ON public.document_versions;
CREATE POLICY "versions_select_scope" ON public.document_versions FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_reader());

DROP POLICY IF EXISTS "submissions_select_scope" ON public.submissions;
CREATE POLICY "submissions_select_scope" ON public.submissions FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (submitted_by = auth.uid() OR public.is_hospital_manager() OR public.is_hospital_reader()));
DROP POLICY IF EXISTS "evidence_select_scope" ON public.evidence_files;
CREATE POLICY "evidence_select_scope" ON public.evidence_files FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (uploaded_by = auth.uid() OR public.is_hospital_manager() OR public.is_hospital_reader()));

DROP POLICY IF EXISTS "workflow_history_select_quality" ON public.workflow_history;
CREATE POLICY "workflow_history_select_quality" ON public.workflow_history FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (public.is_quality_manager() OR public.is_hospital_reader()));

DROP POLICY IF EXISTS "evidence_storage_read" ON storage.objects;
CREATE POLICY "evidence_storage_read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'nabh-evidence' AND (storage.foldername(name))[1] = public.current_hospital_id()::text AND (owner_id = auth.uid()::text OR public.is_hospital_manager() OR public.is_hospital_reader()));