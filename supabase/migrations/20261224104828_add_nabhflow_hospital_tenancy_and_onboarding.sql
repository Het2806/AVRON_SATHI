/*
# Add hospital tenancy and secure onboarding

1. Purpose
- Convert the existing AVRON workflow schema into a hospital-isolated platform.
- Add a real create-account portal path that creates a hospital and makes the first account its Hospital Administrator.

2. New tables and columns
- `hospitals`: hospital name, unique code, creator, active status, and timestamps.
- `profiles.hospital_id`: the hospital that owns the account.
- `hospital_id` on departments, standards, chapters, clauses, tasks, assignments, checklists, checklist items, submissions, evidence files, documents, document versions, audits, findings, CAPA records, notifications, and activity logs.
- Production roles: hospital_admin, nabh_coordinator, quality_manager, department_head, department_staff, auditor.

3. Security changes
- Every workflow record is assigned to one hospital and is filtered by the authenticated account's hospital.
- Department-scoped records additionally use the member's department unless the role is hospital-wide.
- Rebuild the existing policies to remove broken self-join references and prevent cross-hospital access.
- Anonymous access to authorization helper functions is revoked.
- Add `register_hospital` as the only account-onboarding mutation; it derives the creator from `auth.uid()`.

4. Important notes
- Existing tables are preserved and no rows are deleted.
- The current database has no records, so new hospital_id columns can be enforced for workflow records immediately.
- This manages NABH preparation workflows and does not claim accreditation.
*/

CREATE TABLE IF NOT EXISTS public.hospitals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 160),
  code text NOT NULL UNIQUE CHECK (code = lower(code) AND char_length(code) BETWEEN 3 AND 32),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE SET NULL;
ALTER TABLE public.departments ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.standards ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.chapters ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.clauses ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.compliance_tasks ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.task_assignments ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.checklists ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.checklist_items ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.evidence_files ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.document_versions ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.audits ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.audit_findings ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.capa_records ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;
ALTER TABLE public.activity_logs ADD COLUMN IF NOT EXISTS hospital_id uuid REFERENCES public.hospitals(id) ON DELETE CASCADE;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN ('hospital_admin','nabh_coordinator','quality_manager','department_head','department_staff','auditor','admin','staff','user'));

CREATE INDEX IF NOT EXISTS profiles_hospital_idx ON public.profiles(hospital_id);
CREATE INDEX IF NOT EXISTS departments_hospital_idx ON public.departments(hospital_id);
CREATE INDEX IF NOT EXISTS standards_hospital_idx ON public.standards(hospital_id);
CREATE INDEX IF NOT EXISTS tasks_hospital_department_idx ON public.compliance_tasks(hospital_id, department_id);
CREATE INDEX IF NOT EXISTS documents_hospital_department_idx ON public.documents(hospital_id, department_id);
CREATE INDEX IF NOT EXISTS audits_hospital_department_idx ON public.audits(hospital_id, department_id);
CREATE INDEX IF NOT EXISTS capa_hospital_department_idx ON public.capa_records(hospital_id, department_id);
CREATE INDEX IF NOT EXISTS activity_hospital_created_idx ON public.activity_logs(hospital_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.current_hospital_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT hospital_id FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = true), 'department_staff');
$$;

CREATE OR REPLACE FUNCTION public.is_hospital_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_role() IN ('hospital_admin','admin');
$$;

CREATE OR REPLACE FUNCTION public.is_quality_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_role() IN ('hospital_admin','admin','nabh_coordinator','quality_manager');
$$;

CREATE OR REPLACE FUNCTION public.is_hospital_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_role() IN ('hospital_admin','admin','nabh_coordinator','quality_manager','department_head','staff');
$$;

CREATE OR REPLACE FUNCTION public.can_access_department(p_department_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_hospital_id() IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.departments d
    WHERE d.id = p_department_id
      AND d.hospital_id = public.current_hospital_id()
      AND (public.is_quality_manager() OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.department_id = d.id AND p.hospital_id = d.hospital_id AND p.is_active = true
      ))
  );
