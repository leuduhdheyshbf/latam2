/**
 * Flag **client-safe** que indica se o servidor tem banco configurado.
 *
 * O app migrou de Supabase (PostgREST + RLS) para **Neon** (Postgres via
 * `DATABASE_URL`). Todas as operações de dados são server-side, executadas
 * pelo servidor — o navegador nunca acessa as tabelas diretamente.
 *
 * `isSupabaseConfigured` é apenas um gate de UI: quando true, o formulário
 * tenta o server function (que toca no banco). Se o banco não estiver
 * configurado no servidor, o server function lança 503 e o formulário cai no
 * modo local (localStorage). A fonte de verdade da conectividade é o server
 * function `publicSupabaseStatus` / `adminSupabaseStatus`, que lê
 * `process.env.DATABASE_URL` no servidor.
 */
import type { RecruitmentValues } from "@/lib/recruitment";
import type { GuildMember } from "@/lib/guild";
import type {
  CandidateRecord,
  DbCandidate,
  DbLine,
  DbMember,
} from "@/lib/supabase-mappers";

export type { CandidateRecord, DbCandidate, DbLine, DbMember };

/**
 * True quando o servidor pode tocar no banco. O valor é resolvido no
 * servidor (via `DATABASE_URL`); o cliente usa `VITE_DB_CONFIGURED` como
 * indicador rápido. Em deploy, defina `VITE_DB_CONFIGURED=true` junto com
 * `DATABASE_URL` para o gate de UI ativar.
 */
export const isSupabaseConfigured = Boolean(
  import.meta.env.VITE_DB_CONFIGURED === "true" ||
    import.meta.env.VITE_DB_CONFIGURED === "1",
);

/**
 * Mantido para compatibilidade de tipos. A execução real é server-side
 * (veja `@/lib/data-access` e `@/lib/public/api.server`).
 */
export type { RecruitmentValues, GuildMember };
