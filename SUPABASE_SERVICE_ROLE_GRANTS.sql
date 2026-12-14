-- As Edge Functions (Instagram, Facebook, exclusão de dados) usam a chave secreta do Supabase,
-- que roda no papel service_role. Ele precisa ler e gravar as tabelas do schema public.
-- Esse é o padrão do Supabase; se algum script retirar essas permissões, rode este de novo.
-- O RLS continua valendo para anon e authenticated (o navegador).
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
