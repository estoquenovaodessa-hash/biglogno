-- Somente o servidor do aplicativo consulta os campos públicos do produto.
create function public.autcom_app_produtos(p_codigos text[])
returns table(codigo text, descricao text, endereco text)
language sql stable security invoker set search_path = ''
as $$
  with base as materialized (
    select s.value->'registros' as itens
    from public.app_state s where s.key = 'endereco-base'
  ), codigos as (
    select distinct c from unnest(p_codigos) as u(c)
    where c ~ '^[0-9]{1,12}$' and cardinality(p_codigos) <= 50
  )
  select c, nullif(btrim(produto->>'descricao'), ''), nullif(btrim(produto->>'endereco'), '')
  from codigos cross join base
  cross join lateral (
    select coalesce(itens->c, itens->lpad(c, greatest(5, length(c)), '0'),
                    itens->lpad(n, greatest(5, length(n)), '0'), itens->n) as produto
    from (select coalesce(nullif(ltrim(c,'0'),''),'0') as n) normalizado
  ) cadastro
  where produto is not null;
$$;
revoke execute on function public.autcom_app_produtos(text[]) from public, anon, authenticated;
grant execute on function public.autcom_app_produtos(text[]) to service_role;
