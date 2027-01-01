/**
 * Autenticação do painel `/admin` — **server-only**.
 *
 * Antes, o painel validava uma lista de chaves fixas (`VALID_KEYS`) emborada
 * no próprio bundle do cliente e marcava a sessão em `sessionStorage`. Qualquer
 * visitante podia ler as chaves no JS, copiar o flag de sessão ou simplesmente
 * pular o cliente e chamar o Supabase com a chave anon — o bloqueio de 5
 * tentativas/60s era só decorativo.
 *
 * Agora:
 *
 *   - A **chave do painel** é uma string que o servidor guarda e compara. Ela
 *     vem de `ADMIN_ACCESS_KEY` (ambiente do servidor, injetado no deploy) ou,
 *     quando ausente, da tabela `admin_settings` (PGLite no preview, Postgres
 *     no deploy). Se nenhuma das duas existir, o servidor gera uma chave forte,
 *     grava na tabela e imprime uma vez no console — o deploy nunca precisa
 *     depender de uma chave emborada no repositório.
 *   - O login é um `createServerFn` que compara a senha com comparação
 *     `timingSafeEqual` e, ao vencer, emite um cookie **HttpOnly** assinado
 *     (HMAC-SHA256 com a chave do painel) + um token equivalente para o
 *     preview em iframe (cookies particionados, como o auth do app já faz).
 *   - Cada operação do painel re-valida a sessão no servidor. Nada no navegador
 *     decide se alguém é admin.
 *   - O bloqueio de tentativas passou a ser do lado do servidor (por IP).
 */
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import {
  deleteCookie,
  getCookie,
  getRequest,
  getRequestIP,
  getRequestProtocol,
  setCookie,
} from "@tanstack/react-start/server";

/** Cookie da sessão do painel. HttpOnly: o JavaScript nunca o enxerga. */
export const ADMIN_SESSION_COOKIE = "latam-admin-session";

/** Valor do cookie/token que o preview em iframe guarda (cookies particionados). */
export const ADMIN_SESSION_TTL_SECONDS = 2 * 60 * 60; // 2 horas

const MAX_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 60;
/** Pequeno atraso inevitável em tentativas erradas (barata, atrapalha brute force). */
const FAILURE_DELAY_MS = 200;

const ADMIN_KEY_SETTING = "admin_access_key";

/** Chave do painel vinda do ambiente do servidor (nunca vai pro cliente). */
function envAdminKey(): string | undefined {
  const raw = process.env.ADMIN_ACCESS_KEY?.trim();
  return raw ? raw : undefined;
}

/**
 * Tabela `admin_settings` é server-only: RLS negado para anon/authenticated, e
 * as consultas só acontecem dentro de `createServerFn` handlers.
 */
async function readSetting(key: string): Promise<string | undefined> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql.query<{ value: string }>(
    "select value from admin_settings where key = $1",
    [key],
  );
  return rows[0]?.value;
}

async function writeSetting(key: string, value: string): Promise<void> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await sql.query(
    `insert into admin_settings (key, value, updated_at)
     values ($1, $2, now())
     on conflict (key) do update
       set value = excluded.value, updated_at = now()`,
    [key, value],
  );
}

/**
 * A chave do painel, garantida existente.
 *
 * Ordem de precedência: `ADMIN_ACCESS_KEY` (deploy) → `admin_settings`
 * (preview/persistência) → gerada agora, persistida e impressa no console.
 */
export async function getAdminAccessKey(): Promise<string> {
  const fromEnv = envAdminKey();
  if (fromEnv) return fromEnv;

  const stored = await readSetting(ADMIN_KEY_SETTING);
  if (stored && stored.trim()) return stored.trim();

  const generated = randomBytes(24).toString("base64url");
  await writeSetting(ADMIN_KEY_SETTING, generated);
  console.log(
    [
      "",
      "════════════════════════════════════════════════════════════════",
      "[admin] Nenhuma chave do painel configurada (ADMIN_ACCESS_KEY não",
      "[admin] está definida e a tabela admin_settings estava vazia).",
      `[admin] Nova chave gerada e persistida no banco: ${generated}`,
      "[admin] Copie agora — ela também pode ser reemitida pelo painel",
      "[admin] (botão 'Rodar chave'), o que invalida as sessões abertas.",
      "════════════════════════════════════════════════════════════════",
      "",
    ].join("\n"),
  );
  return generated;
}

