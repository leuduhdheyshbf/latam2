/**
 * Cliente Supabase **público** (chave anon/publishable) — só as operações que
 * um visitante anônimo pode fazer de verdade:
 *
 *   - inserir uma candidatura (`candidatos`) — formulário de recrutamento;
 *   - listar as `lines` — o formulário de membro precisa das linhas da guilda;
 *   - inserir o cadastro de membro (`membros`) — o próprio jogador se inscreve.
 *
 * Toda operação do **painel** (leitura/atualização/exclusão de candidatos,
 * membros, lines e advertências) saiu deste módulo e agora vive em
 * `@/lib/admin/api` — um `createServerFn` que valida a sessão do administrador
 * no servidor antes de tocar no Supabase. Assim o navegador não carrega mais
 * o código de administração nem depende de uma chave que qualquer visitante
 * pode ler no bundle.
 *
 * As políticas RLS que tornam isso real estão em `supabase/rls.sql`.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { RecruitmentValues } from "@/lib/recruitment";
import type { GuildMember } from "@/lib/guild";
import {
  DEFAULT_SUPABASE_ANON_KEY,
  DEFAULT_SUPABASE_URL,
} from "@/lib/supabase-config";
import {
  candidateToDb,
  dbToCandidate,
  dbToLine,
  dbToMember,
  type CandidateRecord,
  type DbCandidate,
  type DbLine,
  type DbMember,
} from "@/lib/supabase-mappers";

export type {
  CandidateRecord,
  DbCandidate,
  DbLine,
  DbMember,
};

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith("http") &&
    supabaseAnonKey.length > 20,
);

let clientInstance: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!clientInstance) {
    clientInstance = createClient(supabaseUrl, supabaseAnonKey);
  }
  return clientInstance;
}

/**
 * Salva uma nova candidatura no Supabase.
 *
 * Aceita apenas `insert` — a RLS do `candidatos` não deixa o anon atualizar nem
 * apagar nada, e o painel faz isso pelo servidor.
 */
export async function insertCandidateSupabase(
  values: RecruitmentValues,
): Promise<CandidateRecord | null> {
  const client = getSupabase();
  if (!client) return null;

  const { data, error } = await client
    .from("candidatos")
    .insert(candidateToDb(values))
    .select()
    .single();

  if (error) {
    console.error("[Supabase] Erro ao inserir candidato:", error);
    throw new Error(`Erro no Supabase: ${error.message}`);
  }

  return dbToCandidate(data as DbCandidate);
}

/**
 * Lista as lines da guilda — leitura pública, usada pelo formulário de membro.
 */
export async function fetchLinesSupabase() {
  const client = getSupabase();
  if (!client) return null;

  const { data, error } = await client
    .from("lines")
    .select("*")
    .order("created_at", { ascending: true });

  if (error) throw error;
  return ((data || []) as DbLine[]).map(dbToLine);
}

/**
 * Cadastra/atualiza a ficha de um membro.
 *
 * O formulário público de cadastro só cria fichas novas (id único por submit),
 * então sob RLS isso é um `insert` do anon. O painel faz os `upsert`/`delete` de
 * verdade pelo servidor (`@/lib/admin/api`).
 */
export async function upsertMemberSupabase(m: GuildMember) {
  const client = getSupabase();
  if (!client) return;

  const row = {
    id: m.id,
    nick: m.nick,
    nome: m.nome,
    id_conta: m.idConta,
    whatsapp: m.whatsapp,
    cargo: m.cargo,
    funcao: m.funcao,
    patente: m.patente,
    line_id: m.lineId || null,
    status: m.status,
    entrou_em: m.entrouEm || null,
    nota: m.nota || null,
  };

  const { error } = await client.from("membros").upsert(row);
  if (error) throw error;
}

export { dbToMember };
