alter table public.registers
  add column category text, add column likelihood int check (likelihood between 1 and 5), add column impact int check (impact between 1 and 5),
  add column residual_likelihood int check (residual_likelihood between 1 and 5), add column residual_impact int check (residual_impact between 1 and 5),
  add column mitigation text, add column root_cause text, add column corrective_action text, add column preventive_action text,
  add column stage text not null default 'reported' check (stage in ('reported','investigating','action','verification','closed')),
  add column submitted_by uuid;
create table public.register_events (id bigint generated always as identity primary key, register_id uuid not null references public.registers(id),
  actor_id uuid not null default auth.uid(), step text not null, note text, snapshot jsonb, created_at timestamptz not null default now());
alter table public.register_events enable row level security;
revoke all on public.register_events from anon, authenticated;
grant select on public.register_events to authenticated;
create policy reg_events_read on public.register_events for select to authenticated
  using (exists (select 1 from public.registers r where r.id = register_id and public.can_see_register(r)));

create function public.guard_register() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.stage := 'reported'; new.submitted_by := null;
    if new.kind = 'risk' and (new.likelihood is null or new.impact is null) then raise exception 'Likelihood and impact are required'; end if;
  elsif new.kind in ('risk','incident') and coalesce(current_setting('app.workflow', true), '') <> '1' then raise exception 'Use the workflow';
  end if;
  return new;
end $$;
create trigger guard_register before insert or update on public.registers for each row execute function public.guard_register();

create function public.advance_register(p_id uuid, p_step text, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare r registers; n registers; boss boolean; note text := nullif(trim(p->>'note'),'');
begin
  select * into r from registers where id = p_id for update;
  if r.id is null or r.kind not in ('risk','incident') or not coalesce(can_see_register(r), false) or r.stage = 'closed' or current_user_role() = 'auditor' then raise exception 'Not authorized'; end if;
  boss := coalesce(current_user_role() in ('md','super_admin','hospital_admin') or can_verify_certificates(), false);
  if not (boss or coalesce(r.owner_id = auth.uid(), false)) then raise exception 'Not authorized'; end if;
  n := r;
  if r.kind = 'risk' and p_step in ('assess','close') then
    n.mitigation := coalesce(nullif(trim(p->>'mitigation'),''), r.mitigation);
    n.residual_likelihood := coalesce((nullif(p->>'residual_likelihood',''))::int, r.residual_likelihood);
    n.residual_impact := coalesce((nullif(p->>'residual_impact',''))::int, r.residual_impact);
    n.due_date := coalesce((nullif(p->>'due_date',''))::date, r.due_date);
    n.status := 'in_progress';
    if p_step = 'close' then
      if not boss or n.mitigation is null or n.residual_likelihood is null or n.residual_impact is null or note is null then raise exception 'Mitigation, residual score and remarks are required'; end if;
      n.stage := 'closed'; n.status := 'closed';
    end if;
  elsif r.kind = 'incident' and p_step = 'investigate' and r.stage = 'reported' then n.stage := 'investigating'; n.status := 'in_progress';
  elsif r.kind = 'incident' and p_step = 'root_cause' and r.stage = 'investigating' and nullif(trim(p->>'root_cause'),'') is not null then
    n.root_cause := p->>'root_cause'; n.stage := 'action';
  elsif r.kind = 'incident' and p_step = 'actions' and r.stage = 'action' and nullif(trim(p->>'corrective_action'),'') is not null and nullif(trim(p->>'preventive_action'),'') is not null then
    n.corrective_action := p->>'corrective_action'; n.preventive_action := p->>'preventive_action'; n.stage := 'verification'; n.submitted_by := auth.uid();
  elsif r.kind = 'incident' and p_step in ('close','return') and r.stage = 'verification' and boss and note is not null then
    if r.submitted_by = auth.uid() and current_user_role() <> 'md' then raise exception 'Another reviewer must verify'; end if;
    if p_step = 'close' then n.stage := 'closed'; n.status := 'closed'; else n.stage := 'action'; end if;
  else raise exception 'Step not allowed or required details missing';
  end if;
  if note is not null then n.remarks := note; end if;
  perform set_config('app.workflow', '1', true);
  update registers set stage = n.stage, status = n.status, mitigation = n.mitigation, residual_likelihood = n.residual_likelihood, residual_impact = n.residual_impact,
    due_date = n.due_date, root_cause = n.root_cause, corrective_action = n.corrective_action, preventive_action = n.preventive_action, submitted_by = n.submitted_by, remarks = n.remarks where id = p_id;
  perform set_config('app.workflow', '', true);
  insert into register_events (register_id, step, note, snapshot) values (p_id, p_step, note, p - 'note');
end $$;
revoke execute on function public.advance_register(uuid,text,jsonb) from public, anon;
grant execute on function public.advance_register(uuid,text,jsonb) to authenticated;
