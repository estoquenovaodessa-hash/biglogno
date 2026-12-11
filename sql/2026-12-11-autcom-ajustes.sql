-- Recibo permanente por operação e produto; o evento e os dois índices são atômicos.
create table public.autcom_ajuste_recebidos (
  id text primary key,
  evento jsonb not null,
  recebido_em timestamptz not null default now()
);
alter table public.autcom_ajuste_recebidos enable row level security;
revoke all on public.autcom_ajuste_recebidos from public, anon, authenticated;
grant select, insert on public.autcom_ajuste_recebidos to service_role;

create function public.autcom_contexto(p_codigo text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'zona', (select item from public.app_state s cross join lateral
      jsonb_array_elements(case when jsonb_typeof(s.value)='array' then s.value else '[]'::jsonb end) item
      where s.key='zona-segura' and item->>'codigo'=p_codigo limit 1),
    'endereco', (select value->'registros'->p_codigo from public.app_state where key='endereco-base')
  )
$$;

create function public.autcom_gravar(p_evento jsonb,p_codigo text,p_anterior jsonb,p_zona jsonb,p_conf jsonb)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  zona jsonb;
  conf jsonb;
  pos integer;
  anterior jsonb;
  salvo jsonb;
  ident text := p_evento->>'id_registro';
begin
  insert into public.autcom_ajuste_recebidos(id,evento) values(ident,p_evento)
    on conflict (id) do nothing;
  if not found then
    select evento into salvo from public.autcom_ajuste_recebidos where id=ident;
    if salvo <> p_evento then raise exception 'Identificador conflitante'; end if;
    return 'recebido';
  end if;
  insert into public.app_state(key,value) values('zona-segura','[]') on conflict do nothing;
  select value into zona from public.app_state where key='zona-segura' for update;
  if zona = '{"__monitorAbcCleared":true}' then zona := '[]'; end if;
  select (n-1)::integer,v into pos,anterior from jsonb_array_elements(zona) with ordinality t(v,n)
    where v->>'codigo'=p_codigo limit 1;
  if anterior is distinct from p_anterior then raise exception 'Estado mudou' using errcode='40001'; end if;
  if p_zona is null then return 'recebido'; end if;
  if pos is null then zona := zona || jsonb_build_array(p_zona);
  else zona := jsonb_set(zona,array[pos::text],p_zona); end if;
  update public.app_state set value=zona,updated_at=clock_timestamp() where key='zona-segura';
  insert into public.app_state(key,value) values('conferencia','{}') on conflict do nothing;
  select value into conf from public.app_state where key='conferencia' for update;
  if conf = '{"__monitorAbcCleared":true}' then conf := '{}'; end if;
  if jsonb_typeof(conf) <> 'object' then raise exception 'Conferência inválida'; end if;
  update public.app_state set value=jsonb_set(conf,array[p_codigo],p_conf),updated_at=clock_timestamp() where key='conferencia';
  return 'recebido';
end $$;
revoke all on function public.autcom_contexto(text), public.autcom_gravar(jsonb,text,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.autcom_contexto(text), public.autcom_gravar(jsonb,text,jsonb,jsonb,jsonb) to service_role;
