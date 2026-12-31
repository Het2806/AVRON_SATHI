create table public.register_files (id uuid primary key default gen_random_uuid(), register_id uuid not null references public.registers(id),
  path text not null unique, name text not null, uploaded_by uuid not null default auth.uid(), created_at timestamptz not null default now());
alter table public.register_files enable row level security;
revoke all on public.register_files from anon, authenticated;
grant select, insert on public.register_files to authenticated;
create function public.can_add_register_file(p_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select can_see_register(r) and r.status <> 'closed' and current_user_role() <> 'auditor' from registers r where r.id = p_id), false) $$;
create policy reg_files_read on public.register_files for select to authenticated using (exists (select 1 from public.registers r where r.id = register_id and public.can_see_register(r)));
create policy reg_files_add on public.register_files for insert to authenticated with check (uploaded_by = auth.uid() and public.can_add_register_file(register_id)
  and path like public.current_hospital_id()::text || '/' || register_id::text || '/%');
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('nabh-register','nabh-register',false,15728640, array['image/jpeg','image/png','image/webp','application/pdf']);
create policy reg_store_add on storage.objects for insert to authenticated with check (bucket_id = 'nabh-register'
  and (storage.foldername(name))[1] = public.current_hospital_id()::text and public.can_add_register_file(((storage.foldername(name))[2])::uuid));
create policy reg_store_read on storage.objects for select to authenticated using (bucket_id = 'nabh-register' and exists (select 1 from public.register_files f where f.path = storage.objects.name));

create function public.notify(p_hospital uuid, p_users uuid[], p_title text, p_body text, p_type text) returns void language sql security definer set search_path = public as $$
  insert into notifications (hospital_id, recipient_id, title, body, type)
  select p_hospital, id, p_title, p_body, p_type from profiles where hospital_id = p_hospital and is_active and id = any(p_users) and id is distinct from auth.uid() $$;
create function public.admins(p_hospital uuid) returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from profiles where hospital_id = p_hospital and role in ('md','super_admin','hospital_admin') $$;
revoke execute on function public.notify(uuid,uuid[],text,text,text), public.admins(uuid) from public, anon, authenticated;

create function public.notify_events() returns trigger language plpgsql security definer set search_path = public as $$
declare r registers; t compliance_tasks;
begin
  if tg_table_name = 'registers' then
    if new.kind = 'incident' then perform notify(new.hospital_id, admins(new.hospital_id) || new.owner_id, 'New incident reported', new.title, 'urgent');
    elsif new.owner_id is not null and new.kind <> 'grievance' then perform notify(new.hospital_id, array[new.owner_id], 'Assigned to you', new.title, 'warning'); end if;
  elsif tg_table_name = 'register_events' then
    select * into r from registers where id = new.register_id;
    perform notify(r.hospital_id, array[r.owner_id, r.created_by] || case when r.stage = 'verification' then admins(r.hospital_id) else '{}' end, initcap(r.kind) || ' updated: ' || r.stage, r.title, 'warning');
  elsif tg_table_name = 'task_assignments' then
    select * into t from compliance_tasks where id = new.task_id;
    perform notify(t.hospital_id, array[new.user_id], 'Task assigned', t.title, 'warning');
  else
    select * into t from compliance_tasks where id = new.task_id;
    if new.kind not in ('created','assigned') then
      perform notify(t.hospital_id, array(select user_id from task_assignments where task_id = t.id) || t.created_by, 'Task update', t.title, 'warning'); end if;
  end if;
  return new;
end $$;
create trigger notify_register after insert on public.registers for each row execute function public.notify_events();
create trigger notify_register_event after insert on public.register_events for each row execute function public.notify_events();
create trigger notify_assignment after insert on public.task_assignments for each row execute function public.notify_events();
create trigger notify_ticket after insert on public.ticket_events for each row execute function public.notify_events();

create table public.escalation_log (item_id uuid primary key, sent_at timestamptz not null default now());
alter table public.escalation_log enable row level security;
revoke all on public.escalation_log from anon, authenticated;
create function public.escalate_overdue() returns void language plpgsql security definer set search_path = public as $$
declare x record;
begin
  for x in
    select t.id, t.hospital_id, t.title, array(select user_id from task_assignments a where a.task_id = t.id) as users from compliance_tasks t
      where coalesce(t.due_at, (t.due_date + 1)::timestamptz) < now() and t.status not in ('resolved','closed','rejected','approved')
    union all
    select r.id, r.hospital_id, case when r.kind = 'grievance' then 'A grievance' else r.title end, array[r.owner_id] from registers r
      join hospitals h on h.id = r.hospital_id where r.due_date < (now() at time zone h.timezone)::date and r.status not in ('resolved','closed')
  loop
    insert into escalation_log (item_id) values (x.id) on conflict do nothing;
    if found then perform notify(x.hospital_id, x.users || admins(x.hospital_id), 'Overdue', x.title, 'urgent'); end if;
  end loop;
end $$;
revoke execute on function public.escalate_overdue() from public, anon, authenticated;
select cron.schedule('nabh-escalations', '30 * * * *', 'select public.escalate_overdue()');
