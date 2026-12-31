alter table public.hospital_certificates add column renewal_date date;
alter table public.compliance_tasks add column certificate_id uuid references public.hospital_certificates(id);
drop view public.certificate_status;
create view public.certificate_status with (security_invoker = true) as
  select c.*, c.expiry_date - (now() at time zone h.timezone)::date as days_left
  from public.hospital_certificates c join public.hospitals h on h.id = c.hospital_id;
grant select on public.certificate_status to authenticated;

create function public.create_renewal_task(p_cert uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare c hospital_certificates; v uuid;
begin
  select * into c from hospital_certificates where id = p_cert and hospital_id = current_hospital_id() and status = 'verified' for update;
  if c.id is null or not coalesce(c.uploaded_by = auth.uid() or can_verify_certificates()
     or (current_user_role() = 'department_head' and can_access_department(c.department_id)), false) then raise exception 'Not authorized'; end if;
  if c.department_id is null then raise exception 'Hospital-wide certificate: create the task from Tasks and choose a department'; end if;
  select id into v from compliance_tasks where certificate_id = c.id and status not in ('closed','rejected');
  if v is not null then return v; end if;
  v := create_ticket('Renew certificate: ' || c.name, 'Expiry date ' || c.expiry_date, null, c.department_id, 'high', c.expiry_date::timestamptz, 'Certificate renewal');
  update compliance_tasks set certificate_id = c.id where id = v;
  return v;
end $$;
revoke execute on function public.create_renewal_task(uuid) from public, anon;
grant execute on function public.create_renewal_task(uuid) to authenticated;

create function public.finish_renewal() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'verified' and old.status = 'pending' and new.supersedes_id is not null then
    new.renewal_date := (select (now() at time zone timezone)::date from hospitals where id = new.hospital_id);
    insert into ticket_events (task_id, kind, note) select id, 'closed', 'Renewed certificate verified' from compliance_tasks
      where certificate_id = new.supersedes_id and hospital_id = new.hospital_id and status not in ('closed','rejected');
    update compliance_tasks set status = 'closed', updated_at = now()
      where certificate_id = new.supersedes_id and hospital_id = new.hospital_id and status not in ('closed','rejected');
  end if;
  return new;
end $$;
create trigger certificate_renewed before update on public.hospital_certificates for each row execute function public.finish_renewal();