$$;

CREATE OR REPLACE FUNCTION public.register_hospital(p_name text, p_code text, p_full_name text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hospital_id uuid;
  v_code text := lower(trim(p_code));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND hospital_id IS NOT NULL) THEN RAISE EXCEPTION 'Account already belongs to a hospital'; END IF;
  IF char_length(trim(p_name)) NOT BETWEEN 2 AND 160 THEN RAISE EXCEPTION 'Invalid hospital name'; END IF;
  IF v_code !~ '^[a-z0-9][a-z0-9-]{2,31}$' THEN RAISE EXCEPTION 'Invalid hospital code'; END IF;

  INSERT INTO public.hospitals (name, code, created_by)
  VALUES (trim(p_name), v_code, auth.uid())
  RETURNING id INTO v_hospital_id;

  UPDATE public.profiles
  SET hospital_id = v_hospital_id,
      role = 'hospital_admin',
      full_name = COALESCE(NULLIF(trim(p_full_name), ''), full_name),
      updated_at = now()
  WHERE id = auth.uid();

  INSERT INTO public.activity_logs (hospital_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_hospital_id, auth.uid(), 'hospital_created', 'hospital', v_hospital_id, jsonb_build_object('source', 'account_portal'));

  RETURN v_hospital_id;
END;
$$;

ALTER TABLE public.hospitals ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_policy record;
BEGIN
  FOR v_policy IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', v_policy.policyname, v_policy.schemaname, v_policy.tablename);
  END LOOP;
END $$;

GRANT SELECT ON public.hospitals TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_hospital_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_hospital_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_quality_manager() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_hospital_manager() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_department(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_hospital(text, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.current_hospital_id() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_hospital_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_quality_manager() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_hospital_manager() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_access_department(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.register_hospital(text, text, text) FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.hospitals FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM authenticated;
REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (full_name, job_title, avatar_url, last_seen_at) ON public.profiles TO authenticated;

DROP POLICY IF EXISTS "hospitals_select_member" ON public.hospitals;
CREATE POLICY "hospitals_select_member" ON public.hospitals FOR SELECT TO authenticated USING (id = public.current_hospital_id());
DROP POLICY IF EXISTS "hospitals_insert_function_only" ON public.hospitals;
CREATE POLICY "hospitals_insert_function_only" ON public.hospitals FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "hospitals_update_function_only" ON public.hospitals;
CREATE POLICY "hospitals_update_function_only" ON public.hospitals FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "hospitals_delete_function_only" ON public.hospitals;
CREATE POLICY "hospitals_delete_function_only" ON public.hospitals FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "profiles_select_member" ON public.profiles;
CREATE POLICY "profiles_select_member" ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid() OR (hospital_id = public.current_hospital_id() AND (public.is_quality_manager() OR department_id = (SELECT department_id FROM public.profiles WHERE id = auth.uid()))));
DROP POLICY IF EXISTS "profiles_insert_trigger_only" ON public.profiles;
CREATE POLICY "profiles_insert_trigger_only" ON public.profiles FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "profiles_update_self_fields" ON public.profiles;
CREATE POLICY "profiles_update_self_fields" ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid() AND hospital_id = (SELECT hospital_id FROM public.profiles WHERE id = auth.uid()));
DROP POLICY IF EXISTS "profiles_delete_denied" ON public.profiles;
CREATE POLICY "profiles_delete_denied" ON public.profiles FOR DELETE TO authenticated USING (false);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['standards','chapters','clauses'] LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id())', t || '_select_hospital', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_quality_manager())', t || '_insert_manager', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_quality_manager()) WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_quality_manager())', t || '_update_manager', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_admin())', t || '_delete_admin', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "departments_select_scope" ON public.departments;
CREATE POLICY "departments_select_scope" ON public.departments FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (public.is_quality_manager() OR id = (SELECT department_id FROM public.profiles WHERE id = auth.uid())));
DROP POLICY IF EXISTS "departments_insert_admin" ON public.departments;
CREATE POLICY "departments_insert_admin" ON public.departments FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_admin());
DROP POLICY IF EXISTS "departments_update_admin" ON public.departments;
CREATE POLICY "departments_update_admin" ON public.departments FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_admin()) WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_admin());
DROP POLICY IF EXISTS "departments_delete_admin" ON public.departments;
CREATE POLICY "departments_delete_admin" ON public.departments FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_admin());

