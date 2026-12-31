-- profiles policies were reading profiles themselves ("infinite recursion detected in policy").
create or replace function public.current_department_id() returns uuid language sql stable security definer set search_path = public as $$
  select department_id from profiles where id = auth.uid() and is_active $$;
revoke execute on function public.current_department_id() from public, anon;
grant execute on function public.current_department_id() to authenticated;
drop policy if exists profiles_select_member on public.profiles;
create policy profiles_select_member on public.profiles for select to authenticated using (
  id = auth.uid() or (hospital_id = public.current_hospital_id() and (public.is_quality_manager() or department_id = public.current_department_id())));
drop policy if exists profiles_update_self_fields on public.profiles;
create policy profiles_update_self_fields on public.profiles for update to authenticated using (id = auth.uid())
  with check (id = auth.uid() and hospital_id = public.current_hospital_id());
