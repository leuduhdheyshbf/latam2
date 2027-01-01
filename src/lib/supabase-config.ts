/**
 * Configuração do projeto Supabase — compartilhada entre o cliente e o servidor.
 *
 * NÃO coloque segredos aqui. A chave anon/publishable é pública por definição
 * (ela já viaja no bundle do cliente e qualquer visitante pode lê-la), então o
 * valor default abaixo só existe para o app funcionar sem nenhuma variável de
 * ambiente configurada. A chave que realmente protege os dados do painel
 * (`service_role`) é lida exclusivamente do `process.env` em
 * `@/lib/admin/supabase-server` e nunca chega ao navegador.
 */

export const DEFAULT_SUPABASE_URL = "https://djjzihkwtkiehlugxoae.supabase.co";
export const DEFAULT_SUPABASE_ANON_KEY =
  "sb_publishable_65rDvc1MGSpLgoXyytF9xw_uFh-WvTt";

/** Tabelas administradas pelo painel (usadas pelo `supabase/rls.sql`). */
export const SUPABASE_ADMIN_TABLES = [
  "candidatos",
  "membros",
  "lines",
  "advertencias",
] as const;
