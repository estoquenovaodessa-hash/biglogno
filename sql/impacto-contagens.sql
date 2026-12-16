-- Migration draft: apply only after validation.
create table if not exists public.impacto_precos (
 codigo text primary key check (codigo ~ '^[0-9]{5,12}$'),
 preco numeric not null check (preco >= 0 and preco < 1000000000),
 atualizado_em timestamptz not null default now()
);
create table if not exists public.impacto_contagens (
 codigo text not null,
 assinatura text not null,
 ocorrido_em timestamptz not null,
 registrado_em timestamptz not null default now(),
 descricao text not null default '',
 endereco text not null default '',
 saldo_anterior numeric not null,
 saldo_atual numeric not null,
 preco numeric check (preco > 0 and preco < 1000000000),
 estimado boolean not null default false,
 primary key (codigo, assinatura),
 valor_recuperado numeric generated always as (greatest(0,greatest(saldo_atual,0)-greatest(saldo_anterior,0))*preco) stored,
 valor_eliminado numeric generated always as (greatest(0,greatest(saldo_anterior,0)-greatest(saldo_atual,0))*preco) stored
);
create index if not exists impacto_contagens_data_idx on public.impacto_contagens(ocorrido_em);
alter table public.impacto_precos enable row level security;
alter table public.impacto_contagens enable row level security;
revoke all on public.impacto_precos, public.impacto_contagens from public, anon, authenticated, service_role;
grant select, insert, update on public.impacto_precos to service_role;
grant select, insert on public.impacto_contagens to service_role;
