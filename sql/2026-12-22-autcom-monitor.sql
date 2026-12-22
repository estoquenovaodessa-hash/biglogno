-- Estado operacional sem credenciais, janelas ou dados de funcionários.
create table public.autcom_app_monitor (
  agente uuid primary key,
  atualizado_em timestamptz not null default now(),
  estado jsonb not null
);
alter table public.autcom_app_monitor enable row level security;
revoke all on public.autcom_app_monitor from public,anon,authenticated;
grant select,insert,update on public.autcom_app_monitor to service_role;

-- Um único filho por falha, mesmo com dois celulares ou resposta HTTP perdida.
alter table public.autcom_app_pedidos add column repeticao_de uuid
  references public.autcom_app_pedidos(id) unique;

create function public.autcom_app_repetir(p_origem uuid,p_funcionario uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  original public.autcom_app_pedidos%rowtype;
  novo public.autcom_app_pedidos%rowtype;
begin
  perform pg_advisory_xact_lock(258602162);
  select * into original from public.autcom_app_pedidos
    where id=p_origem and employee_id=p_funcionario and status='FALHA' for update;
  if not found then return null; end if;
  select * into novo from public.autcom_app_pedidos
    where repeticao_de=p_origem and employee_id=p_funcionario;
  if not found then
    if exists(select 1 from public.autcom_app_pedidos where status='INCERTO') then
      return jsonb_build_object('erro','Confira o resultado incerto no ERP antes de tentar novamente.');
    end if;
    if not exists(select 1 from public.autcom_app_monitor where agente=original.agente
      and atualizado_em>now()-interval '45 seconds' and estado->>'fila'='ativa') then
      return jsonb_build_object('erro','Verifique se o bot está atualizado, conectado e com a fila ativa.');
    end if;
    if original.rotina='a' and exists(select 1 from public.autcom_app_pedidos
       where rotina='a' and ltrim(codigo,'0')=ltrim(original.codigo,'0') and criado_em>original.criado_em
         and status not in ('FALHA','CANCELADO')) then
      return jsonb_build_object('erro','Já existe um ajuste mais recente deste produto. Confira o saldo.');
    end if;
    insert into public.autcom_app_pedidos (id,employee_id,funcionario,rotina,comando,codigo,repeticao_de)
      values (gen_random_uuid(),original.employee_id,original.funcionario,original.rotina,
              original.comando,original.codigo,original.id) returning * into novo;
  end if;
  return jsonb_build_object('id',novo.id,'rotina',novo.rotina,'codigo',novo.codigo,
    'comando',novo.comando,'status',novo.status,'criado_em',novo.criado_em,'repeticao_de',novo.repeticao_de,
    'detalhe',novo.detalhe,'resultado',novo.resultado);
end $$;
revoke all on function public.autcom_app_repetir(uuid,uuid) from public,anon,authenticated;
grant execute on function public.autcom_app_repetir(uuid,uuid) to service_role;
