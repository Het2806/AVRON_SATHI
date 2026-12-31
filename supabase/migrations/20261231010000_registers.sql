create table public.registers (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null default public.current_hospital_id() references public.hospitals(id),
  kind text not null check (kind in ('risk','incident','complaint','grievance','meeting','vendor','infection','biomedical_waste','fire_safety','facility','equipment','emergency','legal','quality_indicator','survey')),
  title text not null check (length(trim(title)) > 0), details text, department_id uuid references public.departments(id),
  owner_id uuid references public.profiles(id), due_date date,
  priority text not null default 'medium' check (priority in ('low','medium','high','critical')),
  status text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  remarks text, created_by uuid not null default auth.uid(), created_at timestamptz not null default now());
create function public.can_see_register(r public.registers) returns boolean language sql stable security definer set search_path = public as $$
  select r.hospital_id = current_hospital_id() and (r.created_by = auth.uid() or r.owner_id = auth.uid()
    or current_user_role() in ('md','super_admin')
    or (r.kind <> 'grievance' and (current_user_role() = 'hospital_admin' or can_verify_certificates()))
    or (r.kind not in ('grievance','incident','complaint') and (r.department_id is null or can_access_department(r.department_id)))) $$;
alter table public.registers enable row level security;
revoke all on public.registers from anon, authenticated;
grant select, insert on public.registers to authenticated;
create policy reg_read on public.registers for select to authenticated using (public.can_see_register(registers));
create policy reg_add on public.registers for insert to authenticated with check (hospital_id = public.current_hospital_id()
  and created_by = auth.uid() and status = 'open' and current_user_role() <> 'auditor'
  and (department_id is null or exists (select 1 from public.departments d where d.id = department_id and d.hospital_id = public.current_hospital_id()))
  and (owner_id is null or exists (select 1 from public.profiles p where p.id = owner_id and p.hospital_id = public.current_hospital_id())));
create function public.update_register(p_id uuid, p_status text, p_remarks text) returns void language plpgsql security definer set search_path = public as $$
declare r registers;
begin
  select * into r from registers where id = p_id for update;
  if r.id is null or not coalesce(can_see_register(r), false) or current_user_role() = 'auditor' or r.status = 'closed'
    or nullif(trim(p_remarks),'') is null then raise exception 'Not authorized'; end if;
  if p_status = 'closed' and not (current_user_role() in ('md','super_admin') or (r.kind <> 'grievance' and can_verify_certificates())) then raise exception 'Not authorized'; end if;
  update registers set status = p_status, remarks = p_remarks where id = p_id;
  insert into activity_logs (hospital_id, actor_id, action, entity_type, entity_id, metadata)
  values (r.hospital_id, auth.uid(), 'register_' || p_status, r.kind, r.id, jsonb_build_object('previous', r.status, 'remarks', case when r.kind in ('grievance','incident','complaint') then null else p_remarks end));
end $$;
revoke execute on function public.update_register(uuid,text,text) from public, anon;
grant execute on function public.update_register(uuid,text,text) to authenticated;
