-- Permite vários pedidos por funcionário, sem modificar registros existentes.
-- Reserva exclusiva por agente; cada pedido só é entregue novamente se o agente
-- ainda não o confirmou como persistido em sua fila SQLite.
begin;
alter table public.autcom_app_pedidos drop constraint if exists autcom_app_pedidos_rotina_check;
alter table public.autcom_app_pedidos add constraint autcom_app_pedidos_rotina_check check (rotina in ('consulta_saldo','a','pedido_matriz'));

create or replace function public.autcom_app_claim_fila_v2(p_agente uuid, p_recebidos uuid[])
returns jsonb language plpgsql security invoker set search_path='' as $$
declare p public.autcom_app_pedidos%rowtype;
begin
  perform pg_advisory_xact_lock(258602162);
  if exists(select 1 from public.autcom_app_pedidos
      where status='INCERTO' or (status in ('ENVIADO','EXECUTANDO') and agente is distinct from p_agente))
    then return null; end if;
  -- Perda da resposta HTTP: devolver primeiro o pedido ainda não persistido.
  select * into p from public.autcom_app_pedidos
    where agente=p_agente and status in ('ENVIADO','EXECUTANDO')
      and not (id=any(coalesce(p_recebidos,'{}'::uuid[])))
    order by criado_em,id limit 1;
  if found then return to_jsonb(p); end if;
  if (select count(*) from public.autcom_app_pedidos
       where status in ('ENVIADO','EXECUTANDO')) >= 30 then return null; end if;
  update public.autcom_app_pedidos set status='CANCELADO',detalhe='Prazo de execução expirado',atualizado_em=now()
    where status='NA_FILA' and criado_em < now()-interval '5 minutes';
  loop
    select * into p from public.autcom_app_pedidos where status='NA_FILA'
      order by criado_em,id limit 1 for update;
    if not found then return null; end if;
    -- Somente ajustes consecutivos podem entrar no documento já aberto;
    -- uma consulta espera sua vez, sem ultrapassar pedidos anteriores.
    if exists(select 1 from public.autcom_app_pedidos
        where status in ('ENVIADO','EXECUTANDO') and (rotina<>'a' or p.rotina<>'a'))
      then return null; end if;
    if exists(select 1 from public.app_state s cross join lateral jsonb_array_elements(s.value) e
      where s.key='employees' and e->>'id'=p.employee_id::text and e->>'active'='true'
        and e->'permissions'->>'autcomApp'='true'
        and e->'permissions'->>(case when p.rotina='a' then 'autcomAjuste' when p.rotina='pedido_matriz' then 'autcomPedidoMatriz' else 'autcomSaldo' end)='true') then
      update public.autcom_app_pedidos set status='ENVIADO',agente=p_agente,atualizado_em=now() where id=p.id returning * into p;
      return to_jsonb(p);
    end if;
    update public.autcom_app_pedidos set status='CANCELADO',detalhe='Direito revogado',atualizado_em=now() where id=p.id;
  end loop;
end $$;
revoke all on function public.autcom_app_claim_fila_v2(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.autcom_app_claim_fila_v2(uuid,uuid[]) to service_role;
create or replace function public.autcom_app_claim_fila(p_agente uuid, p_recebidos uuid[])
returns jsonb language plpgsql security invoker set search_path='' as $$
declare p public.autcom_app_pedidos%rowtype;
begin
  perform pg_advisory_xact_lock(258602162);
  if exists(select 1 from public.autcom_app_pedidos
      where status='INCERTO' or (status in ('ENVIADO','EXECUTANDO') and agente is distinct from p_agente))
    then return null; end if;
  -- Perda da resposta HTTP: devolver primeiro o pedido ainda não persistido.
  select * into p from public.autcom_app_pedidos
    where agente=p_agente and status in ('ENVIADO','EXECUTANDO')
      and not (id=any(coalesce(p_recebidos,'{}'::uuid[])))
    order by criado_em,id limit 1;
  if found then if p.rotina='pedido_matriz' then return null; end if; return to_jsonb(p); end if;
  if (select count(*) from public.autcom_app_pedidos
       where status in ('ENVIADO','EXECUTANDO')) >= 30 then return null; end if;
  update public.autcom_app_pedidos set status='CANCELADO',detalhe='Prazo de execução expirado',atualizado_em=now()
    where status='NA_FILA' and criado_em < now()-interval '5 minutes';
  loop
    select * into p from public.autcom_app_pedidos where status='NA_FILA'
      order by criado_em,id limit 1 for update;
    if not found or p.rotina='pedido_matriz' then return null; end if;
    -- Somente ajustes consecutivos podem entrar no documento já aberto;
    -- uma consulta espera sua vez, sem ultrapassar pedidos anteriores.
    if exists(select 1 from public.autcom_app_pedidos
        where status in ('ENVIADO','EXECUTANDO') and (rotina<>'a' or p.rotina<>'a'))
      then return null; end if;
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
revoke all on function public.autcom_app_claim_fila(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.autcom_app_claim_fila(uuid,uuid[]) to service_role;
create or replace function public.autcom_app_claim(p_agente uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare p public.autcom_app_pedidos%rowtype;
begin
  perform pg_advisory_xact_lock(258602162);
  -- Se a resposta da rede se perder, o mesmo agente recebe a mesma operação.
  select * into p from public.autcom_app_pedidos where agente=p_agente and status in ('ENVIADO','EXECUTANDO') limit 1;
  if found then if p.rotina='pedido_matriz' then return null; end if; return to_jsonb(p); end if;
  if exists(select 1 from public.autcom_app_pedidos where status in ('ENVIADO','EXECUTANDO','INCERTO')) then return null; end if;
  update public.autcom_app_pedidos set status='CANCELADO',detalhe='Prazo de execução expirado',atualizado_em=now()
    where status='NA_FILA' and criado_em < now()-interval '5 minutes';
  loop
    select * into p from public.autcom_app_pedidos where status='NA_FILA' order by criado_em,id limit 1 for update;
    if not found or p.rotina='pedido_matriz' then return null; end if;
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

commit;
