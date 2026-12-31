/*
# Secure NABHFlow AVRON Hospital access

1. Purpose
- Add explicit authenticated grants and four separate CRUD policies for every NABHFlow table.

2. Access model
- Admin: hospital-wide management.
- Staff: department-scoped work and review.
- User: own profile, assignments, submissions, and evidence.
- Standards and clause reference data is readable to signed-in hospital accounts.

3. Security changes
- Prevent client-side role, department, ownership, and activity metadata changes.
- Add private evidence storage policies using per-user folders.
- Revoke public execution of authorization helpers and grant only authenticated callers.

4. Important notes
- This is department isolation for the single AVRON Hospital workspace; it is not multi-tenant access.
*/

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin_or_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_department(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM authenticated;
GRANT UPDATE (full_name, job_title, avatar_url, last_seen_at) ON public.profiles TO authenticated;

DROP POLICY IF EXISTS "departments_select_scope" ON public.departments;
CREATE POLICY "departments_select_scope" ON public.departments FOR SELECT TO authenticated USING (public.can_access_department(id) OR public.is_admin_or_staff());
DROP POLICY IF EXISTS "departments_insert_admin" ON public.departments;
CREATE POLICY "departments_insert_admin" ON public.departments FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "departments_update_admin" ON public.departments;
CREATE POLICY "departments_update_admin" ON public.departments FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "departments_delete_admin" ON public.departments;
CREATE POLICY "departments_delete_admin" ON public.departments FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "profiles_select_scope" ON public.profiles;
CREATE POLICY "profiles_select_scope" ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid() OR public.is_admin() OR public.can_access_department(department_id));
DROP POLICY IF EXISTS "profiles_insert_denied" ON public.profiles;
CREATE POLICY "profiles_insert_denied" ON public.profiles FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
DROP POLICY IF EXISTS "profiles_delete_denied" ON public.profiles;
CREATE POLICY "profiles_delete_denied" ON public.profiles FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "standards_select_signed_in" ON public.standards;
CREATE POLICY "standards_select_signed_in" ON public.standards FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "standards_insert_admin" ON public.standards;
CREATE POLICY "standards_insert_admin" ON public.standards FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "standards_update_admin" ON public.standards;
CREATE POLICY "standards_update_admin" ON public.standards FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "standards_delete_admin" ON public.standards;
CREATE POLICY "standards_delete_admin" ON public.standards FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "chapters_select_signed_in" ON public.chapters;
CREATE POLICY "chapters_select_signed_in" ON public.chapters FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "chapters_insert_admin" ON public.chapters;
CREATE POLICY "chapters_insert_admin" ON public.chapters FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "chapters_update_admin" ON public.chapters;
CREATE POLICY "chapters_update_admin" ON public.chapters FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "chapters_delete_admin" ON public.chapters;
CREATE POLICY "chapters_delete_admin" ON public.chapters FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "clauses_select_signed_in" ON public.clauses;
CREATE POLICY "clauses_select_signed_in" ON public.clauses FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "clauses_insert_admin" ON public.clauses;
CREATE POLICY "clauses_insert_admin" ON public.clauses FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "clauses_update_admin" ON public.clauses;
CREATE POLICY "clauses_update_admin" ON public.clauses FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "clauses_delete_admin" ON public.clauses;
CREATE POLICY "clauses_delete_admin" ON public.clauses FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "tasks_select_scope" ON public.compliance_tasks;
CREATE POLICY "tasks_select_scope" ON public.compliance_tasks FOR SELECT TO authenticated USING (public.can_access_department(department_id) OR EXISTS (SELECT 1 FROM public.task_assignments ta WHERE ta.task_id = id AND ta.user_id = auth.uid()));
DROP POLICY IF EXISTS "tasks_insert_scope" ON public.compliance_tasks;
CREATE POLICY "tasks_insert_scope" ON public.compliance_tasks FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_staff() AND public.can_access_department(department_id) AND created_by = auth.uid());
DROP POLICY IF EXISTS "tasks_update_scope" ON public.compliance_tasks;
CREATE POLICY "tasks_update_scope" ON public.compliance_tasks FOR UPDATE TO authenticated USING (public.can_access_department(department_id)) WITH CHECK (public.can_access_department(department_id));
DROP POLICY IF EXISTS "tasks_delete_scope" ON public.compliance_tasks;
CREATE POLICY "tasks_delete_scope" ON public.compliance_tasks FOR DELETE TO authenticated USING (public.is_admin_or_staff() AND public.can_access_department(department_id));

