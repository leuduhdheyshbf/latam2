/**
 * Implementação **server-side** dos formulários públicos (candidatura e
 * cadastro de membro) + leitura das lines.
 *
 * Toda operação do formulário público é feita **pelo servidor**, direto no
 * banco (Neon/PGLite via `@/lib/db`). O navegador nunca acessa as tabelas
 * nem depende de chaves públicas (anon) ou de políticas RLS — o servidor é
 * a única camada de acesso a dados.
 *
 * Estas funções são **públicas** (sem sessão de admin): qualquer visitante
 * pode enviar uma candidatura ou se inscrever — é a intenção do formulário.
 * A segurança dos dados do painel continua sendo garantida pela sessão
 * server-side nas operações de administração (`@/lib/admin/api.server`).
 */
import type { RecruitmentValues } from "@/lib/recruitment";
import type { GuildMember, GuildLine } from "@/lib/guild";
import type { CandidateRecord } from "@/lib/supabase-mappers";
import {
  DatabaseUnavailableError,
  databaseStatus,
  insertCandidate,
  listLines,
  upsertMember,
} from "@/lib/data-access";

/** Banco indisponível no servidor (sem `DATABASE_URL` configurada). */
export class PublicSupabaseUnavailableError extends DatabaseUnavailableError {}

// ─── Status ──────────────────────────────────────────────────────────────────

/** Estado da conectividade do banco **do servidor** (para o indicador). */
export function publicSupabaseStatus(): {
  configured: boolean;
} {
  // Sincrono: `databaseStatus` só lê `process.env.DATABASE_URL`.
  const raw = typeof process !== "undefined" ? process.env.DATABASE_URL : undefined;
  return { configured: Boolean(raw && raw.trim()) };
}

// ─── Candidatura (formulário público) ──────────────────────────────────────

/**
 * Insere uma nova candidatura.
 *
 * Feito pelo servidor, direto no banco — não depende de política anon nem de
 * role mapping do projeto.
 */
export async function publicInsertCandidate(
  values: RecruitmentValues,
): Promise<CandidateRecord> {
  try {
    return await insertCandidate(values);
  } catch (err) {
    if (err instanceof DatabaseUnavailableError) {
      throw new PublicSupabaseUnavailableError(err.message);
    }
    console.error("[Public] Erro ao inserir candidato no banco:", err);
    throw new Error(
      err instanceof Error ? err.message : "Erro ao salvar no banco de dados.",
    );
  }
}

// ─── Cadastro de membro (formulário público) ──────────────────────────────

/**
 * Cria/atualiza a ficha de um membro.
 *
 * O formulário público só cria fichas novas (id único por submit), mas o
 * upsert garante que não haja duplicatas por id. Feito pelo servidor.
 */
export async function publicUpsertMember(m: GuildMember): Promise<void> {
  await upsertMember(m);
}

// ─── Lines (leitura pública, usada pelo formulário de membro) ─────────────

/**
 * Lista as lines da guilda — leitura pública.
 *
 * Lida pelo servidor direto no banco, garantindo funcionamento independente
 * de RLS/auth.
 */
export async function publicListLines(): Promise<GuildLine[]> {
  return listLines();
}

/** Tipos reexportados para o cliente-safe module. */
export type { GuildMember, GuildLine };