/** Qual a fonte da chave atual (parade dizer ao usuário onde configurá-la). */
export async function getAdminKeySource(): Promise<"env" | "database" | "generated"> {
  if (envAdminKey()) return "env";
  const stored = await readSetting(ADMIN_KEY_SETTING);
  return stored && stored.trim() ? "database" : "generated";
}

/** Compara a senha digitada com a chave do painel sem vazar por tempo. */
export async function verifyAdminAccessKey(
  candidate: string,
): Promise<boolean> {
  const expected = await getAdminAccessKey();
  const a = createHash("sha256").update(candidate, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  // Digests de mesmo comprimento: a comparação não revela o comprimento da chave.
  return candidate.length > 0 && timingSafeEqual(a, b);
}

/** Rota a chave do painel: grava a nova e devolve uma vez (as sessões morrem). */
export async function rotateAdminAccessKey(): Promise<string> {
  const generated = randomBytes(24).toString("base64url");
  await writeSetting(ADMIN_KEY_SETTING, generated);
  console.log("[admin] Chave do painel rotacionada no banco.");
  return generated;
}

// ─── Sessão assinada ─────────────────────────────────────────────────────────

type SessionPayload = { iat: number; exp: number; jti: string };

function sign(payload: SessionPayload, key: string): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", key).update(body).digest("hex");
  return `${body}.${sig}`;
}

function unsign(token: string, key: string): SessionPayload | null {
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", key).update(body).digest("hex");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as SessionPayload;
    if (typeof payload.exp !== "number") return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Revogação server-side de sessões (logout, rotação de chave).
 *
 * A tabela `admin_revoked_sessions` é server-only (RLS negado para
 * anon/authenticated). Os jtis revogados são limpos ao vencerem, para a
 * tabela não crescer sem fim.
 */
async function isSessionRevoked(jti: string): Promise<boolean> {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql.query<{ jti: string }>(
      "select jti from admin_revoked_sessions where jti = $1",
      [jti],
    );
    return rows.length > 0;
  } catch {
    // Se a tabela não existe ainda (migrações não aplicadas), não revogar:
    // a verificação da assinatura + expiração ainda é válida.
    return false;
  }
}

async function revokeSession(jti: string, expiresAt: number): Promise<void> {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql.query(
      `insert into admin_revoked_sessions (jti, expires_at, revoked_at)
       values ($1, to_timestamp($2), now())
       on conflict (jti) do nothing`,
      [jti, expiresAt / 1000],
    );
  } catch (err) {
    console.warn("[admin] Falha ao revogar sessão:", err);
  }
}

/**
 * Verifica assinatura + expiração + revogação server-side e devolve o `exp`
 * e o `jti`. Um `jti` gravado em `admin_revoked_sessions` (logout, rotação
 * de chave) invalida o token mesmo antes da expiração natural.
 */
export async function verifyAdminSessionToken(
  token: string | undefined,
): Promise<{ exp: number; jti: string } | null> {
  if (!token) return null;
  const key = await getAdminAccessKey();
  const payload = unsign(token, key);
  if (!payload) return null;
  if (payload.exp <= Date.now() / 1000) return null;
  if (await isSessionRevoked(payload.jti)) return null;
  return { exp: payload.exp, jti: payload.jti };
}

/** Emite a sessão: cookie HttpOnly + token (o preview em iframe precisa do token). */
export async function issueAdminSession(): Promise<{
  token: string;
  expiresAt: number;
}> {
  const key = await getAdminAccessKey();
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    iat: now,
    exp: now + ADMIN_SESSION_TTL_SECONDS,
    jti: randomBytes(16).toString("hex"),
  };
  const token = sign(payload, key);

  const secure = getRequestProtocol({ xForwardedProto: true }) === "https";
  setCookie(ADMIN_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });

  return { token, expiresAt: payload.exp * 1000 };
}

/**
 * Remove a sessão: apaga o cookie e, server-side, revoga o `jti` do token
 * atual (cookie ou bearer). A revogação faz com que o token deixe de ser
 * aceito mesmo que o cliente ainda o tenha guardado (preview em iframe).
 */
