-- ════════════════════════════════════════════════════════════════════════════
--  LATAM 友 — Políticas RLS restritivas (fecha o acesso anon ao painel)
-- ════════════════════════════════════════════════════════════════════════════
--
--  ONDE RODAR: Supabase → SQL Editor → New query → cole tudo → Run.
--  É idempotente e seguro rodar mais de uma vez. Tabelas que não existirem
--  são ignoradas (o script checa com `to_regclass`).
--
--  POR QUE: o painel /admin acessava o Supabase diretamente do navegador com
--  a chave anon/publicável — que é pública, está no bundle e qualquer
--  visitante podia ler/atualizar/apagar candidatos, membros, lines e
--  advertências sem entrar no painel. A aplicação agora faz tudo isso pelo
--  SERVIDOR (`src/lib/admin/api.server.ts`), que usa a chave `service_role`
--  (`SUPABASE_SERVICE_ROLE_KEY`, só no servidor). Com essa chave, o PostgREST
--  ignora a RLS — a autorização já foi feita no app. O que sobra para o
--  navegador é exatamente o que é público de verdade:
--
--    candidatos  → o visitante INSERE uma candidatura (formulário público).
--                  Leitura/atualização/exclusão: só o servidor.
--    membros     → o jogador se INSCREVEM (formulário de membro, insert).
--                  Leitura/atualização/exclusão: só o servidor.
--    lines       → leitura pública (o formulário de membro lista as lines).
--                  Gravar: só o servidor.
--    advertencias→ nenhuma operação para anon/authenticated. Só o servidor.
--
--  ATENÇÃO: sem a chave de serviço configurada no servidor
--  (`SUPABASE_SERVICE_ROLE_KEY`), o painel cai no "Modo Local" — as políticas
--  abaixo negam o anon, que é exatamente o que se quer.
--
--  NUNCA coloque a chave `service_role` no cliente (nem em variável `VITE_*`):
--  ela dá acesso total ao projeto.
-- ════════════════════════════════════════════════════════════════════════════

-- ─── Helper: aplica o bloqueio padrão num banco ─────────────────────────────
--  RLS ativa + nenhuma política = negado para anon/authenticated.
do $$
declare
  t text;
begin
  foreach t in array array['candidatos', 'membros', 'lines', 'advertencias']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
    end if;
  end loop;
end $$;

-- ─── Candidatos ─────────────────────────────────────────────────────────────
--  Integra o formulário público de recrutamento. O anon só insere.
do $$
declare
  t text := 'candidatos';
begin
  if to_regclass('public.' || t) is not null then
    drop policy if exists "Publico pode se candidatar" on public.candidatos;
    create policy "Publico pode se candidatar"
      on public.candidatos
      for insert
      to anon, authenticated
      with check (true);

    -- Nenhuma política de select/update/delete = negado para anon/authenticated.
  end if;
end $$;

-- ─── Membros ───────────────────────────────────────────────────────────────
--  O jogador se inscreve pelo formulário (insert de uma ficha nova). O painel
--  faz upsert/delete pelo servidor.
do $$
declare
  t text := 'membros';
begin
  if to_regclass('public.' || t) is not null then
    drop policy if exists "Publico pode se inscrever como membro" on public.membros;
    create policy "Publico pode se inscrever como membro"
      on public.membros
      for insert
      to anon, authenticated
      with check (true);

    -- Atenção: um `upsert` do anon que bater em id existente vira UPDATE e é
    -- negado. O formulário público sempre gera id novo (insert puro).
  end if;
end $$;

-- ─── Lines ──────────────────────────────────────────────────────────────────
--  Leitura pública (o formulário de membro mostra as lines). Gravar: só o
--  servidor, via service_role.
do $$
declare
  t text := 'lines';
begin
  if to_regclass('public.' || t) is not null then
    drop policy if exists "Publico lê as lines da guilda" on public.lines;
    create policy "Publico lê as lines da guilda"
      on public.lines
      for select
      to anon, authenticated
      using (true);
  end if;
end $$;

-- ─── Advertências (livro disciplinar) ───────────────────────────────────────
--  Nenhuma política: anon/authenticated não vê nem toca. Só o servidor.
--  (Substitui a política "Acesso livre advertencias anon" do
--  supabase/advertencias.sql — rodar este arquivo AFTER daquele.)
do $$
declare
  t text := 'advertencias';
begin
  if to_regclass('public.' || t) is not null then
    drop policy if exists "Acesso livre advertencias anon" on public.advertencias;
    drop policy if exists "Acesso livre advertencias autenticado" on public.advertencias;
    -- Não criamos política alguma: RLS ativa sem política = negado.
  end if;
end $$;

-- ─── Permissões de coluna ──────────────────────────────────────────────────
--  Mantém o grant padrão do Supabase (select/insert/update/delete para
--  anon/authenticated). A RLS é o que realmente nega: o grant dá o direito de
--  tentar, a política decide se a linha aparece/é alterada. A chave de
--  serviço (service_role) ignora a RLS e tem todos os privilégios.
grant select, insert, update, delete on public.candidatos to anon, authenticated;
grant select, insert, update, delete on public.membros to anon, authenticated;
grant select, insert, update, delete on public.lines to anon, authenticated;
grant select, insert, update, delete on public.advertencias to anon, authenticated;

-- ─── Conferência ───────────────────────────────────────────────────────────
--  Cada linha abaixo deve exister e o total de políticas por tabela deve
--  bater com o esperado (candidatos/membros: 1; lines: 1; advertencias: 0).
select
  t.nome_tabela,
  t.rls_ativa,
  coalesce(p.politicas, 0) as politicas
from (
  select 'candidatos' as nome_tabela,
         (select relrowsecurity from pg_class where relname = 'candidatos') as rls_ativa
  union all
  select 'membros', (select relrowsecurity from pg_class where relname = 'membros')
  union all
  select 'lines', (select relrowsecurity from pg_class where relname = 'lines')
  union all
  select 'advertencias', (select relrowsecurity from pg_class where relname = 'advertencias')
) t
left join (
  select tablename, count(*) as politicas
  from pg_policies
  where schemaname = 'public'
    and tablename in ('candidatos', 'membros', 'lines', 'advertencias')
  group by tablename
) p on p.tablename = t.nome_tabela
order by t.nome_tabela;