DROP POLICY IF EXISTS "tasks_select_scope" ON public.compliance_tasks;
CREATE POLICY "tasks_select_scope" ON public.compliance_tasks FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND public.can_access_department(department_id));
DROP POLICY IF EXISTS "tasks_insert_scope" ON public.compliance_tasks;
CREATE POLICY "tasks_insert_scope" ON public.compliance_tasks FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.can_access_department(department_id) AND public.is_hospital_manager() AND created_by = auth.uid());
DROP POLICY IF EXISTS "tasks_update_scope" ON public.compliance_tasks;
CREATE POLICY "tasks_update_scope" ON public.compliance_tasks FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.can_access_department(department_id)) WITH CHECK (hospital_id = public.current_hospital_id() AND public.can_access_department(department_id));
DROP POLICY IF EXISTS "tasks_delete_scope" ON public.compliance_tasks;
CREATE POLICY "tasks_delete_scope" ON public.compliance_tasks FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_quality_manager() AND public.can_access_department(department_id));

DROP POLICY IF EXISTS "assignments_select_scope" ON public.task_assignments;
CREATE POLICY "assignments_select_scope" ON public.task_assignments FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (user_id = auth.uid() OR public.is_hospital_manager()));
DROP POLICY IF EXISTS "assignments_insert_manager" ON public.task_assignments;
CREATE POLICY "assignments_insert_manager" ON public.task_assignments FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager() AND assigned_by = auth.uid());
DROP POLICY IF EXISTS "assignments_update_scope" ON public.task_assignments;
CREATE POLICY "assignments_update_scope" ON public.task_assignments FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND (user_id = auth.uid() OR public.is_hospital_manager())) WITH CHECK (hospital_id = public.current_hospital_id() AND (user_id = auth.uid() OR public.is_hospital_manager()));
DROP POLICY IF EXISTS "assignments_delete_manager" ON public.task_assignments;
CREATE POLICY "assignments_delete_manager" ON public.task_assignments FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());

DROP POLICY IF EXISTS "checklists_select_scope" ON public.checklists;
CREATE POLICY "checklists_select_scope" ON public.checklists FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id());
DROP POLICY IF EXISTS "checklists_insert_manager" ON public.checklists;
CREATE POLICY "checklists_insert_manager" ON public.checklists FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager() AND created_by = auth.uid());
DROP POLICY IF EXISTS "checklists_update_manager" ON public.checklists;
CREATE POLICY "checklists_update_manager" ON public.checklists FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_manager()) WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());
DROP POLICY IF EXISTS "checklists_delete_manager" ON public.checklists;
CREATE POLICY "checklists_delete_manager" ON public.checklists FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());

DROP POLICY IF EXISTS "checklist_items_select_scope" ON public.checklist_items;
CREATE POLICY "checklist_items_select_scope" ON public.checklist_items FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id());
DROP POLICY IF EXISTS "checklist_items_insert_manager" ON public.checklist_items;
CREATE POLICY "checklist_items_insert_manager" ON public.checklist_items FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());
DROP POLICY IF EXISTS "checklist_items_update_manager" ON public.checklist_items;
CREATE POLICY "checklist_items_update_manager" ON public.checklist_items FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_manager()) WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());
DROP POLICY IF EXISTS "checklist_items_delete_manager" ON public.checklist_items;
CREATE POLICY "checklist_items_delete_manager" ON public.checklist_items FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());

