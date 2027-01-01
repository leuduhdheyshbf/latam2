/**
 * Implementação **server-side** dos formulários públicos (candidatura e
 * cadastro de membro) + leitura das lines.
 *
 * Até agora esses formulários inseriam direto no Supabase **do navegador** com
 * a chave anon — e, dependendo da configuração de auth/role do projeto, o role
 * `anon` pode não conseguir insertar mesmo com políticas RLS permissivas
 * (violação `new row violates row-level security policy`).
 *
 * A solução definitiva: toda operação do formulário público passa a ser feita
 * **pelo servidor**, com a chave de serviço (`SUPABASE_SERVICE_ROLE_KEY`).
 * A service_role ignora a RLS, então o insert sempre funciona — e o navegador
 * nunca mais depende da chave anon para gravar.
 *
 * Estas funções são **públicas** (sem sessão de admin): qualquer visitante
 * pode enviar uma candidatura ou se inscrever — é a intenção do formulário.
 * A segurança dos dados do painel continua sendo garantida pela RLS +
 * service_role nas operações de administração (`@/lib/admin/api.server`).
 */
import type { RecruitmentValues } from "@/lib/recruitment";
import type { GuildMember, GuildLine } from "@/lib/guild";
import {
  candidateToDb,
  dbToCandidate,
  dbToLine,
  dbToMember,
  memberToDb,
  type CandidateRecord,
  type DbCandidate,
  type DbLine,
  type DbMember,
} from "@/lib/supabase-mappers";
import {
  getAdminSupabase,
  isAdminSupabaseConfigured,
} from "@/lib/admin/supabase-server";

/** Supabase indisponível no servidor (sem chave de serviço configurada). */
export class PublicSupabaseUnavailableError extends Error {
  readonly status = 503;
  constructor(message = "Supabase não está disponível no servidor") {
    super(message);
    this.name = "PublicSupabaseUnavailableError";
  }
}

/** Cliente do Supabase para operações públicas **pelo servidor**. */
function requireSupabase() {
  const client = getAdminSupabase();
  if (!client) throw new PublicSupabaseUnavailableError();
  return client;
}

/** Estado da conectividade Supabase **do servidor** (para o indicador). */
export function publicSupabaseStatus(): {
  configured: boolean;
} {
  return { configured: isAdminSupabaseConfigured() };
}

// ─── Candidatura (formulário público) ──────────────────────────────────────

/**
 * Insere uma nova candidatura.
 *
 * Feito pelo servidor com a service_role — ignora a RLS, então não depende da
 * política anon nem do role mapping do projeto.
 */
export async function publicInsertCandidate(
  values: RecruitmentValues,
): Promise<CandidateRecord> {
  const client = requireSupabase();

  const { data, error } = await client
    .from("candidatos")
    .insert(candidateToDb(values))
    .select()
    .single();

  if (error) {
    console.error("[Public] Erro ao inserir candidato no Supabase:", error);
    throw new Error(`Erro no Supabase: ${error.message}`);
  }

  return dbToCandidate(data as DbCandidate);
}

// ─── Cadastro de membro (formulário público) ──────────────────────────────

/**
 * Cria/atualiza a ficha de um membro.
 *
 * O formulário público só cria fichas novas (id único por submit), mas o
 * upsert garante que não haja duplicatas por id. Feito pelo servidor com a
 * service_role — ignora a RLS.
 */
export async function publicUpsertMember(m: GuildMember): Promise<void> {
  const client = requireSupabase();

  const { error } = await client.from("membros").upsert(memberToDb(m));
  if (error) throw error;
}

// ─── Lines (leitura pública, usada pelo formulário de membro) ─────────────

/**
 * Lista as lines da guilda — leitura pública.
 *
 * Antes era lido do navegador com a chave anon; agora é lido pelo servidor
 * com a service_role, garantindo funcionamento independente da RLS/auth.
 */
export async function publicListLines(): Promise<GuildLine[]> {
  const client = requireSupabase();

  const { data, error } = await client
    .from("lines")
    .select("*")
    .order("created_at", { ascending: true });

  if (error) throw error;
  return ((data || []) as DbLine[]).map(dbToLine);
}

/** Tipos reexportados para o cliente-safe module. */
export type { GuildMember, GuildLine };
export { dbToMember };