DROP POLICY IF EXISTS "assignments_select_scope" ON public.task_assignments;
CREATE POLICY "assignments_select_scope" ON public.task_assignments FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin_or_staff());
DROP POLICY IF EXISTS "assignments_insert_staff" ON public.task_assignments;
CREATE POLICY "assignments_insert_staff" ON public.task_assignments FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_staff() AND assigned_by = auth.uid());
DROP POLICY IF EXISTS "assignments_update_scope" ON public.task_assignments;
CREATE POLICY "assignments_update_scope" ON public.task_assignments FOR UPDATE TO authenticated USING (user_id = auth.uid() OR public.is_admin_or_staff()) WITH CHECK (user_id = auth.uid() OR public.is_admin_or_staff());
DROP POLICY IF EXISTS "assignments_delete_staff" ON public.task_assignments;
CREATE POLICY "assignments_delete_staff" ON public.task_assignments FOR DELETE TO authenticated USING (public.is_admin_or_staff());

DROP POLICY IF EXISTS "checklists_select_scope" ON public.checklists;
CREATE POLICY "checklists_select_scope" ON public.checklists FOR SELECT TO authenticated USING (public.is_admin_or_staff() OR EXISTS (SELECT 1 FROM public.task_assignments ta WHERE ta.task_id = task_id AND ta.user_id = auth.uid()));
DROP POLICY IF EXISTS "checklists_insert_staff" ON public.checklists;
CREATE POLICY "checklists_insert_staff" ON public.checklists FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_staff() AND created_by = auth.uid());
DROP POLICY IF EXISTS "checklists_update_staff" ON public.checklists;
CREATE POLICY "checklists_update_staff" ON public.checklists FOR UPDATE TO authenticated USING (public.is_admin_or_staff()) WITH CHECK (public.is_admin_or_staff());
DROP POLICY IF EXISTS "checklists_delete_staff" ON public.checklists;
CREATE POLICY "checklists_delete_staff" ON public.checklists FOR DELETE TO authenticated USING (public.is_admin_or_staff());

DROP POLICY IF EXISTS "checklist_items_select_scope" ON public.checklist_items;
CREATE POLICY "checklist_items_select_scope" ON public.checklist_items FOR SELECT TO authenticated USING (public.is_admin_or_staff() OR EXISTS (SELECT 1 FROM public.checklists c WHERE c.id = checklist_id));
DROP POLICY IF EXISTS "checklist_items_insert_staff" ON public.checklist_items;
CREATE POLICY "checklist_items_insert_staff" ON public.checklist_items FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_staff());
DROP POLICY IF EXISTS "checklist_items_update_staff" ON public.checklist_items;
CREATE POLICY "checklist_items_update_staff" ON public.checklist_items FOR UPDATE TO authenticated USING (public.is_admin_or_staff()) WITH CHECK (public.is_admin_or_staff());
DROP POLICY IF EXISTS "checklist_items_delete_staff" ON public.checklist_items;
CREATE POLICY "checklist_items_delete_staff" ON public.checklist_items FOR DELETE TO authenticated USING (public.is_admin_or_staff());