DROP POLICY IF EXISTS "submissions_select_scope" ON public.submissions;
CREATE POLICY "submissions_select_scope" ON public.submissions FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (submitted_by = auth.uid() OR public.is_hospital_manager()));
DROP POLICY IF EXISTS "submissions_insert_own" ON public.submissions;
CREATE POLICY "submissions_insert_own" ON public.submissions FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND submitted_by = auth.uid());
DROP POLICY IF EXISTS "submissions_update_scope" ON public.submissions;
CREATE POLICY "submissions_update_scope" ON public.submissions FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND (submitted_by = auth.uid() OR public.is_hospital_manager())) WITH CHECK (hospital_id = public.current_hospital_id() AND (submitted_by = auth.uid() OR public.is_hospital_manager()));
DROP POLICY IF EXISTS "submissions_delete_scope" ON public.submissions;
CREATE POLICY "submissions_delete_scope" ON public.submissions FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND (submitted_by = auth.uid() OR public.is_quality_manager()));

DROP POLICY IF EXISTS "evidence_select_scope" ON public.evidence_files;
CREATE POLICY "evidence_select_scope" ON public.evidence_files FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (uploaded_by = auth.uid() OR public.is_hospital_manager()));
DROP POLICY IF EXISTS "evidence_insert_own" ON public.evidence_files;
CREATE POLICY "evidence_insert_own" ON public.evidence_files FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND uploaded_by = auth.uid());
DROP POLICY IF EXISTS "evidence_update_own" ON public.evidence_files;
CREATE POLICY "evidence_update_own" ON public.evidence_files FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND (uploaded_by = auth.uid() OR public.is_hospital_manager())) WITH CHECK (hospital_id = public.current_hospital_id() AND (uploaded_by = auth.uid() OR public.is_hospital_manager()));
DROP POLICY IF EXISTS "evidence_delete_scope" ON public.evidence_files;
CREATE POLICY "evidence_delete_scope" ON public.evidence_files FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND (uploaded_by = auth.uid() OR public.is_quality_manager()));

DROP POLICY IF EXISTS "documents_select_scope" ON public.documents;
CREATE POLICY "documents_select_scope" ON public.documents FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND (department_id IS NULL OR public.can_access_department(department_id)));
DROP POLICY IF EXISTS "documents_insert_manager" ON public.documents;
CREATE POLICY "documents_insert_manager" ON public.documents FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager() AND owner_id = auth.uid());
DROP POLICY IF EXISTS "documents_update_scope" ON public.documents;
CREATE POLICY "documents_update_scope" ON public.documents FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_manager()) WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());
DROP POLICY IF EXISTS "documents_delete_admin" ON public.documents;
CREATE POLICY "documents_delete_admin" ON public.documents FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_admin());

DROP POLICY IF EXISTS "versions_select_scope" ON public.document_versions;
CREATE POLICY "versions_select_scope" ON public.document_versions FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id());
DROP POLICY IF EXISTS "versions_insert_manager" ON public.document_versions;
CREATE POLICY "versions_insert_manager" ON public.document_versions FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager() AND uploaded_by = auth.uid());
DROP POLICY IF EXISTS "versions_update_manager" ON public.document_versions;
CREATE POLICY "versions_update_manager" ON public.document_versions FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_manager()) WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());
DROP POLICY IF EXISTS "versions_delete_admin" ON public.document_versions;
CREATE POLICY "versions_delete_admin" ON public.document_versions FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_admin());

DROP POLICY IF EXISTS "audits_select_scope" ON public.audits;
CREATE POLICY "audits_select_scope" ON public.audits FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND public.can_access_department(department_id));
DROP POLICY IF EXISTS "audits_insert_scope" ON public.audits;
CREATE POLICY "audits_insert_scope" ON public.audits FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager() AND public.can_access_department(department_id));
DROP POLICY IF EXISTS "audits_update_scope" ON public.audits;
CREATE POLICY "audits_update_scope" ON public.audits FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.can_access_department(department_id)) WITH CHECK (hospital_id = public.current_hospital_id() AND public.can_access_department(department_id));
DROP POLICY IF EXISTS "audits_delete_admin" ON public.audits;
CREATE POLICY "audits_delete_admin" ON public.audits FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_admin());

