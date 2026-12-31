alter table public.hospitals add column if not exists timezone text not null default 'Asia/Kolkata';

create table public.hospital_certificates (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null default public.current_hospital_id() references public.hospitals(id),
  department_id uuid references public.departments(id),
  name text not null, category text not null, nabh_standard text, certificate_number text, issuing_authority text,
  issue_date date not null, expiry_date date not null check (expiry_date >= issue_date),
  storage_path text not null unique, remarks text,
  uploaded_by uuid not null default auth.uid() references auth.users(id),
  status text not null default 'pending' check (status in ('pending','verified','rejected','superseded')),
  verified_by uuid references auth.users(id), verified_at timestamptz,
  supersedes_id uuid references public.hospital_certificates(id),
  created_at timestamptz not null default now());
create index on public.hospital_certificates (hospital_id, expiry_date);

alter table public.hospital_certificates enable row level security;
grant select, insert on public.hospital_certificates to authenticated;
create policy cert_read on public.hospital_certificates for select to authenticated using (
  hospital_id = public.current_hospital_id() and (department_id is null or uploaded_by = auth.uid() or public.can_access_department(department_id)));
create policy cert_add on public.hospital_certificates for insert to authenticated with check (
  hospital_id = public.current_hospital_id() and uploaded_by = auth.uid() and status = 'pending' and verified_by is null
  and (department_id is null or public.can_access_department(department_id)));
-- No update/delete policy: changes only through verify_certificate().

create view public.certificate_status with (security_invoker = true) as
  select c.*, c.expiry_date - (now() at time zone h.timezone)::date as days_left
  from public.hospital_certificates c join public.hospitals h on h.id = c.hospital_id;
grant select on public.certificate_status to authenticated;

create function public.verify_certificate(p_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c public.hospital_certificates;
begin
  select * into c from hospital_certificates where id = p_id and hospital_id = current_hospital_id() and status = 'pending' for update;
  if c.id is null or not coalesce(is_quality_manager(), false) then raise exception 'Not authorized'; end if;
  if c.uploaded_by = auth.uid() and current_user_role() <> 'md' then raise exception 'Another reviewer must verify your upload'; end if;
  update hospital_certificates set status = case when p_approve then 'verified' else 'rejected' end, verified_by = auth.uid(), verified_at = now() where id = p_id;
  if p_approve then update hospital_certificates set status = 'superseded' where id = c.supersedes_id and hospital_id = c.hospital_id; end if;
  insert into activity_logs (hospital_id, actor_id, action, entity_type, entity_id, metadata)
  values (c.hospital_id, auth.uid(), case when p_approve then 'certificate_verified' else 'certificate_rejected' end, 'certificate', p_id, jsonb_build_object('previous', c.status, 'supersedes', c.supersedes_id));
end $$;
revoke execute on function public.verify_certificate(uuid, boolean) from public, anon;
grant execute on function public.verify_certificate(uuid, boolean) to authenticated;

create table public.certificate_notifications (
  certificate_id uuid references public.hospital_certificates(id) on delete cascade,
  milestone text, sent_at timestamptz not null default now(), primary key (certificate_id, milestone));
alter table public.certificate_notifications enable row level security;

create function public.send_certificate_alerts() returns void
language plpgsql security definer set search_path = public as $$
declare c record; m text;
begin
  for c in select x.*, (now() at time zone h.timezone)::date as today from hospital_certificates x join hospitals h on h.id = x.hospital_id
    where (x.status = 'verified' or (x.status = 'pending' and x.supersedes_id is null))
      and x.expiry_date - (now() at time zone h.timezone)::date <= 30
  loop
    m := case when c.expiry_date < c.today then 'expired-' || c.today when c.expiry_date = c.today then '0'
      when c.expiry_date - c.today <= 2 then '2' when c.expiry_date - c.today <= 7 then '7' else '30' end;
    insert into certificate_notifications values (c.id, m) on conflict do nothing;
    if found then
      insert into notifications (hospital_id, recipient_id, title, body, type)
      select c.hospital_id, p.id, 'Certificate expiry: ' || c.name, 'Expiry date ' || to_char(c.expiry_date, 'DD Mon YYYY'),
        case when c.expiry_date - c.today <= 7 then 'urgent' else 'warning' end
      from profiles p where p.hospital_id = c.hospital_id and p.is_active
        and (p.role in ('md','super_admin') or p.id = c.uploaded_by or (p.role = 'department_head' and p.department_id = c.department_id));
    end if;
  end loop;
end $$;
revoke execute on function public.send_certificate_alerts() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('certificate-alerts', '15 * * * *', 'select public.send_certificate_alerts()');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('nabh-certificates','nabh-certificates',false,26214400,
  array['application/pdf','image/jpeg','image/png','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
create policy cert_file_add on storage.objects for insert to authenticated with check (bucket_id = 'nabh-certificates'
  and (storage.foldername(name))[1] = public.current_hospital_id()::text and (storage.foldername(name))[2] = auth.uid()::text);
create policy cert_file_read on storage.objects for select to authenticated using (bucket_id = 'nabh-certificates'
  and exists (select 1 from public.hospital_certificates c where c.storage_path = storage.objects.name));
