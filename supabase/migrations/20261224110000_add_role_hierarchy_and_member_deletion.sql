/*
# Add M.D. / Super Admin role hierarchy and controlled member deletion

1. Purpose
- Add `md` (Managing Director) and `super_admin` roles above Hospital Administrator.
- Give Hospital Administrator, M.D. and Super Admin hospital-wide visibility and the ability
  to create/assign/monitor tasks across every department. Department Head keeps department-only
  visibility (already enforced by can_access_department, unchanged here).
- Add a hierarchy-aware `delete_member` function that enforces:
    - M.D. may delete any account in the hospital, including their own account.
    - Super Admin may delete any account except one whose role is `md`.
    - No other role may delete accounts.
- Add a hierarchy-aware update to `enroll_member` so only an M.D. may appoint another M.D. or a
  Super Admin; Hospital Administrator / Super Admin may appoint any of the other roles.

2. Important notes
- `delete_member` removes the person's hospital profile (ending all of their hospital data access
  immediately via RLS) and writes an immutable activity_logs entry recording who was removed, by
  whom, and when, before the row is deleted.
- This does NOT delete the underlying Supabase Auth account. Deleting an Auth user requires the
  service-role Admin API, which must never be called from frontend code (it would expose a key
  that bypasses every RLS policy in this database). If you also want the login itself disabled,
  do that from the Supabase dashboard, or from a server-side job that holds the service-role key.
- No existing rows are changed and no destructive operation runs outside these two functions.
*/

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('hospital_admin','nabh_coordinator','quality_manager','department_head','department_staff','auditor','md','super_admin','admin','staff','user'));

CREATE OR REPLACE FUNCTION public.is_md()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.current_user_role() = 'md'; $$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.current_user_role() = 'super_admin'; $$;

-- Hospital-wide roles now include md and super_admin alongside the existing ones.
CREATE OR REPLACE FUNCTION public.is_hospital_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.current_user_role() IN ('hospital_admin','admin','md','super_admin'); $$;

CREATE OR REPLACE FUNCTION public.is_quality_manager()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.current_user_role() IN ('hospital_admin','admin','nabh_coordinator','quality_manager','md','super_admin'); $$;

CREATE OR REPLACE FUNCTION public.is_hospital_manager()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.current_user_role() IN ('hospital_admin','admin','nabh_coordinator','quality_manager','department_head','staff','md','super_admin'); $$;

GRANT EXECUTE ON FUNCTION public.is_md() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.is_md() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;

-- Hierarchy-aware enrollment: only an M.D. may appoint another M.D. or a Super Admin.
CREATE OR REPLACE FUNCTION public.enroll_member(p_email text, p_role text, p_department_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hospital uuid;
  v_user uuid;
  v_dept uuid;
  v_caller_role text := public.current_user_role();
BEGIN
  IF NOT public.is_hospital_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  v_hospital := public.current_hospital_id();
  IF v_hospital IS NULL THEN RAISE EXCEPTION 'No hospital configured for this account'; END IF;

  IF p_role NOT IN ('hospital_admin','nabh_coordinator','quality_manager','department_head','department_staff','auditor','md','super_admin') THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;

  IF p_role IN ('md','super_admin') AND v_caller_role <> 'md' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_department_id IS NOT NULL THEN
    SELECT id INTO v_dept FROM public.departments WHERE id = p_department_id AND hospital_id = v_hospital;
    IF v_dept IS NULL THEN RAISE EXCEPTION 'Invalid department'; END IF;
  END IF;

  UPDATE public.profiles
  SET hospital_id = v_hospital, role = p_role, department_id = v_dept, updated_at = now()
  WHERE lower(email) = lower(trim(p_email)) AND hospital_id IS NULL
  RETURNING id INTO v_user;

  IF v_user IS NULL THEN RAISE EXCEPTION 'No eligible account found for that email'; END IF;

  INSERT INTO public.activity_logs (hospital_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_hospital, auth.uid(), 'member_enrolled', 'profile', v_user, jsonb_build_object('role', p_role));

  RETURN v_user;
END;
$$;

-- Audited, hierarchy-aware account removal.
CREATE OR REPLACE FUNCTION public.delete_member(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_role text;
  v_actor_hospital uuid;
  v_target record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT role, hospital_id INTO v_actor_role, v_actor_hospital FROM public.profiles WHERE id = auth.uid();
  IF v_actor_hospital IS NULL THEN RAISE EXCEPTION 'No hospital configured for this account'; END IF;

  SELECT id, role, hospital_id, email, full_name INTO v_target FROM public.profiles WHERE id = p_user_id;
  IF v_target.id IS NULL THEN RAISE EXCEPTION 'Account not found'; END IF;
  IF v_target.hospital_id IS DISTINCT FROM v_actor_hospital THEN RAISE EXCEPTION 'Not authorized'; END IF;

  IF v_actor_role = 'md' THEN
    NULL; -- M.D. may remove anyone in the hospital, including themselves.
  ELSIF v_actor_role = 'super_admin' THEN
    IF v_target.role = 'md' THEN RAISE EXCEPTION 'Not authorized'; END IF;
  ELSE
    RAISE EXCEPTION 'Not authorized';
  END IF;

  INSERT INTO public.activity_logs (hospital_id, actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_actor_hospital, auth.uid(), 'member_deleted', 'profile', p_user_id,
    jsonb_build_object(
      'removed_email', v_target.email,
      'removed_name', v_target.full_name,
      'removed_role', v_target.role,
      'self_removed', p_user_id = auth.uid()
    )
  );

  DELETE FROM public.profiles WHERE id = p_user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_member(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.delete_member(uuid) FROM PUBLIC, anon;
