-- Apenas o servidor escuta o monitor; não conceder leitura ao cliente.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime'
                 and schemaname='public' and tablename='autcom_app_monitor') then
    alter publication supabase_realtime add table public.autcom_app_monitor;
  end if;
end $$;