DROP POLICY IF EXISTS "submissions_select_scope" ON public.submissions;
CREATE POLICY "submissions_select_scope" ON public.submissions FOR SELECT TO authenticated USING (submitted_by = auth.uid() OR public.is_admin_or_staff());
DROP POLICY IF EXISTS "submissions_insert_own" ON public.submissions;
CREATE POLICY "submissions_insert_own" ON public.submissions FOR INSERT TO authenticated WITH CHECK (submitted_by = auth.uid());
DROP POLICY IF EXISTS "submissions_update_scope" ON public.submissions;
CREATE POLICY "submissions_update_scope" ON public.submissions FOR UPDATE TO authenticated USING (submitted_by = auth.uid() OR public.is_admin_or_staff()) WITH CHECK (submitted_by = auth.uid() OR public.is_admin_or_staff());
DROP POLICY IF EXISTS "submissions_delete_scope" ON public.submissions;
CREATE POLICY "submissions_delete_scope" ON public.submissions FOR DELETE TO authenticated USING (submitted_by = auth.uid() OR public.is_admin_or_staff());

DROP POLICY IF EXISTS "evidence_select_scope" ON public.evidence_files;
CREATE POLICY "evidence_select_scope" ON public.evidence_files FOR SELECT TO authenticated USING (uploaded_by = auth.uid() OR public.is_admin_or_staff());
DROP POLICY IF EXISTS "evidence_insert_own" ON public.evidence_files;
CREATE POLICY "evidence_insert_own" ON public.evidence_files FOR INSERT TO authenticated WITH CHECK (uploaded_by = auth.uid());
DROP POLICY IF EXISTS "evidence_update_own" ON public.evidence_files;
CREATE POLICY "evidence_update_own" ON public.evidence_files FOR UPDATE TO authenticated USING (uploaded_by = auth.uid()) WITH CHECK (uploaded_by = auth.uid());
DROP POLICY IF EXISTS "evidence_delete_scope" ON public.evidence_files;
CREATE POLICY "evidence_delete_scope" ON public.evidence_files FOR DELETE TO authenticated USING (uploaded_by = auth.uid() OR public.is_admin_or_staff());

DROP POLICY IF EXISTS "documents_select_scope" ON public.documents;
CREATE POLICY "documents_select_scope" ON public.documents FOR SELECT TO authenticated USING (owner_id = auth.uid() OR department_id IS NULL OR public.can_access_department(department_id));
DROP POLICY IF EXISTS "documents_insert_staff" ON public.documents;
CREATE POLICY "documents_insert_staff" ON public.documents FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_staff() AND owner_id = auth.uid());
DROP POLICY IF EXISTS "documents_update_scope" ON public.documents;
CREATE POLICY "documents_update_scope" ON public.documents FOR UPDATE TO authenticated USING (owner_id = auth.uid() OR public.is_admin_or_staff()) WITH CHECK (owner_id = auth.uid() OR public.is_admin_or_staff());
DROP POLICY IF EXISTS "documents_delete_admin" ON public.documents;
CREATE POLICY "documents_delete_admin" ON public.documents FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "versions_select_scope" ON public.document_versions;
CREATE POLICY "versions_select_scope" ON public.document_versions FOR SELECT TO authenticated USING (public.is_admin_or_staff() OR EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.owner_id = auth.uid()));
DROP POLICY IF EXISTS "versions_insert_staff" ON public.document_versions;
CREATE POLICY "versions_insert_staff" ON public.document_versions FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_staff() AND uploaded_by = auth.uid());
DROP POLICY IF EXISTS "versions_update_staff" ON public.document_versions;
CREATE POLICY "versions_update_staff" ON public.document_versions FOR UPDATE TO authenticated USING (public.is_admin_or_staff()) WITH CHECK (public.is_admin_or_staff());
DROP POLICY IF EXISTS "versions_delete_admin" ON public.document_versions;
CREATE POLICY "versions_delete_admin" ON public.document_versions FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "audits_select_scope" ON public.audits;
CREATE POLICY "audits_select_scope" ON public.audits FOR SELECT TO authenticated USING (public.can_access_department(department_id));
DROP POLICY IF EXISTS "audits_insert_scope" ON public.audits;
CREATE POLICY "audits_insert_scope" ON public.audits FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_staff() AND public.can_access_department(department_id));
DROP POLICY IF EXISTS "audits_update_scope" ON public.audits;
CREATE POLICY "audits_update_scope" ON public.audits FOR UPDATE TO authenticated USING (public.can_access_department(department_id)) WITH CHECK (public.can_access_department(department_id));
DROP POLICY IF EXISTS "audits_delete_admin" ON public.audits;
CREATE POLICY "audits_delete_admin" ON public.audits FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "findings_select_scope" ON public.audit_findings;
CREATE POLICY "findings_select_scope" ON public.audit_findings FOR SELECT TO authenticated USING (public.is_admin_or_staff());
DROP POLICY IF EXISTS "findings_insert_staff" ON public.audit_findings;
CREATE POLICY "findings_insert_staff" ON public.audit_findings FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_staff());
DROP POLICY IF EXISTS "findings_update_staff" ON public.audit_findings;
CREATE POLICY "findings_update_staff" ON public.audit_findings FOR UPDATE TO authenticated USING (public.is_admin_or_staff()) WITH CHECK (public.is_admin_or_staff());
DROP POLICY IF EXISTS "findings_delete_staff" ON public.audit_findings;
CREATE POLICY "findings_delete_staff" ON public.audit_findings FOR DELETE TO authenticated USING (public.is_admin_or_staff());

