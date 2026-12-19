-- Aplicar após a carga inicial de preços. Sem escrita na Zona ou nos recibos.
-- Apenas o evento validado do Autcom pode gerar lançamentos novos.
create function public.impacto_registrar(e jsonb, legado boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare
  cod text := (e->>'codigo')::bigint::text;
  antes numeric := replace(e->>'saldo_anterior',',','.')::numeric;
  depois numeric := replace(e->>'saldo_atual',',','.')::numeric;
  instante timestamptz := (e->>'registrado_em_utc')::timestamptz;
begin
  if (e->>'empresa'='002' and e->>'comando'='a'
      and e->>'status'=case when antes=depois then 'correto' else 'divergente' end
      and e->>'confirmacao_erp'=case when antes=depois then 'sem_movimentacao' else 'gravacao_confirmada' end
      and depois=replace(e->>'saldo_solicitado',',','.')::numeric
      and (e->>'ajuste_realizado')::boolean=(antes<>depois)) is not true then return; end if;
  cod := lpad(cod,greatest(5,length(cod)),'0');
  insert into public.impacto_contagens(codigo,assinatura,ocorrido_em,saldo_anterior,saldo_atual,preco,estimado)
    select cod,e->>'id_registro',instante,antes,depois,nullif(p.preco,0),
      legado or coalesce(instante<p.atualizado_em,false)
    from (values(1)) t(n) left join public.impacto_precos p on p.codigo=cod
    on conflict do nothing;
end $$;

create function public.impacto_ao_receber() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  perform public.impacto_registrar(new.evento,false);
  return new;
end $$;
revoke all on function public.impacto_ao_receber(), public.impacto_registrar(jsonb,boolean) from public,anon,authenticated;
grant execute on function public.impacto_registrar(jsonb,boolean) to service_role;

create trigger impacto_recebido after insert on public.autcom_ajuste_recebidos
for each row execute function public.impacto_ao_receber();

-- Recupera inclusive contagens já substituídas na visão corrente.
select public.impacto_registrar(evento,true) from public.autcom_ajuste_recebidos;

-- Legado da Zona Segura: um par completo por produto, sem duplicar recibos.
with zona as (
  select j,j->'ajusteEstoqueRobo' r from public.app_state s
  cross join lateral jsonb_array_elements(case when s.key='zona-segura' and jsonb_typeof(s.value)='array'
    then s.value else '[]' end) j
), antigos as (
  select j->>'codigo' cod,j,r,(r->>'data')::date dia,
    (r->>'saldoAnterior')::numeric antes,(r->>'saldoAtual')::numeric depois
  from zona where not (r?'eventoId') and r->>'data' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    and jsonb_typeof(r->'saldoAnterior')='number' and jsonb_typeof(r->'saldoAtual')='number'
    and r->'saldoAtual'=r->'saldoSolicitado'
)
insert into public.impacto_contagens(codigo,assinatura,ocorrido_em,descricao,endereco,saldo_anterior,saldo_atual,preco,estimado)
select cod,'zona:'||(r->>'data')||':'||antes::text||':'||depois::text, dia::timestamp at time zone 'America/Sao_Paulo',
  coalesce(j->>'descricao',''),coalesce(j->>'endereco',''),antes,depois,nullif(p.preco,0),true
from antigos left join public.impacto_precos p on p.codigo=cod
where (r->>'ajusteRealizado')::boolean=(antes<>depois)
and not exists (select from public.impacto_contagens h where h.codigo=cod
  and (h.ocorrido_em at time zone 'America/Sao_Paulo')::date=dia and h.saldo_anterior=antes and h.saldo_atual=depois)
on conflict do nothing;

-- A cobertura reflete a Zona atual, mesmo se o painel ficar aberto.
create function public.impacto_cobertura() returns jsonb
language sql stable security invoker set search_path='' as $$
  with z as (
    select j->>'codigo' cod,j->'ajusteEstoqueRobo' r
    from public.app_state s cross join lateral jsonb_array_elements(
      case when s.key='zona-segura' and jsonb_typeof(s.value)='array' then s.value else '[]' end) j
  )
  select jsonb_build_object('total',count(*),'pares',count(*) filter(where
    jsonb_typeof(r->'saldoAnterior')='number' and jsonb_typeof(r->'saldoAtual')='number'),
    'produtos',(select count(*) from public.impacto_precos),
    'atualizacao',(select max(atualizado_em) from public.impacto_precos),
    'semPreco',(select count(*) from public.impacto_precos where preco=0))
  from z
$$;
revoke all on function public.impacto_cobertura() from public,anon,authenticated;
grant execute on function public.impacto_cobertura() to service_role;
