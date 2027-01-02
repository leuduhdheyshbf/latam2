/**
 * Implementação **server-side** do painel — importado apenas por
 * `@/lib/admin/api` (os `createServerFn` handlers), nunca pelo navegador.
 *
 * Cada operação:
 *   1. re-valida a sessão do administrador (cookie HttpOnly ou bearer do
 *      preview) — o navegador não decide nada;
 *   2. toca no banco (Neon/PGLite via `@/lib/db`) **pelo servidor** — o
 *      navegador não tem mais código de administração nem acesso direto às
 *      tabelas.
 */
import type { RecruitmentValues } from "@/lib/recruitment";
import type { GuildMember, GuildLine, GuildWarning } from "@/lib/guild";
import type { CandidateRecord, DbCandidate } from "@/lib/supabase-mappers";
import {
  DatabaseUnavailableError,
  databaseStatus,
  deleteCandidate,
  deleteLine,
  deleteMember,
  deleteWarning,
  insertCandidate,
  listCandidates,
  listLines,
  listMembers,
  listWarnings,
  updateCandidate,
  upsertLine,
  upsertMember,
  upsertWarning,
} from "@/lib/data-access";
import {
  ADMIN_SESSION_TTL_SECONDS,
  FAILURE_DELAY_MS,
  LOCKOUT_SECONDS,
  MAX_ATTEMPTS,
  clearAdminSession,
  getAdminKeySource,
  issueAdminSession,
  readAdminSession,
  recordAdminLoginFailure,
  resetAdminLoginRateLimit,
  requireAdminSession,
  rotateAdminAccessKey,
  checkAdminLoginRateLimit,
  verifyAdminAccessKey,
} from "./auth.server";

/** Banco indisponível no servidor (modo local do painel). */
export class AdminSupabaseUnavailableError extends DatabaseUnavailableError {}

/** Banco ou erro claro quando o servidor não tem `DATABASE_URL` configurada. */
async function requireDatabase() {
  // Garante que `DATABASE_URL` está configurada antes de tocar nas tabelas.
  const status = await databaseStatus();
  if (!status.configured) throw new AdminSupabaseUnavailableError();
}

// ─── Sessão / login ──────────────────────────────────────────────────────────

export type AdminLoginResult =
  | {
      ok: true;
      token: string;
      expiresAt: number;
      /** Onde a chave do painel vem: `env` (deploy) ou `database` (preview). */
      keySource: "env" | "database" | "generated";
    }
  | {
      ok: false;
      message: string;
      locked: boolean;
      retryAfterSeconds: number;
      attemptsLeft: number;
    };

export async function loginAdmin(password: string): Promise<AdminLoginResult> {
  const limit = checkAdminLoginRateLimit();
  if (limit.locked) {
    return {
      ok: false,
      message: `Muitas tentativas. Acesso bloqueado por ${limit.retryAfterSeconds}s.`,
      locked: true,
      retryAfterSeconds: limit.retryAfterSeconds,
      attemptsLeft: 0,
    };
  }

  const valid = await verifyAdminAccessKey(password);
  if (!valid) {
    // Pequeno atraso inevitável: barato para o usuário, alto para brute force.
    await new Promise((resolve) => setTimeout(resolve, FAILURE_DELAY_MS));
    recordAdminLoginFailure();
    const after = checkAdminLoginRateLimit();
    return {
      ok: false,
      message: after.locked
        ? `Muitas tentativas. Acesso bloqueado por ${after.retryAfterSeconds}s.`
        : `Senha incorreta. ${after.attemptsLeft} tentativa(s) restante(s).`,
      locked: after.locked,
      retryAfterSeconds: after.retryAfterSeconds,
      attemptsLeft: after.attemptsLeft,
    };
  }

  resetAdminLoginRateLimit();
  const session = await issueAdminSession();
  return {
    ok: true,
    token: session.token,
    expiresAt: session.expiresAt,
    keySource: await getAdminKeySource(),
  };
}

