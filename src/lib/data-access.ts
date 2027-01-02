/**
 * Acesso **server-only** aos dados do app via Neon (Postgres por `DATABASE_URL`).
 *
 * Este módulo é a única camada que toca nas tabelas `candidatos`, `membros`,
 * `lines` e `advertencias`. Substitui o acesso anterior via Supabase REST
 * (PostgREST + RLS) por SQL direto, executado pelo servidor com node-postgres
 * (`pg`) — o navegador nunca acessa as tabelas diretamente.
 *
 * - Em produção (deploy), `DATABASE_URL` aponta para o Neon → `getSql()` usa
 *   um pool `pg` real.
 * - Em preview/local sem `DATABASE_URL`, `getSql()` usa o PGLite embedded
 *   (Postgres em WASM) — mesma interface SQL.
 *
 * Nunca importar este módulo do navegador — ele depende de `getSql()`
 * (server-only, lança em client code).
 */
import { getSql } from "@/lib/db";
import type { RecruitmentValues } from "@/lib/recruitment";
import type { GuildMember, GuildLine, GuildWarning } from "@/lib/guild";
import {
  dbToCandidate,
  dbToLine,
  dbToMember,
  dbToWarning,
  candidateToDb,
  memberToDb,
  lineToDb,
  warningToDb,
  type CandidateRecord,
  type DbCandidate,
  type DbLine,
  type DbMember,
  type DbWarning,
} from "@/lib/supabase-mappers";

/** Banco indisponível no servidor (sem `DATABASE_URL` configurada). */
export class DatabaseUnavailableError extends Error {
  readonly status = 503;
  constructor(message = "Banco não está disponível no servidor") {
    super(message);
    this.name = "DatabaseUnavailableError";
  }
}

/** Cliente SQL ou erro claro quando o servidor não tem `DATABASE_URL`. */
async function requireSql() {
  try {
    return await getSql();
  } catch (err) {
    throw new DatabaseUnavailableError(
      `Banco não está disponível no servidor: ${(err as Error).message}`,
    );
  }
}

/** Estado da conectividade do banco **do servidor** (para o indicador). */
export async function databaseStatus(): Promise<{ configured: boolean }> {
  // Verifica se `DATABASE_URL` está definida (a mesma fonte que getSql usa).
  const raw = typeof process !== "undefined" ? process.env.DATABASE_URL : undefined;
  return { configured: Boolean(raw && raw.trim()) };
}

// ─── Candidatos ──────────────────────────────────────────────────────────────

/** Lista todas as candidaturas, mais recentes primeiro. */
export async function listCandidates(): Promise<CandidateRecord[]> {
  const sql = await requireSql();
  const rows = await sql<DbCandidate>`select * from candidatos order by created_at desc`;
  return rows.map(dbToCandidate);
}

/** Insere uma nova candidatura. */
export async function insertCandidate(
  values: RecruitmentValues,
): Promise<CandidateRecord> {
  const sql = await requireSql();
  const db = candidateToDb(values);
  const rows = await sql<DbCandidate>`
    insert into candidatos
       (nome, idade, nick, id_conta, cidade_estado, whatsapp, funcao,
        patente_atual, experiencia_competitiva, experiencia_descricao,
        tempo_disponivel, horario_disponivel, status, staff_note)
     values (${db.nome}, ${db.idade}, ${db.nick}, ${db.id_conta}, ${db.cidade_estado},
             ${db.whatsapp}, ${db.funcao}, ${db.patente_atual}, ${db.experiencia_competitiva},
             ${db.experiencia_descricao}, ${db.tempo_disponivel}, ${db.horario_disponivel},
             ${db.status}, ${db.staff_note})
     returning *
  `;
  const row = rows[0];
  if (!row) throw new Error("Falha ao inserir candidato (sem linha retornada)");
  return dbToCandidate(row);
}

/** Atualiza status e/ou nota de staff de um candidato. */
export async function updateCandidate(
  id: string,
  updates: Partial<Pick<DbCandidate, "status" | "staff_note">>,
): Promise<void> {
  const sql = await requireSql();
  await sql`update candidatos
    set status = ${updates.status ?? "pendente"},
        staff_note = ${updates.staff_note ?? ""}
    where id = ${id}`;
}

/** Exclui um candidato. */
export async function deleteCandidate(id: string): Promise<void> {
  const sql = await requireSql();
  await sql`delete from candidatos where id = ${id}`;
}

// ─── Membros ─────────────────────────────────────────────────────────────────

