-- ════════════════════════════════════════════════════════════════════════════
--  LATAM 友 — tabelas de dados do app (candidatos, membros, lines, advertências)
-- ════════════════════════════════════════════════════════════════════════════
--
--  O app migrou de Supabase (PostgREST + RLS) para **Neon** (Postgres via
--  `DATABASE_URL`). Todas as operações de dados são server-side, executadas
--  com `pg` (node-postgres) — o navegador nunca toca direto nas tabelas.
--
--  A schema aqui reflete exatamente o shape dos mappers em
--  `src/lib/supabase-mappers.ts` (snake_case). A coluna `slots` da linha é
--  JSONB — os slots da line são serializados como JSON (uma array de objetos).
--
--  Estas tabelas são server-only: sem políticas RLS, pois o acesso é feito
--  apenas por server functions (que já validam sessão de admin ou são
--  operações públicas de formulário executadas no servidor).
-- ════════════════════════════════════════════════════════════════════════════

-- ─── Candidatos (formulário de recrutamento) ─────────────────────────────────
create table if not exists public.candidatos (
  id                       uuid primary key default gen_random_uuid(),
  created_at               timestamptz not null default now(),
  nome                     text not null,
  idade                    text not null,
  nick                     text not null,
  id_conta                 text not null,
  cidade_estado            text not null,
  whatsapp                 text not null,
  funcao                   text not null,
  patente_atual            text not null,
  experiencia_competitiva   text not null,
  experiencia_descricao     text not null default '',
  tempo_disponivel         text not null,
  horario_disponivel       text not null,
  status                   text not null default 'pendente',
  staff_note               text not null default ''
);

create index if not exists candidatos_created_at_idx on public.candidatos (created_at desc);

-- ─── Membros (fichas de jogador) ────────────────────────────────────────────
create table if not exists public.membros (
  id            uuid primary key default gen_random_uuid(),
  nick          text not null,
  nome          text not null default '',
  id_conta      text not null,
  whatsapp      text not null,
  cargo         text not null default 'titular',
  funcao        text not null default 'rush',
  patente       text not null default 'diamente_mestre',
  line_id       uuid null,
  status        text not null default 'ativo',
  entrou_em     timestamptz null,
  nota          text null,
  created_at    timestamptz not null default now()
);

create index if not exists membros_created_at_idx on public.membros (created_at asc);

-- ─── Lines (equipes da guilda) ─────────────────────────────────────────────
create table if not exists public.lines (
  id              uuid primary key default gen_random_uuid(),
  nome            text not null,
  tag             text not null,
  status          text not null,
  horario_treino  text not null,
  capitao_nick    text null,
  slots           jsonb not null default '[]'::jsonb,
  created_at      timestamptz not null default now()
);

create index if not exists lines_created_at_idx on public.lines (created_at asc);

-- ─── Advertências ───────────────────────────────────────────────────────────
create table if not exists public.advertencias (
  id               uuid primary key default gen_random_uuid(),
  member_id        uuid not null,
  member_nick      text not null,
  member_id_conta  text null,
  motivo          text not null,
  descricao        text null,
  grau             text not null,
  pontos           integer not null,
  data             date not null,
  aplicada_por     text not null,
  status           text not null,
  data_revogacao   timestamptz null,
  motivo_revogacao text null,
  created_at       timestamptz not null default now()
);

create index if not exists advertencias_created_at_idx on public.advertencias (created_at desc);
