/**
 * Implementação **server-side** do painel — importado apenas por
 * `@/lib/admin/api` (os `createServerFn` handlers), nunca pelo navegador.
 *
 * Cada operação:
 *   1. re-valida a sessão do administrador (cookie HttpOnly ou bearer do
 *      preview) — o navegador não decide nada;
 *   2. toca no Supabase **pelo servidor**, com a chave de serviço quando
 *      configurada (`SUPABASE_SERVICE_ROLE_KEY`) — o navegador não tem mais
 *      código de administração nem acesso direto às tabelas.
 */
import type { RecruitmentValues } from "@/lib/recruitment";
import type { GuildMember, GuildLine, GuildWarning } from "@/lib/guild";
import {
  candidateToDb,
  dbToCandidate,
  dbToLine,
  dbToMember,
  dbToWarning,
  memberToDb,
  lineToDb,
  warningToDb,
  type CandidateRecord,
  type DbCandidate,
  type DbLine,
  type DbMember,
  type DbWarning,
} from "@/lib/supabase-mappers";
import {
  describeAdminSupabaseSource,
  getAdminSupabase,
  isAdminSupabaseConfigured,
} from "./supabase-server";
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

/** Supabase indisponível no servidor (modo local do painel). */
export class AdminSupabaseUnavailableError extends Error {
  readonly status = 503;
  constructor(message = "Supabase não está disponível no servidor") {
    super(message);
    this.name = "AdminSupabaseUnavailableError";
  }
}

/** Cliente do Supabase ou erro claro quando o servidor não tem chave configurada. */
function requireSupabase() {
  const client = getAdminSupabase();
  if (!client) throw new AdminSupabaseUnavailableError();
  return client;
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

/** Status da conectividade Supabase **do servidor**. */
export async function adminSupabaseStatus(): Promise<{
  configured: boolean;
  source: string;
}> {
  await requireAdminSession();
  return {
    configured: isAdminSupabaseConfigured(),
    source: describeAdminSupabaseSource(),
  };
}

// ─── Candidatos ──────────────────────────────────────────────────────────────

export async function adminListCandidates(): Promise<CandidateRecord[]> {
  await requireAdminSession();
  const client = requireSupabase();

  const { data, error } = await client
    .from("candidatos")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return ((data || []) as DbCandidate[]).map(dbToCandidate);
}

export async function adminUpdateCandidate(
  id: string,
  updates: Partial<Pick<DbCandidate, "status" | "staff_note">>,
): Promise<void> {
  await requireAdminSession();
  const client = requireSupabase();

  const { error } = await client
    .from("candidatos")
    .update(updates)
    .eq("id", id);

  if (error) throw error;
}

export async function adminDeleteCandidate(id: string): Promise<void> {
  await requireAdminSession();
  const client = requireSupabase();

  const { error } = await client.from("candidatos").delete().eq("id", id);
  if (error) throw error;
}

export async function adminInsertCandidate(
  values: RecruitmentValues,
): Promise<CandidateRecord> {
  await requireAdminSession();
  const client = requireSupabase();

  const { data, error } = await client
    .from("candidatos")
    .insert(candidateToDb(values))
    .select()
    .single();

  if (error) {
    console.error("[admin] Erro ao inserir candidato no Supabase:", error);
    throw new Error(`Erro no Supabase: ${error.message}`);
  }
  return dbToCandidate(data as DbCandidate);
}

// ─── Membros ─────────────────────────────────────────────────────────────────

export async function adminListMembers(): Promise<GuildMember[]> {
  await requireAdminSession();
  const client = requireSupabase();

  const { data, error } = await client
    .from("membros")
    .select("*")
    .order("created_at", { ascending: true });

  if (error) throw error;
  return ((data || []) as DbMember[]).map(dbToMember);
}

export async function adminUpsertMember(m: GuildMember): Promise<void> {
  await requireAdminSession();
  const client = requireSupabase();

  const { error } = await client.from("membros").upsert(memberToDb(m));
  if (error) throw error;
}

export async function adminDeleteMember(id: string): Promise<void> {
  await requireAdminSession();
  const client = requireSupabase();

  const { error } = await client.from("membros").delete().eq("id", id);
  if (error) throw error;
}

// ─── Lines ───────────────────────────────────────────────────────────────────

export async function adminListLines(): Promise<GuildLine[]> {
  await requireAdminSession();
  const client = requireSupabase();

  const { data, error } = await client
    .from("lines")
    .select("*")
    .order("created_at", { ascending: true });

  if (error) throw error;
  return ((data || []) as DbLine[]).map(dbToLine);
}

export async function adminUpsertLine(l: GuildLine): Promise<void> {
  await requireAdminSession();
  const client = requireSupabase();

  const { error } = await client.from("lines").upsert(lineToDb(l));
  if (error) throw error;
}

export async function adminDeleteLine(id: string): Promise<void> {
  await requireAdminSession();
  const client = requireSupabase();

  const { error } = await client.from("lines").delete().eq("id", id);
  if (error) throw error;
}

// ─── Advertências ────────────────────────────────────────────────────────────

export async function adminListWarnings(): Promise<GuildWarning[]> {
  await requireAdminSession();
  const client = requireSupabase();

  const { data, error } = await client
    .from("advertencias")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.warn("[admin] Tabela advertencias inaccessível:", error.message);
    throw error;
  }
  return ((data || []) as DbWarning[]).map(dbToWarning);
}

export async function adminUpsertWarning(w: GuildWarning): Promise<void> {
  await requireAdminSession();
  const client = requireSupabase();

  const { error } = await client.from("advertencias").upsert(warningToDb(w));
  if (error) throw error;
}

export async function adminDeleteWarning(id: string): Promise<void> {
  await requireAdminSession();
  const client = requireSupabase();

  const { error } = await client.from("advertencias").delete().eq("id", id);
  if (error) throw error;
}

/** Tempo de vida da sessão do painel (segundos) — exposto para o cliente. */
export const ADMIN_SESSION_TTL = ADMIN_SESSION_TTL_SECONDS;
export const ADMIN_LOCKOUT_SECONDS = LOCKOUT_SECONDS;
export const ADMIN_MAX_ATTEMPTS = MAX_ATTEMPTS;
