create table public.autcom_app_credenciais (
  employee_id uuid primary key,
  segredo_hash text not null
);
create table public.autcom_app_pedidos (
  id uuid primary key,
  employee_id uuid not null,
  funcionario text not null,
  rotina text not null check (rotina in ('consulta_saldo','a')),
  comando text not null,
  codigo text not null,
  status text not null default 'NA_FILA' check (status in
    ('NA_FILA','ENVIADO','EXECUTANDO','CONCLUIDA','SEM_ALTERACAO','FALHA','INCERTO','CANCELADO','CONFERIDO_MANUALMENTE')),
  agente uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  resultado jsonb,
  detalhe text
);
create index autcom_app_pedidos_fila on public.autcom_app_pedidos(status,criado_em);
create unique index autcom_app_um_pedido_ativo on public.autcom_app_pedidos(employee_id) where status in ('NA_FILA','ENVIADO','EXECUTANDO','INCERTO');
create index autcom_app_pedidos_funcionario on public.autcom_app_pedidos(employee_id,criado_em desc);
alter table public.autcom_app_credenciais enable row level security;
alter table public.autcom_app_pedidos enable row level security;
revoke all on public.autcom_app_credenciais,public.autcom_app_pedidos from public,anon,authenticated;
grant select,insert,update on public.autcom_app_credenciais,public.autcom_app_pedidos to service_role;

create function public.autcom_app_claim(p_agente uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare p public.autcom_app_pedidos%rowtype;
begin
  perform pg_advisory_xact_lock(258602162);
  -- Se a resposta da rede se perder, o mesmo agente recebe a mesma operação.
  select * into p from public.autcom_app_pedidos where agente=p_agente and status in ('ENVIADO','EXECUTANDO') limit 1;
  if found then return to_jsonb(p); end if;
  if exists(select 1 from public.autcom_app_pedidos where status in ('ENVIADO','EXECUTANDO','INCERTO')) then return null; end if;
  update public.autcom_app_pedidos set status='CANCELADO',detalhe='Prazo de execução expirado',atualizado_em=now()
    where status='NA_FILA' and criado_em < now()-interval '5 minutes';
  loop
    select * into p from public.autcom_app_pedidos where status='NA_FILA' order by criado_em,id limit 1 for update;
    if not found then return null; end if;
    if exists(select 1 from public.app_state s cross join lateral jsonb_array_elements(s.value) e
      where s.key='employees' and e->>'id'=p.employee_id::text and e->>'active'='true'
        and e->'permissions'->>'autcomApp'='true'
        and e->'permissions'->>(case when p.rotina='a' then 'autcomAjuste' else 'autcomSaldo' end)='true') then
      update public.autcom_app_pedidos set status='ENVIADO',agente=p_agente,atualizado_em=now() where id=p.id returning * into p;
      return to_jsonb(p);
    end if;
    update public.autcom_app_pedidos set status='CANCELADO',detalhe='Direito revogado',atualizado_em=now() where id=p.id;
  end loop;
end $$;
revoke all on function public.autcom_app_claim(uuid) from public,anon,authenticated;
grant execute on function public.autcom_app_claim(uuid) to service_role;