export async function clearAdminSession(): Promise<void> {
  deleteCookie(ADMIN_SESSION_COOKIE, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  // Revogação server-side: invalida o token do cookie ou do bearer.
  const candidates = [
    getCookie(ADMIN_SESSION_COOKIE),
    bearerFromRequest(),
  ].filter((value): value is string => Boolean(value));
  for (const token of candidates) {
    const verified = await verifyAdminSessionToken(token);
    if (verified) {
      await revokeSession(verified.jti, verified.exp * 1000);
    }
  }
}

/**
 * Lê a sessão atual da requisição: cookie HttpOnly (deploy / navegação
 * normal) ou `Authorization: Bearer` (preview em iframe, onde os cookies são
 * particionados e não chegam ao servidor — mesmo padrão do auth do app).
 */
export async function readAdminSession(
  extraToken?: string,
): Promise<{
  token: string;
  expiresAt: number;
} | null> {
  const candidates = [
    getCookie(ADMIN_SESSION_COOKIE),
    bearerFromRequest(),
    extraToken?.trim(),
  ].filter((value): value is string => Boolean(value));

  for (const token of candidates) {
    const verified = await verifyAdminSessionToken(token);
    if (verified) return { token, expiresAt: verified.exp * 1000 };
  }
  return null;
}

/** Token da requisição vindo do header `Authorization: Bearer …`. */
function bearerFromRequest(): string | undefined {
  const header = getRequest()?.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim();
}

/** Erro de sessão inválida/ausente — status 401, mensagem estável. */
export class AdminUnauthorizedError extends Error {
  readonly status = 401;
  constructor() {
    super("Unauthorized");
    this.name = "AdminUnauthorizedError";
  }
}

/**
 * Garante que a requisição tem uma sessão de administrador válida.
 * Usado por todos os `createServerFn` do painel.
 *
 * `extraToken` é o token que o cliente do preview em iframe enviou no contexto
 * (cookies particionados não chegam ao servidor). Em deploy ele é vazio e só o
 * cookie HttpOnly conta.
 */
export async function requireAdminSession(extraToken?: string): Promise<void> {
  const session = await readAdminSession(extraToken);
  if (!session) throw new AdminUnauthorizedError();
}

// ─── Rate limiting (lado do servidor) ──────────────────────────────────────

type AttemptState = { failures: number; lockedUntil: number };

const attempts = new Map<string, AttemptState>();

function clientKey(): string {
  const ip = getRequestIP({ xForwardedFor: true });
  return ip && ip.trim() ? ip.trim() : "unknown";
}

/**
 * Limpa entradas de lockout expiradas. Só remove quando o bloqueio já
 * venceu (`lockedUntil > 0` e no passado): uma entrada com `failures > 0`
 * mas sem travamento ainda precisa ser preservada para que o próximo
 * `recordAdminLoginFailure` continue contando.
 */
function pruneAttempts(now: number): void {
  for (const [key, state] of attempts) {
    if (state.lockedUntil > 0 && state.lockedUntil <= now) {
      attempts.delete(key);
    }
  }
}

/**
 * Verifica se o IP ainda pode tentar login. Devolve os segundos restantes de
 * bloqueio (0 quando livre) e os attempts restantes.
 */
export function checkAdminLoginRateLimit(): {
  locked: boolean;
  retryAfterSeconds: number;
  attemptsLeft: number;
} {
  const now = Date.now();
  pruneAttempts(now);
  const state = attempts.get(clientKey());
  if (!state) {
    return { locked: false, retryAfterSeconds: 0, attemptsLeft: MAX_ATTEMPTS };
  }
  if (state.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.ceil((state.lockedUntil - now) / 1000),
      attemptsLeft: 0,
    };
  }
  return {
    locked: false,
    retryAfterSeconds: 0,
    attemptsLeft: Math.max(0, MAX_ATTEMPTS - state.failures),
  };
}

/** Registra uma tentativa errada; trava o IP após `MAX_ATTEMPTS`. */
export function recordAdminLoginFailure(): void {
  const now = Date.now();
  pruneAttempts(now);
  const key = clientKey();
  const state = attempts.get(key) ?? { failures: 0, lockedUntil: 0 };
  state.failures += 1;
  if (state.failures >= MAX_ATTEMPTS) {
    state.lockedUntil = now + LOCKOUT_SECONDS * 1000;
    state.failures = 0;
    console.warn(
      `[admin] Bloqueio de login para ${key} por ${LOCKOUT_SECONDS}s ` +
        `(muitas tentativas erradas).`,
    );
  }
  attempts.set(key, state);
}

/** Zera o contador após um login válido. */
export function resetAdminLoginRateLimit(): void {
  attempts.delete(clientKey());
}

export { MAX_ATTEMPTS, LOCKOUT_SECONDS, FAILURE_DELAY_MS };
