-- Only the first hospital can self-register. Multi-hospital karva mate aa trigger drop karo.
create function public.single_hospital() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from hospitals) then raise exception 'Not authorized: hospital registration is closed'; end if;
  return new;
end $$;
create trigger single_hospital before insert on public.hospitals for each row execute function public.single_hospital();

create table public.record_entries (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null default public.current_hospital_id() references public.hospitals(id),
  kind text not null check (kind in ('evidence','document_version','audit_finding','capa_note','training')),
  parent_id uuid, department_id uuid references public.departments(id),
  title text not null check (length(trim(title)) > 0), note text, due_date date,
  owner_id uuid references public.profiles(id), file_path text,
  status text not null default 'open' check (status in ('open','approved','rejected','closed')),
  created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
  reviewed_by uuid, reviewed_at timestamptz);
create index on public.record_entries (hospital_id, kind, parent_id);

create function public.check_entry() returns trigger language plpgsql security definer set search_path = public as $$
declare h uuid := current_hospital_id(); ok boolean := true;
begin
  new.hospital_id := h; new.created_by := auth.uid(); new.status := 'open'; new.reviewed_by := null; new.reviewed_at := null;
  if new.kind = 'evidence' then select responsible_department_id, true into new.department_id, ok from clauses where id = new.parent_id and hospital_id = h;
  elsif new.kind = 'document_version' then select department_id, true into new.department_id, ok from documents where id = new.parent_id and hospital_id = h;
  elsif new.kind = 'audit_finding' then select department_id, true into new.department_id, ok from audits where id = new.parent_id and hospital_id = h;
  elsif new.kind = 'capa_note' then select department_id, true into new.department_id, ok from capa_records where id = new.parent_id and hospital_id = h;
  else new.parent_id := null; select department_id, true into new.department_id, ok from profiles where id = new.owner_id and hospital_id = h;
  end if;
  if h is null or ok is not true or current_user_role() = 'auditor' then raise exception 'Not authorized'; end if;
  if new.owner_id is not null and not exists (select 1 from profiles where id = new.owner_id and hospital_id = h) then raise exception 'Not authorized'; end if;
  if new.department_id is not null and not (can_access_department(new.department_id) or can_verify_certificates()) then raise exception 'Not authorized'; end if;
  if new.kind in ('document_version','audit_finding','training')
     and not (can_verify_certificates() or current_user_role() in ('md','super_admin','hospital_admin','department_head')) then raise exception 'Not authorized'; end if;
  if new.file_path is not null and new.file_path not like h::text || '/' || auth.uid()::text || '/%' then raise exception 'Not authorized'; end if;
  insert into activity_logs (hospital_id, actor_id, action, entity_type, entity_id, metadata) values (h, auth.uid(), new.kind || '_added', new.kind, new.id, '{}');
  return new;
end $$;
create trigger check_entry before insert on public.record_entries for each row execute function public.check_entry();

alter table public.record_entries enable row level security;
revoke all on public.record_entries from anon, authenticated;
grant select, insert on public.record_entries to authenticated;
create policy entry_read on public.record_entries for select to authenticated using (hospital_id = public.current_hospital_id()
  and (department_id is null or created_by = auth.uid() or owner_id = auth.uid() or public.can_access_department(department_id) or public.can_verify_certificates()));
create policy entry_add on public.record_entries for insert to authenticated with check (hospital_id = public.current_hospital_id());

create function public.review_entry(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare r record_entries;
begin
  select * into r from record_entries where id = p_id and hospital_id = current_hospital_id() for update;
  if r.id is null or r.status <> 'open' or p_status not in ('approved','rejected','closed') or not coalesce(can_verify_certificates(), false) then raise exception 'Not authorized'; end if;
  if r.created_by = auth.uid() and current_user_role() <> 'md' then raise exception 'Not authorized: another reviewer required'; end if;
  update record_entries set status = p_status, reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
  insert into activity_logs (hospital_id, actor_id, action, entity_type, entity_id, metadata) values (r.hospital_id, auth.uid(), r.kind || '_' || p_status, r.kind, r.id, '{}');
end $$;
revoke execute on function public.review_entry(uuid, text) from public, anon;
grant execute on function public.review_entry(uuid, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit) values ('nabh-records','nabh-records',false,26214400);
create policy record_file_add on storage.objects for insert to authenticated with check (bucket_id = 'nabh-records'
  and (storage.foldername(name))[1] = public.current_hospital_id()::text and (storage.foldername(name))[2] = auth.uid()::text);
create policy record_file_read on storage.objects for select to authenticated using (bucket_id = 'nabh-records'
  and exists (select 1 from public.record_entries r where r.file_path = storage.objects.name));
update storage.buckets set allowed_mime_types = allowed_mime_types || array['application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] where id = 'nabh-certificates';
