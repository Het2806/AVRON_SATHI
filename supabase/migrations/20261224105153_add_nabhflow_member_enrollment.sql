/*
# Add member enrollment and tighten legacy helpers

1. Purpose
- Give Hospital Administrators a secure way to attach an existing sign-up to their hospital with a role and department.
- Lock down legacy helper functions that are no longer used by any policy.

2. New function
- `enroll_member(p_email, p_role, p_department_id)`: the caller must be a Hospital Administrator.
  It finds an account that signed up but is not yet part of any hospital, then assigns it to the
  caller's hospital with the chosen role (NABH Coordinator, Quality Manager, Department Head,
  Department Staff, or Auditor) and an optional department of that same hospital.
  The account cannot already belong to another hospital, so cross-hospital joining is impossible.

3. Security changes
- `enroll_member` derives the caller from the signed-in session; the target hospital always comes
  from the caller, never from a parameter.
- Legacy helpers `is_admin` and `is_admin_or_staff` are revoked from every role because no policy
  uses them anymore.

4. Important notes
- No existing rows are changed. Accounts that already belong to a hospital are never touched.
*/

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
BEGIN
  IF NOT public.is_hospital_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  v_hospital := public.current_hospital_id();
  IF v_hospital IS NULL THEN RAISE EXCEPTION 'No hospital configured for this account'; END IF;
  IF p_role NOT IN ('nabh_coordinator','quality_manager','department_head','department_staff','auditor') THEN RAISE EXCEPTION 'Invalid role'; END IF;

  IF p_department_id IS NOT NULL THEN
    SELECT id INTO v_dept FROM public.departments WHERE id = p_department_id AND hospital_id = v_hospital;
    IF v_dept IS NULL THEN RAISE EXCEPTION 'Invalid department'; END IF;
  END IF;

  UPDATE public.profiles
  SET hospital_id = v_hospital, role = p_role, department_id = v_dept, updated_at = now()
  WHERE lower(email) = lower(trim(p_email)) AND hospital_id IS NULL
  RETURNING id INTO v_user;

  IF v_user IS NULL THEN RAISE EXCEPTION 'No eligible account found for that email'; END IF;
  RETURN v_user;
END;
$$;

GRANT EXECUTE ON FUNCTION public.enroll_member(text, text, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.enroll_member(text, text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_admin_or_staff() FROM PUBLIC, anon, authenticated;