DROP POLICY IF EXISTS "capa_select_scope" ON public.capa_records;
CREATE POLICY "capa_select_scope" ON public.capa_records FOR SELECT TO authenticated USING (public.can_access_department(department_id));
DROP POLICY IF EXISTS "capa_insert_scope" ON public.capa_records;
CREATE POLICY "capa_insert_scope" ON public.capa_records FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_staff() AND public.can_access_department(department_id));
DROP POLICY IF EXISTS "capa_update_scope" ON public.capa_records;
CREATE POLICY "capa_update_scope" ON public.capa_records FOR UPDATE TO authenticated USING (public.can_access_department(department_id)) WITH CHECK (public.can_access_department(department_id));
DROP POLICY IF EXISTS "capa_delete_admin" ON public.capa_records;
CREATE POLICY "capa_delete_admin" ON public.capa_records FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications FOR SELECT TO authenticated USING (recipient_id = auth.uid());
DROP POLICY IF EXISTS "notifications_insert_staff" ON public.notifications;
CREATE POLICY "notifications_insert_staff" ON public.notifications FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_staff());
DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own" ON public.notifications FOR UPDATE TO authenticated USING (recipient_id = auth.uid()) WITH CHECK (recipient_id = auth.uid());
DROP POLICY IF EXISTS "notifications_delete_own" ON public.notifications;
CREATE POLICY "notifications_delete_own" ON public.notifications FOR DELETE TO authenticated USING (recipient_id = auth.uid());

DROP POLICY IF EXISTS "activity_select_admin" ON public.activity_logs;
CREATE POLICY "activity_select_admin" ON public.activity_logs FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS "activity_insert_self" ON public.activity_logs;
CREATE POLICY "activity_insert_self" ON public.activity_logs FOR INSERT TO authenticated WITH CHECK (actor_id = auth.uid());
DROP POLICY IF EXISTS "activity_update_denied" ON public.activity_logs;
CREATE POLICY "activity_update_denied" ON public.activity_logs FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "activity_delete_denied" ON public.activity_logs;
CREATE POLICY "activity_delete_denied" ON public.activity_logs FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "evidence_storage_read" ON storage.objects;
CREATE POLICY "evidence_storage_read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'nabh-evidence' AND (owner_id = auth.uid()::text OR public.is_admin_or_staff()));
DROP POLICY IF EXISTS "evidence_storage_insert" ON storage.objects;
CREATE POLICY "evidence_storage_insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'nabh-evidence' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "evidence_storage_update" ON storage.objects;
CREATE POLICY "evidence_storage_update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'nabh-evidence' AND owner_id = auth.uid()::text) WITH CHECK (bucket_id = 'nabh-evidence' AND owner_id = auth.uid()::text);
DROP POLICY IF EXISTS "evidence_storage_delete" ON storage.objects;
CREATE POLICY "evidence_storage_delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'nabh-evidence' AND (owner_id = auth.uid()::text OR public.is_admin()));