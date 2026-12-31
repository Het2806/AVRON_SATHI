alter table public.compliance_tasks
  add column ticket_no bigint generated always as identity, add column source_department_id uuid references public.departments(id),
  add column due_at timestamptz, add column category text;
alter table public.compliance_tasks drop constraint compliance_tasks_status_check;
alter table public.compliance_tasks add constraint compliance_tasks_status_check check (status in
  ('not_started','submitted','approved','overdue','open','assigned','accepted','in_progress','pending','on_hold','resolved','closed','reopened','rejected','escalated'));

create table public.ticket_events (
  id bigint generated always as identity primary key, task_id uuid not null references public.compliance_tasks(id),
  actor_id uuid not null default auth.uid(), kind text not null, note text, file_path text, created_at timestamptz not null default now());

create function public.ticket_boss(p_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from compliance_tasks t join profiles p on p.id = auth.uid() and p.hospital_id = t.hospital_id and p.is_active
    where t.id = p_id and (p.role in ('md','super_admin','hospital_admin') or (p.role = 'department_head' and p.department_id = t.department_id))) $$;
create function public.can_see_ticket(p_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select ticket_boss(p_id) or exists (select 1 from compliance_tasks t where t.id = p_id and t.hospital_id = current_hospital_id()
    and (t.created_by = auth.uid() or exists (select 1 from task_assignments a where a.task_id = t.id and a.user_id = auth.uid()))) $$;

drop policy tasks_select_scope on public.compliance_tasks;
create policy tasks_select_scope on public.compliance_tasks for select to authenticated using (public.can_see_ticket(id));
-- All writes go through the functions below.
drop policy tasks_insert_scope on public.compliance_tasks;
drop policy tasks_update_scope on public.compliance_tasks;
drop policy assignments_insert_manager on public.task_assignments;
drop policy assignments_update_scope on public.task_assignments;
drop policy assignments_delete_manager on public.task_assignments;
drop policy assignments_select_scope on public.task_assignments;
create policy assignments_select_scope on public.task_assignments for select to authenticated using (public.can_see_ticket(task_id));
create policy departments_same_hospital on public.departments for select to authenticated using (hospital_id = public.current_hospital_id());
alter table public.ticket_events enable row level security;
grant select on public.ticket_events to authenticated;
create policy events_read on public.ticket_events for select to authenticated using (public.can_see_ticket(task_id));

create function public.create_ticket(p_title text, p_description text, p_source uuid, p_target uuid, p_priority text, p_due timestamptz, p_category text)
returns uuid language plpgsql security definer set search_path = public as $$
declare h uuid := current_hospital_id(); v uuid;
begin
  if h is null or current_user_role() = 'auditor' or not exists (select 1 from profiles where id = auth.uid() and is_active) then raise exception 'Not authorized'; end if;
  if nullif(trim(p_title),'') is null or not exists (select 1 from departments where id = p_target and hospital_id = h)
     or (p_source is not null and not exists (select 1 from departments where id = p_source and hospital_id = h)) then raise exception 'Title and a valid department are required'; end if;
  insert into compliance_tasks (hospital_id, title, description, source_department_id, department_id, priority, due_at, due_date, category, status, created_by)
  values (h, p_title, p_description, p_source, p_target, p_priority, p_due, p_due::date, p_category, 'open', auth.uid()) returning id into v;
  insert into ticket_events (task_id, kind) values (v, 'created');
  return v;
end $$;

create function public.assign_ticket(p_id uuid, p_users uuid[]) returns void language plpgsql security definer set search_path = public as $$
declare t compliance_tasks;
begin
  select * into t from compliance_tasks where id = p_id for update;
  if not ticket_boss(p_id) or coalesce(cardinality(p_users),0) = 0 then raise exception 'Not authorized'; end if;
  if exists (select 1 from unnest(p_users) u left join profiles p on p.id = u and p.hospital_id = t.hospital_id and p.is_active
    where p.id is null or (current_user_role() = 'department_head' and p.department_id is distinct from t.department_id)) then raise exception 'Invalid assignee'; end if;
  insert into ticket_events (task_id, kind, note) select p_id, 'assigned', string_agg(full_name, ', ') from profiles where id = any(p_users);
  delete from task_assignments where task_id = p_id;
  insert into task_assignments (hospital_id, task_id, user_id, assigned_by) select t.hospital_id, p_id, u, auth.uid() from (select distinct unnest(p_users) u) s;
  update compliance_tasks set status = 'assigned', updated_at = now() where id = p_id;
end $$;

create function public.ticket_action(p_id uuid, p_status text, p_note text, p_file text) returns void language plpgsql security definer set search_path = public as $$
declare t compliance_tasks;
begin
  select * into t from compliance_tasks where id = p_id for update;
  if not coalesce(can_see_ticket(p_id), false) then raise exception 'Not authorized'; end if;
  if p_status is not null then
    if not (ticket_boss(p_id)
      or (p_status in ('accepted','in_progress','pending','on_hold','resolved','escalated') and t.status not in ('closed','rejected')
          and exists (select 1 from task_assignments where task_id = p_id and user_id = auth.uid()))
      or (p_status = 'reopened' and t.status in ('resolved','closed') and t.created_by = auth.uid())) then raise exception 'Status change not allowed'; end if;
    if p_status = 'rejected' and nullif(trim(p_note),'') is null then raise exception 'Remarks are required'; end if;
    update compliance_tasks set status = p_status, updated_at = now() where id = p_id;
  end if;
  insert into ticket_events (task_id, kind, note, file_path) values (p_id, coalesce(t.status || ' → ' || p_status, 'comment'), p_note, p_file);
end $$;

-- Multiple operational roles. md / super_admin can never be granted here.
create table public.user_role_assignments (
  id bigint generated always as identity primary key, hospital_id uuid not null, user_id uuid not null references public.profiles(id) on delete cascade,
  role_key text not null check (role_key in ('nabh_coordinator','quality_executive','safety_officer','internal_auditor','fire_safety_officer','bmw_coordinator','infection_control')),
  assigned_by uuid not null, assigned_at timestamptz not null default now(), revoked_by uuid, revoked_at timestamptz);
create unique index on public.user_role_assignments (user_id, role_key) where revoked_at is null;
alter table public.user_role_assignments enable row level security;
grant select on public.user_role_assignments to authenticated;
create policy roles_read on public.user_role_assignments for select to authenticated using (hospital_id = public.current_hospital_id() and (user_id = auth.uid() or public.current_user_role() in ('md','super_admin')));

create function public.set_user_roles(p_user uuid, p_roles text[]) returns void language plpgsql security definer set search_path = public as $$
declare h uuid := current_hospital_id();
begin
  if current_user_role() not in ('md','super_admin') or p_user = auth.uid() or not exists (select 1 from profiles where id = p_user and hospital_id = h) then raise exception 'Not authorized'; end if;
  update user_role_assignments set revoked_at = now(), revoked_by = auth.uid() where user_id = p_user and revoked_at is null and not role_key = any(p_roles);
  insert into user_role_assignments (hospital_id, user_id, role_key, assigned_by) select h, p_user, r, auth.uid() from unnest(p_roles) r
    on conflict (user_id, role_key) where revoked_at is null do nothing;
end $$;

create function public.can_verify_certificates() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(is_quality_manager(), false) or exists (select 1 from user_role_assignments where user_id = auth.uid() and hospital_id = current_hospital_id()
    and revoked_at is null and role_key in ('nabh_coordinator','quality_executive')) $$;
do $$ begin
  execute replace(pg_get_functiondef('public.verify_certificate(uuid,boolean)'::regprocedure), 'is_quality_manager()', 'can_verify_certificates()');
  execute replace(pg_get_functiondef('public.send_certificate_alerts()'::regprocedure), '(''md'',''super_admin'')', '(''md'',''super_admin'',''nabh_coordinator'')');
end $$;

revoke execute on function public.create_ticket(text,text,uuid,uuid,text,timestamptz,text), public.assign_ticket(uuid,uuid[]), public.ticket_action(uuid,text,text,text), public.set_user_roles(uuid,text[]) from public, anon;
grant execute on function public.create_ticket(text,text,uuid,uuid,text,timestamptz,text), public.assign_ticket(uuid,uuid[]), public.ticket_action(uuid,text,text,text), public.set_user_roles(uuid,text[]) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit) values ('nabh-tickets','nabh-tickets',false,26214400);
create policy ticket_file_add on storage.objects for insert to authenticated with check (bucket_id = 'nabh-tickets' and public.can_see_ticket(((storage.foldername(name))[2])::uuid)
  and (storage.foldername(name))[1] = public.current_hospital_id()::text);
create policy ticket_file_read on storage.objects for select to authenticated using (bucket_id = 'nabh-tickets' and public.can_see_ticket(((storage.foldername(name))[2])::uuid));

-- Fix: the history trigger read columns that do not exist on every table, so status changes failed.
do $$ begin
  execute replace(pg_get_functiondef('public.record_workflow_status_change()'::regprocedure),
    'COALESCE(NEW.review_remarks, NEW.verification_notes)', 'COALESCE(to_jsonb(NEW)->>''review_remarks'', to_jsonb(NEW)->>''verification_notes'')');
end $$;