/** Lista todos os membros, mais antigos primeiro. */
export async function listMembers(): Promise<GuildMember[]> {
  const sql = await requireSql();
  const rows = await sql<DbMember>`select * from membros order by created_at asc`;
  return rows.map(dbToMember);
}

/** Cria ou atualiza a ficha de um membro (upsert por id). */
export async function upsertMember(m: GuildMember): Promise<void> {
  const sql = await requireSql();
  const db = memberToDb(m);
  await sql`
    insert into membros
      (id, nick, nome, id_conta, whatsapp, cargo, funcao, patente, line_id,
       status, entrou_em, nota)
    values (${db.id}, ${db.nick}, ${db.nome}, ${db.id_conta}, ${db.whatsapp},
            ${db.cargo}, ${db.funcao}, ${db.patente}, ${db.line_id},
            ${db.status}, ${db.entrou_em}, ${db.nota})
    on conflict (id) do update set
      nick = excluded.nick,
      nome = excluded.nome,
      id_conta = excluded.id_conta,
      whatsapp = excluded.whatsapp,
      cargo = excluded.cargo,
      funcao = excluded.funcao,
      patente = excluded.patente,
      line_id = excluded.line_id,
      status = excluded.status,
      entrou_em = excluded.entrou_em,
      nota = excluded.nota
  `;
}

/** Exclui um membro. */
export async function deleteMember(id: string): Promise<void> {
  const sql = await requireSql();
  await sql`delete from membros where id = ${id}`;
}

// ─── Lines ───────────────────────────────────────────────────────────────────

/** Lista todas as lines, mais antigas primeiro. */
export async function listLines(): Promise<GuildLine[]> {
  const sql = await requireSql();
  const rows = await sql<DbLine>`select * from lines order by created_at asc`;
  return rows.map(dbToLine);
}

/** Cria ou atualiza uma line (upsert por id). */
export async function upsertLine(l: GuildLine): Promise<void> {
  const sql = await requireSql();
  const db = lineToDb(l);
  await sql`
    insert into lines
      (id, nome, tag, status, horario_treino, capitao_nick, slots)
    values (${db.id}, ${db.nome}, ${db.tag}, ${db.status}, ${db.horario_treino},
            ${db.capitao_nick}, ${JSON.stringify(db.slots)}::jsonb)
    on conflict (id) do update set
      nome = excluded.nome,
      tag = excluded.tag,
      status = excluded.status,
      horario_treino = excluded.horario_treino,
      capitao_nick = excluded.capitao_nick,
      slots = excluded.slots
  `;
}

/** Exclui uma line. */
export async function deleteLine(id: string): Promise<void> {
  const sql = await requireSql();
  await sql`delete from lines where id = ${id}`;
}

// ─── Advertências ────────────────────────────────────────────────────────────

/** Lista todas as advertências, mais recentes primeiro. */
export async function listWarnings(): Promise<GuildWarning[]> {
  const sql = await requireSql();
  const rows = await sql<DbWarning>`select * from advertencias order by created_at desc`;
  return rows.map(dbToWarning);
}

/** Cria ou atualiza uma advertência (upsert por id). */
export async function upsertWarning(w: GuildWarning): Promise<void> {
  const sql = await requireSql();
  const db = warningToDb(w);
  await sql`
    insert into advertencias
      (id, member_id, member_nick, member_id_conta, motivo, descricao, grau,
       pontos, data, aplicada_por, status, data_revogacao, motivo_revogacao)
    values (${db.id}, ${db.member_id}, ${db.member_nick}, ${db.member_id_conta},
            ${db.motivo}, ${db.descricao}, ${db.grau}, ${db.pontos}, ${db.data},
            ${db.aplicada_por}, ${db.status}, ${db.data_revogacao}, ${db.motivo_revogacao})
    on conflict (id) do update set
      member_id = excluded.member_id,
      member_nick = excluded.member_nick,
      member_id_conta = excluded.member_id_conta,
      motivo = excluded.motivo,
      descricao = excluded.descricao,
      grau = excluded.grau,
      pontos = excluded.pontos,
      data = excluded.data,
      aplicada_por = excluded.aplicada_por,
      status = excluded.status,
      data_revogacao = excluded.data_revogacao,
      motivo_revogacao = excluded.motivo_revogacao
  `;
}

/** Exclui uma advertência. */
export async function deleteWarning(id: string): Promise<void> {
  const sql = await requireSql();
  await sql`delete from advertencias where id = ${id}`;
}

export type { CandidateRecord };
