/*
# Create NABHFlow AVRON Hospital schema

1. Purpose
- Create the normalized single-hospital records for profiles, departments, standards, clauses, compliance work, evidence, documents, audits, CAPA, notifications, and activity history.

2. New tables
- `departments`, `profiles`, `standards`, `chapters`, `clauses`, `compliance_tasks`, `task_assignments`, `checklists`, `checklist_items`, `submissions`, `evidence_files`, `documents`, `document_versions`, `audits`, `audit_findings`, `capa_records`, `notifications`, `activity_logs`.

3. Security preparation
- Enable row-level security on every table.
- Add authorization helper functions and a profile trigger that defaults new accounts to the `user` role.
- Create a private `nabh-evidence` bucket with a 25 MB file limit and a restricted MIME allowlist.

4. Important notes
- This stores a workflow foundation and does not certify NABH compliance.
- No user accounts or passwords are inserted.
*/

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.departments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, code text NOT NULL UNIQUE, description text, is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, full_name text NOT NULL DEFAULT 'Hospital User', email text NOT NULL, role text NOT NULL DEFAULT 'user' CHECK (role IN ('admin','staff','user')), department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL, job_title text, avatar_url text, is_active boolean NOT NULL DEFAULT true, last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.standards (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL, edition text NOT NULL, description text, is_applicable boolean NOT NULL DEFAULT true, status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.chapters (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), standard_id uuid NOT NULL REFERENCES public.standards(id) ON DELETE CASCADE, code text NOT NULL, name text NOT NULL, description text, sort_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (standard_id, code));
CREATE TABLE IF NOT EXISTS public.clauses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), chapter_id uuid NOT NULL REFERENCES public.chapters(id) ON DELETE CASCADE, code text NOT NULL, title text NOT NULL, requirement text NOT NULL, guidance text, risk_level text NOT NULL DEFAULT 'medium' CHECK (risk_level IN ('low','medium','high','critical')), is_applicable boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (chapter_id, code));
CREATE TABLE IF NOT EXISTS public.compliance_tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT, clause_id uuid REFERENCES public.clauses(id) ON DELETE SET NULL, title text NOT NULL, description text, priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','critical')), status text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started','in_progress','submitted','approved','rejected','overdue')), due_date date, created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT, reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL, reviewed_at timestamptz, review_remarks text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.task_assignments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), task_id uuid NOT NULL REFERENCES public.compliance_tasks(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, assigned_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT, assigned_at timestamptz NOT NULL DEFAULT now(), due_date date, status text NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned','in_progress','completed','returned')), completed_at timestamptz, UNIQUE (task_id, user_id));
CREATE TABLE IF NOT EXISTS public.checklists (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), task_id uuid NOT NULL REFERENCES public.compliance_tasks(id) ON DELETE CASCADE, title text NOT NULL, created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.checklist_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), checklist_id uuid NOT NULL REFERENCES public.checklists(id) ON DELETE CASCADE, label text NOT NULL, sort_order integer NOT NULL DEFAULT 0, is_required boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.submissions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), task_id uuid NOT NULL REFERENCES public.compliance_tasks(id) ON DELETE CASCADE, submitted_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT, status text NOT NULL DEFAULT 'pending' CHECK (status IN ('draft','pending','approved','rejected')), response text, reviewer_remarks text, reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL, reviewed_at timestamptz, submitted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.evidence_files (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), submission_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE, uploaded_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT, storage_path text NOT NULL UNIQUE, file_name text NOT NULL, content_type text NOT NULL, file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 26214400), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.documents (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL, title text NOT NULL, document_code text NOT NULL UNIQUE, document_type text NOT NULL DEFAULT 'sop' CHECK (document_type IN ('policy','sop','form','record','manual','other')), status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','approved','expired','archived')), owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT, current_version integer NOT NULL DEFAULT 1, review_due_date date, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.document_versions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE, version_number integer NOT NULL, storage_path text, change_summary text, uploaded_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT, approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL, approved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (document_id, version_number));
CREATE TABLE IF NOT EXISTS public.audits (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT, title text NOT NULL, audit_type text NOT NULL DEFAULT 'internal' CHECK (audit_type IN ('internal','mock','follow_up')), status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','completed','cancelled')), lead_auditor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, scheduled_date date, completed_date date, summary text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.audit_findings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), audit_id uuid NOT NULL REFERENCES public.audits(id) ON DELETE CASCADE, clause_id uuid REFERENCES public.clauses(id) ON DELETE SET NULL, title text NOT NULL, description text NOT NULL, severity text NOT NULL DEFAULT 'minor' CHECK (severity IN ('observation','minor','major','critical')), status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','in_progress','closed')), finding_date date NOT NULL DEFAULT current_date, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.capa_records (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT, finding_id uuid REFERENCES public.audit_findings(id) ON DELETE SET NULL, title text NOT NULL, description text NOT NULL, action_type text NOT NULL DEFAULT 'corrective' CHECK (action_type IN ('corrective','preventive')), owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','pending_verification','closed')), due_date date, verification_notes text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, title text NOT NULL, body text NOT NULL, type text NOT NULL DEFAULT 'info' CHECK (type IN ('info','success','warning','urgent')), read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.activity_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL, action text NOT NULL, entity_type text NOT NULL, entity_id uuid, metadata jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now());

CREATE INDEX IF NOT EXISTS profiles_department_idx ON public.profiles(department_id);
CREATE INDEX IF NOT EXISTS tasks_department_status_idx ON public.compliance_tasks(department_id,status);
CREATE INDEX IF NOT EXISTS tasks_due_date_idx ON public.compliance_tasks(due_date);
CREATE INDEX IF NOT EXISTS assignments_user_status_idx ON public.task_assignments(user_id,status);
CREATE INDEX IF NOT EXISTS submissions_task_status_idx ON public.submissions(task_id,status);
CREATE INDEX IF NOT EXISTS documents_department_status_idx ON public.documents(department_id,status);
CREATE INDEX IF NOT EXISTS audits_department_status_idx ON public.audits(department_id,status);
CREATE INDEX IF NOT EXISTS capa_department_status_idx ON public.capa_records(department_id,status);
CREATE INDEX IF NOT EXISTS notifications_recipient_idx ON public.notifications(recipient_id,read_at);
CREATE INDEX IF NOT EXISTS activity_logs_created_idx ON public.activity_logs(created_at DESC);

CREATE OR REPLACE FUNCTION public.current_user_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT COALESCE((SELECT role FROM public.profiles WHERE id = auth.uid()),'user'); $$;
CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.current_user_role() = 'admin'; $$;
CREATE OR REPLACE FUNCTION public.is_admin_or_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.current_user_role() IN ('admin','staff'); $$;
CREATE OR REPLACE FUNCTION public.can_access_department(p_department_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.is_admin() OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND department_id = p_department_id AND is_active = true); $$;
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$ BEGIN INSERT INTO public.profiles (id,email,full_name) VALUES (NEW.id,COALESCE(NEW.email,'user@avronhospital.in'),COALESCE(NEW.raw_user_meta_data ->> 'full_name','Hospital User')) ON CONFLICT (id) DO NOTHING; RETURN NEW; END; $$;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.standards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clauses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compliance_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checklists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.capa_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types) VALUES ('nabh-evidence','nabh-evidence',false,26214400,ARRAY['application/pdf','image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.wordprocessingml.document']) ON CONFLICT (id) DO UPDATE SET public=false,file_size_limit=26214400;