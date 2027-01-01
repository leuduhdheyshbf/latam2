-- ════════════════════════════════════════════════════════════════════════════
--  LATAM 友 — sessões revogadas do painel de administração
-- ════════════════════════════════════════════════════════════════════════════
--
--  O token da sessão do painel é um HMAC assinado server-side (cookie
--  HttpOnly / bearer do preview). Para que o **logout** realmente
--  invalidate a sessão no servidor (e não só apague o cookie do cliente),
--  cada token emite um `jti` (id único) que, ao fazer logout, é gravado
--  aqui como revogado. A verificação do token rejeita jtis revogados até
--  a sua expiração natural (a limpeza é feita periodicamente).
--
--  A tabela é server-only: o navegador nunca lê nem grava nela.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.admin_revoked_sessions (
  jti         text        primary key,
  expires_at  timestamptz not null,
  revoked_at  timestamptz not null default now()
);

alter table public.admin_revoked_sessions enable row level security;

drop policy if exists "Servidor lê sessões revogadas do painel" on public.admin_revoked_sessions;
-- Nenhuma política = acesso negado para anon/authenticated: só o backend.