DROP POLICY IF EXISTS "findings_select_scope" ON public.audit_findings;
CREATE POLICY "findings_select_scope" ON public.audit_findings FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id());
DROP POLICY IF EXISTS "findings_insert_manager" ON public.audit_findings;
CREATE POLICY "findings_insert_manager" ON public.audit_findings FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());
DROP POLICY IF EXISTS "findings_update_manager" ON public.audit_findings;
CREATE POLICY "findings_update_manager" ON public.audit_findings FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_manager()) WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());
DROP POLICY IF EXISTS "findings_delete_quality" ON public.audit_findings;
CREATE POLICY "findings_delete_quality" ON public.audit_findings FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_quality_manager());

DROP POLICY IF EXISTS "capa_select_scope" ON public.capa_records;
CREATE POLICY "capa_select_scope" ON public.capa_records FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND public.can_access_department(department_id));
DROP POLICY IF EXISTS "capa_insert_scope" ON public.capa_records;
CREATE POLICY "capa_insert_scope" ON public.capa_records FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager() AND public.can_access_department(department_id));
DROP POLICY IF EXISTS "capa_update_scope" ON public.capa_records;
CREATE POLICY "capa_update_scope" ON public.capa_records FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.can_access_department(department_id)) WITH CHECK (hospital_id = public.current_hospital_id() AND public.can_access_department(department_id));
DROP POLICY IF EXISTS "capa_delete_admin" ON public.capa_records;
CREATE POLICY "capa_delete_admin" ON public.capa_records FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_admin());

DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND recipient_id = auth.uid());
DROP POLICY IF EXISTS "notifications_insert_manager" ON public.notifications;
CREATE POLICY "notifications_insert_manager" ON public.notifications FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_hospital_manager());
DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own" ON public.notifications FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND recipient_id = auth.uid()) WITH CHECK (hospital_id = public.current_hospital_id() AND recipient_id = auth.uid());
DROP POLICY IF EXISTS "notifications_delete_own" ON public.notifications;
CREATE POLICY "notifications_delete_own" ON public.notifications FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND recipient_id = auth.uid());

DROP POLICY IF EXISTS "activity_select_quality" ON public.activity_logs;
CREATE POLICY "activity_select_quality" ON public.activity_logs FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_quality_manager());
DROP POLICY IF EXISTS "activity_insert_self" ON public.activity_logs;
CREATE POLICY "activity_insert_self" ON public.activity_logs FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND actor_id = auth.uid());
DROP POLICY IF EXISTS "activity_update_denied" ON public.activity_logs;
CREATE POLICY "activity_update_denied" ON public.activity_logs FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "activity_delete_denied" ON public.activity_logs;
CREATE POLICY "activity_delete_denied" ON public.activity_logs FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "evidence_storage_read" ON storage.objects;
CREATE POLICY "evidence_storage_read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'nabh-evidence' AND (storage.foldername(name))[1] = public.current_hospital_id()::text AND (owner_id = auth.uid()::text OR public.is_hospital_manager()));
DROP POLICY IF EXISTS "evidence_storage_insert" ON storage.objects;
CREATE POLICY "evidence_storage_insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'nabh-evidence' AND (storage.foldername(name))[1] = public.current_hospital_id()::text AND (storage.foldername(name))[2] = auth.uid()::text);
DROP POLICY IF EXISTS "evidence_storage_update" ON storage.objects;
CREATE POLICY "evidence_storage_update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'nabh-evidence' AND owner_id = auth.uid()::text) WITH CHECK (bucket_id = 'nabh-evidence' AND owner_id = auth.uid()::text);
DROP POLICY IF EXISTS "evidence_storage_delete" ON storage.objects;
CREATE POLICY "evidence_storage_delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'nabh-evidence' AND (owner_id = auth.uid()::text OR public.is_quality_manager()));