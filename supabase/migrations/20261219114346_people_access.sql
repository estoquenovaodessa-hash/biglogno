-- Provision the single owner and one-time activation digest out of band.
-- No app state key or employee record can modify these credentials.
create table public.people_access (
  singleton boolean primary key default true check (singleton),
  owner_id uuid not null,
  activation_digest text check (activation_digest ~ '^[0-9a-f]{64}$'),
  password_hash text,
  activated_at timestamptz,
  failures integer not null default 0,
  window_start timestamptz not null default now(),
  constraint people_access_state check (
    (activation_digest is not null and password_hash is null and activated_at is null)
    or (activation_digest is null and password_hash is not null and activated_at is not null)
  )
);
alter table public.people_access enable row level security;
revoke all on public.people_access from public, anon, authenticated, service_role;
grant select, update on public.people_access to service_role;

create function public.verify_people_access(
  actor uuid, candidate text, setup_digest text default null
) returns text language plpgsql security invoker set search_path = ''
as $fn$
declare
  gate public.people_access%rowtype;
  failures_so_far integer;
  ok boolean := false;
begin
  if actor is null or candidate is null or length(btrim(candidate)) < 12 or octet_length(candidate)>72 then
    return 'invalid';
  end if;
  if not exists (
    select 1 from public.app_state a
    cross join lateral jsonb_array_elements(case when a.key='employees' then a.value else '[]'::jsonb end) e
    where a.key='employees' and e->>'id'=actor::text and e->>'role'='GESTOR'
      and e->>'active'='true'
  ) then return 'denied'; end if;

  select * into gate from public.people_access where singleton for update;
  if not found then return 'unavailable'; end if;
  if gate.activated_at is null and (gate.owner_id<>actor or setup_digest is null) then
    return 'denied';
  end if;
  if gate.activated_at is not null and setup_digest is not null then return 'already_set'; end if;

  failures_so_far := case when gate.window_start <= now()-interval '15 minutes' then 0 else gate.failures end;
  if failures_so_far>=5 then return 'limited'; end if;

  if gate.activated_at is null then
    ok := gate.activation_digest=setup_digest;
    if ok then
      update public.people_access set password_hash=extensions.crypt(candidate,extensions.gen_salt('bf',11)),
        activation_digest=null, activated_at=now(), failures=0, window_start=now() where singleton;
      return 'ok';
    end if;
  else
    ok := extensions.crypt(candidate,gate.password_hash)=gate.password_hash;
  end if;
  update public.people_access set
    failures=case when ok then 0 else failures_so_far+1 end,
    window_start=case when ok or failures_so_far=0 then now() else gate.window_start end
    where singleton;
  return case when ok then 'ok' when failures_so_far>=4 then 'limited' else 'invalid' end;
end;
$fn$;
revoke all on function public.verify_people_access(uuid,text,text) from public,anon,authenticated;
grant execute on function public.verify_people_access(uuid,text,text) to service_role;
