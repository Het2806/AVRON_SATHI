/*
# Add live compliance state and workflow history

1. Purpose
- Add the fields needed to calculate real standard and clause readiness.
- Preserve every status transition for compliance tasks, submissions, and CAPA records.

2. Modified tables
- `clauses.compliance_status`: not_assessed, in_progress, compliant, partially_compliant, or non_compliant.
- `clauses.responsible_department_id`: the department responsible for the objective element.
- `clauses.is_objective_element`: distinguishes objective elements from explanatory clauses.

3. New table
- `workflow_history`: hospital, actor, record type, record id, previous status, new status, remarks, and timestamp.

4. Security
- Workflow history is readable only to quality roles and cannot be updated or deleted by client roles.
- Status-change triggers append history inside the database.
*/

ALTER TABLE public.clauses ADD COLUMN IF NOT EXISTS compliance_status text NOT NULL DEFAULT 'not_assessed';
ALTER TABLE public.clauses ADD COLUMN IF NOT EXISTS responsible_department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL;
ALTER TABLE public.clauses ADD COLUMN IF NOT EXISTS is_objective_element boolean NOT NULL DEFAULT true;
ALTER TABLE public.clauses DROP CONSTRAINT IF EXISTS clauses_compliance_status_check;
ALTER TABLE public.clauses ADD CONSTRAINT clauses_compliance_status_check CHECK (compliance_status IN ('not_assessed','in_progress','compliant','partially_compliant','non_compliant'));
CREATE INDEX IF NOT EXISTS clauses_hospital_status_idx ON public.clauses(hospital_id, compliance_status);

CREATE TABLE IF NOT EXISTS public.workflow_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospital_id uuid NOT NULL REFERENCES public.hospitals(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  entity_type text NOT NULL CHECK (entity_type IN ('compliance_task','submission','capa_record')),
  entity_id uuid NOT NULL,
  previous_status text,
  new_status text NOT NULL,
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS workflow_history_entity_idx ON public.workflow_history(hospital_id, entity_type, entity_id, created_at DESC);
ALTER TABLE public.workflow_history ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.workflow_history TO authenticated;
REVOKE UPDATE, DELETE ON public.workflow_history FROM authenticated;

CREATE OR REPLACE FUNCTION public.record_workflow_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entity_type text;
  v_old_status text;
  v_new_status text;
BEGIN
  IF TG_TABLE_NAME = 'compliance_tasks' THEN v_entity_type := 'compliance_task';
  ELSIF TG_TABLE_NAME = 'submissions' THEN v_entity_type := 'submission';
  ELSE v_entity_type := 'capa_record';
  END IF;

  v_old_status := OLD.status;
  v_new_status := NEW.status;
  IF v_old_status IS DISTINCT FROM v_new_status THEN
    INSERT INTO public.workflow_history (hospital_id, actor_id, entity_type, entity_id, previous_status, new_status, remarks)
    VALUES (NEW.hospital_id, auth.uid(), v_entity_type, NEW.id, v_old_status, v_new_status, COALESCE(NEW.review_remarks, NEW.verification_notes));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS compliance_task_status_history ON public.compliance_tasks;
CREATE TRIGGER compliance_task_status_history AFTER UPDATE OF status ON public.compliance_tasks FOR EACH ROW EXECUTE FUNCTION public.record_workflow_status_change();
DROP TRIGGER IF EXISTS submission_status_history ON public.submissions;
CREATE TRIGGER submission_status_history AFTER UPDATE OF status ON public.submissions FOR EACH ROW EXECUTE FUNCTION public.record_workflow_status_change();
DROP TRIGGER IF EXISTS capa_status_history ON public.capa_records;
CREATE TRIGGER capa_status_history AFTER UPDATE OF status ON public.capa_records FOR EACH ROW EXECUTE FUNCTION public.record_workflow_status_change();

DROP POLICY IF EXISTS "workflow_history_select_quality" ON public.workflow_history;
CREATE POLICY "workflow_history_select_quality" ON public.workflow_history FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_quality_manager());
DROP POLICY IF EXISTS "workflow_history_insert_self" ON public.workflow_history;
CREATE POLICY "workflow_history_insert_self" ON public.workflow_history FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND actor_id = auth.uid());
DROP POLICY IF EXISTS "workflow_history_update_denied" ON public.workflow_history;
CREATE POLICY "workflow_history_update_denied" ON public.workflow_history FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
DROP POLICY IF EXISTS "workflow_history_delete_denied" ON public.workflow_history;
CREATE POLICY "workflow_history_delete_denied" ON public.workflow_history FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "clauses_select_hospital" ON public.clauses;
CREATE POLICY "clauses_select_hospital" ON public.clauses FOR SELECT TO authenticated USING (hospital_id = public.current_hospital_id());
DROP POLICY IF EXISTS "clauses_insert_manager" ON public.clauses;
CREATE POLICY "clauses_insert_manager" ON public.clauses FOR INSERT TO authenticated WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_quality_manager());
DROP POLICY IF EXISTS "clauses_update_manager" ON public.clauses;
CREATE POLICY "clauses_update_manager" ON public.clauses FOR UPDATE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_quality_manager()) WITH CHECK (hospital_id = public.current_hospital_id() AND public.is_quality_manager());
DROP POLICY IF EXISTS "clauses_delete_admin" ON public.clauses;
CREATE POLICY "clauses_delete_admin" ON public.clauses FOR DELETE TO authenticated USING (hospital_id = public.current_hospital_id() AND public.is_hospital_admin());

GRANT EXECUTE ON FUNCTION public.record_workflow_status_change() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.record_workflow_status_change() FROM PUBLIC, anon;
