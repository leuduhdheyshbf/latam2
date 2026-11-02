-- ════════════════════════════════════════════════════════════════════════════
--  LATAM 友 — Tabela `advertencias` (livro disciplinar da guilda)
--
--  ONDE RODAR: Supabase → SQL Editor → New query → cole tudo → Run
--  É idempotente: pode rodar mais de uma vez sem quebrar nada.
--
--  Por que precisa: o painel admin já grava/lê advertências via chave anon
--  (src/lib/supabase.ts: fetchWarningsSupabase / upsertWarningSupabase /
--  deleteWarningSupabase), mas sem a tabela a chamada responde 404 e as
--  advertências ficam só no localStorage do navegador de quem aplicou —
--  ou seja, outro staff em outro aparelho não vê nada.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.advertencias (
  id               text        primary key,                    -- id do app (string, não uuid)
  member_id        text        not null,                       -- sem FK de propósito: histórico disciplinar não morre junto com o membro
  member_nick      text        not null,                       -- nick congelado no momento da infração
  member_id_conta  text,
  motivo           text        not null,
  descricao        text,
  grau             text        not null default 'leve'   check (grau   in ('leve','media','grave')),
  pontos           integer     not null default 1,             -- 1 leve / 2 média / 3 grave
  data             text        not null,                       -- data em texto, como o app envia
  aplicada_por     text        not null,
  status           text        not null default 'ativa'  check (status in ('ativa','revogada','cumprida')),
  data_revogacao   text,
  motivo_revogacao text,
  created_at       timestamptz not null default now()          -- o painel ordena por esta coluna
);

-- Índices usados pelas consultas do painel (order by created_at desc, filtros)
create index if not exists idx_advertencias_created_at on public.advertencias (created_at desc);
create index if not exists idx_advertencias_member     on public.advertencias (member_id);
create index if not exists idx_advertencias_status     on public.advertencias (status);

-- RLS: o painel usa a chave anon — mesmo padrão já usado em candidatos/membros/lines
alter table public.advertencias enable row level security;

drop policy if exists "Acesso livre advertencias anon" on public.advertencias;
create policy "Acesso livre advertencias anon"
  on public.advertencias
  for all
  using (true)
  with check (true);

grant select, insert, update, delete on public.advertencias to anon, authenticated;

-- Realtime (opcional, mas recomendado): faz a lista de advertências atualizar
-- sozinha pra outro staff logado em outro aparelho, sem recarregar a página.
do $$
begin
  alter publication supabase_realtime add table public.advertencias;
exception
  when duplicate_object then null;  -- já estava na publicação
  when undefined_object then null;  -- publicação não existe neste projeto
end $$;

-- Conferência: deve retornar total = 0 e não lançar erro
select count(*) as total, now() as verificado_em from public.advertencias;
