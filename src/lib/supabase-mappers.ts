/**
 * Conversões puras entre as linhas do Supabase (snake_case) e os objetos da
 * aplicação (camelCase). Sem rede, sem `@supabase/supabase-js`: pode ser
 * importado tanto pelo cliente quanto pelo servidor (os servidores usam as
 * mesmas formas, então o painel recebe exatamente o mesmo shape de sempre).
 */
import type { RecruitmentValues } from "@/lib/recruitment";
import type {
  GuildMember,
  GuildLine,
  GuildCargo,
  GuildLineSlot,
  GuildWarning,
  WarningGrau,
  WarningStatus,
} from "@/lib/guild";

export interface DbCandidate {
  id: string;
  created_at?: string;
  nome: string;
  idade: string;
  nick: string;
  id_conta: string;
  cidade_estado: string;
  whatsapp: string;
  funcao: string;
  patente_atual: string;
  experiencia_competitiva: string;
  experiencia_descricao: string;
  tempo_disponivel: string;
  horario_disponivel: string;
  status: "pendente" | "aprovado" | "recusado";
  staff_note: string;
}

export type CandidateRecord = RecruitmentValues & {
  id: string;
  submittedAt?: string;
  status?: "pendente" | "aprovado" | "recusado";
  staffNote?: string;
};

export interface DbMember {
  id: string;
  nick: string;
  nome: string;
  id_conta: string;
  whatsapp: string;
  cargo: string;
  funcao: string;
  patente: string;
  line_id: string | null;
  status: "ativo" | "inativo";
  entrou_em: string | null;
  nota: string | null;
  created_at?: string;
}

export interface DbLine {
  id: string;
  nome: string;
  tag: string;
  status: "completa" | "buscando_rush" | "buscando_suporte" | "em_treino";
  horario_treino: string;
  capitao_nick: string | null;
  slots: GuildLineSlot[];
  created_at?: string;
}

export interface DbWarning {
  id: string;
  member_id: string;
  member_nick: string;
  member_id_conta: string | null;
  motivo: string;
  descricao: string | null;
  grau: WarningGrau;
  pontos: number;
  data: string;
  aplicada_por: string;
  status: WarningStatus;
  data_revogacao: string | null;
  motivo_revogacao: string | null;
  created_at?: string;
}

export function dbToCandidate(db: DbCandidate): CandidateRecord {
  return {
    id: db.id,
    nome: db.nome,
    idade: db.idade,
    nick: db.nick,
    idConta: db.id_conta,
    cidadeEstado: db.cidade_estado,
    whatsapp: db.whatsapp,
    funcao: db.funcao,
    patenteAtual: db.patente_atual,
    experienciaCompetitiva: db.experiencia_competitiva,
    experienciaDescricao: db.experiencia_descricao || "",
    tempoDisponivel: db.tempo_disponivel,
    horarioDisponivel: db.horario_disponivel,
    status: db.status,
    staffNote: db.staff_note || "",
    submittedAt: db.created_at
      ? new Date(db.created_at).toLocaleDateString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "Recente",
  };
}

export function dbToMember(db: DbMember): GuildMember {
  let idade: string | undefined = undefined;
  if (db.nota) {
    const match = db.nota.match(/Idade:\s*(\d{1,2})/i);
    if (match) {
      idade = match[1];
    }
  }

  return {
    id: db.id,
    nick: db.nick || "Membra",
    nome: db.nome || "",
    idade,
    idConta: db.id_conta || "",
    whatsapp: db.whatsapp || "",
    cargo: (db.cargo || "titular") as GuildCargo,
    funcao: db.funcao || "rush",
    patente: db.patente || "diamente_mestre",
    lineId: db.line_id || undefined,
    status: db.status || "ativo",
    entrouEm: db.entrou_em || undefined,
    nota: db.nota || undefined,
  };
}

export function memberToDb(m: GuildMember): DbMember {
  let finalNota = m.nota || null;
  if (m.idade) {
    const idadeText = `Idade: ${m.idade}`;
    if (!finalNota) {
      finalNota = idadeText;
    } else if (!finalNota.includes("Idade:")) {
      finalNota = `${idadeText} • ${finalNota}`;
    }
  }

  return {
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
    nota: finalNota,
  };
}

export function dbToLine(db: DbLine): GuildLine {
  return {
    id: db.id,
    nome: db.nome,
    tag: db.tag,
    status: db.status,
    horarioTreino: db.horario_treino,
    capitaoNick: db.capitao_nick || undefined,
    slots: Array.isArray(db.slots) ? db.slots : [],
  };
}

export function lineToDb(l: GuildLine): DbLine {
  return {
    id: l.id,
    nome: l.nome,
    tag: l.tag,
    status: l.status,
    horario_treino: l.horarioTreino,
    capitao_nick: l.capitaoNick || null,
    slots: l.slots,
  };
}

export function dbToWarning(db: DbWarning): GuildWarning {
  return {
    id: db.id,
    memberId: db.member_id,
    memberNick: db.member_nick,
    memberIdConta: db.member_id_conta || undefined,
    motivo: db.motivo,
    descricao: db.descricao || undefined,
    grau: db.grau,
    pontos: db.pontos,
    data: db.data,
    aplicadaPor: db.aplicada_por,
    status: db.status,
    dataRevogacao: db.data_revogacao || undefined,
    motivoRevogacao: db.motivo_revogacao || undefined,
  };
}

export function warningToDb(w: GuildWarning): DbWarning {
  return {
    id: w.id,
    member_id: w.memberId,
    member_nick: w.memberNick,
    member_id_conta: w.memberIdConta || null,
    motivo: w.motivo,
    descricao: w.descricao || null,
    grau: w.grau,
    pontos: w.pontos,
    data: w.data,
    aplicada_por: w.aplicadaPor,
    status: w.status,
    data_revogacao: w.dataRevogacao || null,
    motivo_revogacao: w.motivoRevogacao || null,
  };
}

/** Row shape usado ao inserir uma candidatura pelo formulário público. */
export function candidateToDb(values: RecruitmentValues): Omit<DbCandidate, "id" | "created_at"> {
  return {
    nome: values.nome,
    idade: values.idade,
    nick: values.nick,
    id_conta: values.idConta,
    cidade_estado: values.cidadeEstado,
    whatsapp: values.whatsapp,
    funcao: values.funcao,
    patente_atual: values.patenteAtual,
    experiencia_competitiva: values.experienciaCompetitiva,
    experiencia_descricao: values.experienciaDescricao || "",
    tempo_disponivel: values.tempoDisponivel,
    horario_disponivel: values.horarioDisponivel,
    status: "pendente",
    staff_note: "",
  };
}