export async function logoutAdmin(): Promise<void> {
  await clearAdminSession();
}

/** Estado da sessão atual (lido do servidor, nunca do armazenamento do cliente). */
export async function adminSessionState(): Promise<{
  authenticated: boolean;
  expiresAt: number | null;
}> {
  const session = await readAdminSession();
  return {
    authenticated: Boolean(session),
    expiresAt: session?.expiresAt ?? null,
  };
}

/** Reemitir a chave do painel (invalida as sessões abertas). */
export async function rotateAdminKey(): Promise<{ key: string }> {
  await requireAdminSession();
  const key = await rotateAdminAccessKey();
  return { key };
}

/** Status da conectividade do banco **do servidor**. */
export async function adminSupabaseStatus(): Promise<{
  configured: boolean;
  source: string;
}> {
  await requireAdminSession();
  const status = await databaseStatus();
  return {
    configured: status.configured,
    source: status.configured ? "Neon (servidor)" : "desconfigurado",
  };
}

// ─── Candidatos ──────────────────────────────────────────────────────────────

export async function adminListCandidates(): Promise<CandidateRecord[]> {
  await requireAdminSession();
  await requireDatabase();
  return listCandidates();
}

export async function adminUpdateCandidate(
  id: string,
  updates: Partial<Pick<DbCandidate, "status" | "staff_note">>,
): Promise<void> {
  await requireAdminSession();
  await requireDatabase();
  await updateCandidate(id, updates);
}

export async function adminDeleteCandidate(id: string): Promise<void> {
  await requireAdminSession();
  await requireDatabase();
  await deleteCandidate(id);
}

export async function adminInsertCandidate(
  values: RecruitmentValues,
): Promise<CandidateRecord> {
  await requireAdminSession();
  await requireDatabase();
  try {
    return await insertCandidate(values);
  } catch (err) {
    console.error("[admin] Erro ao inserir candidato no banco:", err);
    throw new Error(
      err instanceof Error ? err.message : "Erro ao salvar no banco de dados.",
    );
  }
}

// ─── Membros ─────────────────────────────────────────────────────────────────

export async function adminListMembers(): Promise<GuildMember[]> {
  await requireAdminSession();
  await requireDatabase();
  return listMembers();
}

export async function adminUpsertMember(m: GuildMember): Promise<void> {
  await requireAdminSession();
  await requireDatabase();
  await upsertMember(m);
}

export async function adminDeleteMember(id: string): Promise<void> {
  await requireAdminSession();
  await requireDatabase();
  await deleteMember(id);
}

// ─── Lines ───────────────────────────────────────────────────────────────────

export async function adminListLines(): Promise<GuildLine[]> {
  await requireAdminSession();
  await requireDatabase();
  return listLines();
}

export async function adminUpsertLine(l: GuildLine): Promise<void> {
  await requireAdminSession();
  await requireDatabase();
  await upsertLine(l);
}

export async function adminDeleteLine(id: string): Promise<void> {
  await requireAdminSession();
  await requireDatabase();
  await deleteLine(id);
}

// ─── Advertências ────────────────────────────────────────────────────────────

export async function adminListWarnings(): Promise<GuildWarning[]> {
  await requireAdminSession();
  await requireDatabase();
  return listWarnings();
}

export async function adminUpsertWarning(w: GuildWarning): Promise<void> {
  await requireAdminSession();
  await requireDatabase();
  await upsertWarning(w);
}

export async function adminDeleteWarning(id: string): Promise<void> {
  await requireAdminSession();
  await requireDatabase();
  await deleteWarning(id);
}

/** Tempo de vida da sessão do painel (segundos) — exposto para o cliente. */
export const ADMIN_SESSION_TTL = ADMIN_SESSION_TTL_SECONDS;
export const ADMIN_LOCKOUT_SECONDS = LOCKOUT_SECONDS;
export const ADMIN_MAX_ATTEMPTS = MAX_ATTEMPTS;
