-- ════════════════════════════════════════════════════════════════════════════
--  LATAM 友 — configurações do servidor (painel de administração)
-- ════════════════════════════════════════════════════════════════════════════
--
--  O painel /admin deixou de aceitar uma lista de chaves fixas embutidas no
--  bundle do cliente. A senha do painel agora é uma chave que o SERVIDOR
--  guarda e compara:
--
--    1. `ADMIN_ACCESS_KEY` (variável de ambiente do servidor) — o deploy
--       injeta; nunca chega ao navegador.
--    2. senão, a chave guardada nesta tabela (PGLite no preview, Postgres no
--       deploy). Se nada existir, o servidor gera uma chave forte, grava aqui
--       e a imprime uma vez no console do servidor.
--
--  A tabela é só um repositório de configuração do servidor: não contém dados
--  de jogadores e nunca é lida pelo cliente (as consultas são server-only).
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.admin_settings (
  key         text        primary key,
  value       text        not null,
  updated_at  timestamptz not null default now()
);

-- A chave do painel (só o servidor lê/grava).
alter table public.admin_settings enable row level security;

drop policy if exists "Servidor lê configurações do painel" on public.admin_settings;
-- Nenhuma política = acesso negado para anon/authenticated: só o backend
-- (que conecta com direitos de postgres/service) pode tocar nesta tabela.
