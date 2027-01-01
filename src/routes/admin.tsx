import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Copy,
  Crown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatCard } from "@/components/ui/stat-card";
import { formatWhatsAppUrl, maskPhone, maskPlayerId } from "@/lib/masks";
import {
  displayValue,
  FUNCOES,
  GUILD_MARK,
  GUILD_NAME,
  HORAS_DISPONIBILIDADE,
  PATENTES_LATAM,
  SIM_NAO,
  type RecruitmentValues,
} from "@/lib/recruitment";
import {
  isSoundMuted,
  playApproveSound,
  playClickSound,
  playDenySound,
  playSuccessSound,
  toggleSound,
} from "@/lib/sound";
// Todas as operações do painel saem do navegador e vão para o servidor
// (`@/lib/admin/api`): a sessão é validada server-side antes de tocar no
// Supabase, e o navegador não carrega mais código de administração nem depende
// de uma chave pública. Os nomes abaixo mantêm os antigos para o corpo do
// componente, mas a implementação é um `createServerFn`.
import {
  adminDeleteCandidate as deleteCandidateSupabase,
  adminDeleteLine as deleteLineSupabase,
  adminDeleteMember as deleteMemberSupabase,
  adminDeleteWarning as deleteWarningSupabase,
  adminInsertCandidate as insertCandidateSupabase,
  adminListCandidates as fetchCandidatesSupabase,
  adminListLines as fetchLinesSupabase,
  adminListMembers as fetchMembersSupabase,
  adminListWarnings as fetchWarningsSupabase,
  adminUpsertLine as upsertLineSupabase,
  adminUpsertMember as upsertMemberSupabase,
  adminUpsertWarning as upsertWarningSupabase,
  adminUpdateCandidate as updateCandidateSupabase,
} from "@/lib/admin/api";
import {
  adminLogin,
  adminLogout,
  adminRotateKey,
  adminSession,
  adminSupabaseStatus,
} from "@/lib/admin/api";
import { needsBearerToken, setAdminToken } from "@/lib/admin/session-token";
import { MembrosView, MemberModal, PasteMemberModal, LinkMemberModal } from "@/components/admin-members";
import { RotateKeyModal } from "@/components/admin-rotate-key-modal";
import { LinesView, AddLineModal, PasteLineModal } from "@/components/admin-lines";
import {
  AdvertenciasView,
  AddWarningModal,
  RevokeWarningModal,
} from "@/components/admin-advertencias";
import { ConfirmDeleteModal } from "@/components/confirm-delete-modal";
import { useModalA11y } from "@/lib/use-modal-a11y";
import { parseDateTimestamp } from "@/lib/utils";
import {
  type GuildMember,
  type GuildCargo,
  type GuildLine,
  type GuildWarning,
  loadMembers,
  saveMembers,
  loadLines,
  saveLines,
  loadWarnings,
  saveWarnings,
} from "@/lib/guild";

export const Route = createFileRoute("/admin")({ component: AdminPage });

// ─── Types ───────────────────────────────────────────────────────────────────

type StoredCandidate = RecruitmentValues & {
  id: string;
  submittedAt?: string;
  status?: "pendente" | "aprovado" | "recusado";
  staffNote?: string;
};

type FilterStatus = "todos" | "pendente" | "aprovado" | "recusado";
type ActiveSection = "candidaturas" | "lines" | "membros" | "advertencias";



// ─── Constants ────────────────────────────────────────────────────────────────

// A senha do painel NUNCA fica no cliente: o servidor compara e assina a
// sessão (cookie HttpOnly + bearer para o preview em iframe). O bloqueio de
// tentativas também é server-side — os valores chegam na resposta do login.
const STORAGE_KEY = "latam-admin-candidates";
/** Intervalo do polling de atualização (o Realtime do navegador saiu: a RLS
 *  não deixa o anon ler as tabelas do painel, então a sincronização é via
 *  servidor, polling simples). */
const CLOUD_POLL_MS = 20_000;

// Migração única das advertências que existiam só no navegador (antes da
// tabela do Supabase) para a nuvem. O flag evita que elas "voltem" a cada load.
const WARNINGS_MERGE_FLAG = "latam-warnings-merged-v1";
const legacyWarningIds = new Set<string>();

/**
 * Mantém as advertências antigas (locais) visíveis enquanto os upserts não
 * confirmam na nuvem. Some sozinho assim que o Supabase devolve os registros —
 * e não ressuscita nada que já tenha sido apagado, porque o localStorage é a
 * fonte: sem linha local, não há o que reenviar.
 */
function mergeLegacyWarnings(cloud: GuildWarning[]): GuildWarning[] {
  if (legacyWarningIds.size === 0) return cloud;
  const cloudIds = new Set(cloud.map((w) => w.id));
  const stillMissing = new Set([...legacyWarningIds].filter((id) => !cloudIds.has(id)));
  if (stillMissing.size === 0) return cloud;
  const rescued = loadWarnings().filter((w) => stillMissing.has(w.id));
  return rescued.length > 0 ? [...rescued, ...cloud] : cloud;
}

const DEMO: StoredCandidate[] = [];

// ─── Color Maps ───────────────────────────────────────────────────────────────

const FUNCAO_COLORS: Record<string, string> = {
  rush: "text-red-400 bg-red-500/10 border border-red-500/20",
  suporte: "text-cyan-400 bg-cyan-500/10 border border-cyan-500/20",
  fuzileiro: "text-purple-400 bg-purple-500/10 border border-purple-500/20",
  granadeiro: "text-amber-400 bg-amber-500/10 border border-amber-500/20",
  full_gas: "text-emerald-400 bg-emerald-500/10 border border-emerald-500/20",
  cura: "text-green-400 bg-green-500/10 border border-green-500/20",
  flexivel: "text-blue-400 bg-blue-500/10 border border-blue-500/20",
};

const PATENTE_COLORS: Record<string, string> = {
  elite: "text-amber-300",
  diamente_mestre: "text-rose-400",
  platina_diamente: "text-cyan-400",
  ouro_platina: "text-yellow-400",
  outra: "text-slate-400",
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function labelOf(
  options: readonly { value: string; label: string }[],
  value: string,
): string {
  return options.find((o) => o.value === value)?.label ?? value;
}

function formatFicha(c: StoredCandidate): string {
  return [
    `*${GUILD_NAME}${GUILD_MARK} — Candidatura*`,
    "",
    `*Nick:* ${c.nick}`,
    `*Nome:* ${c.nome}, ${c.idade} anos`,
    `*Cidade:* ${c.cidadeEstado}`,
    `*WhatsApp:* ${c.whatsapp}`,
    `*ID da conta:* ${c.idConta}`,
    "",
    `*Função:* ${labelOf(FUNCOES, c.funcao)}`,
    `*Patente:* ${labelOf(PATENTES_LATAM, c.patenteAtual)}`,
    `*Exp. Competitiva:* ${labelOf(SIM_NAO, c.experienciaCompetitiva)}`,
    c.experienciaDescricao ? `*Histórico:* ${c.experienciaDescricao}` : "",
    "",
    `*Disponibilidade:* ${labelOf(HORAS_DISPONIBILIDADE, c.tempoDisponivel)}`,
    `*Horário:* ${c.horarioDisponivel}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function loadCandidates(): StoredCandidate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredCandidate[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCandidates(list: StoredCandidate[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

// ─── WA Message Templates ─────────────────────────────────────────────────────

function getWaTemplates(nick: string) {
  return [
    {
      id: "convocacao",
      icon: "⚔️",
      label: "Convocação para Teste de Line-up",
      preview: `Opa ${nick}! Vi sua candidatura na LATAM 友 e quero te convocar para um teste de line-up. Vamos marcar? ⚔️`,
      approvesPlayer: false,
    },
    {
      id: "entrevista",
      icon: "🎙️",
      label: "Entrevista & Alinhamento",
      preview: `Salve ${nick}! Tô de olho na sua ficha. Bora trocar uma ideia rápida antes do teste? 🎙️`,
      approvesPlayer: false,
    },
    {
      id: "aprovacao",
      icon: "🏆",
      label: "Aprovação Oficial",
      preview: `${nick}, você foi aprovado(a) oficialmente na guilda LATAM 友! Seja bem-vindo(a) ao time. 🏆🔥`,
      approvesPlayer: true,
    },
  ];
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StatusBadge({ status }: { status?: StoredCandidate["status"] }) {
  if (status === "aprovado")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-400">
        <span className="size-1.5 rounded-full bg-emerald-400" />
        Aprovado p/ Teste
      </span>
    );
  if (status === "recusado")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/30 bg-red-500/10 px-2.5 py-0.5 text-xs font-medium text-red-400">
        <span className="size-1.5 rounded-full bg-red-400" />
        Recusado
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-400">
      <span className="size-1.5 animate-pulse rounded-full bg-amber-400" />
      Em Análise
    </span>
  );
}

// ─── Whatsapp Modal ───────────────────────────────────────────────────────────

function WhatsAppModal({
  candidate,
  onClose,
  onApprove,
}: {
  candidate: StoredCandidate;
  onClose: () => void;
  onApprove: () => void;
}) {
  const modalRef = useModalA11y<HTMLDivElement>(onClose, { label: "Escolher Mensagem" });
  const templates = getWaTemplates(candidate.nick);
  return (
    <motion.div
      ref={modalRef}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      {/* Backdrop */}
      <motion.div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        className="panel-raised relative z-10 w-full max-w-lg p-6"
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 8 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
      >
        <div className="mb-5 flex items-start justify-between">
          <div>
            <p className="text-xs uppercase tracking-widest text-accent">
              Whatsapp
            </p>
            <h3 className="font-display text-2xl text-silver">
              Escolher Mensagem
            </h3>
            <p className="text-sm text-subtle">
              Jogador:{" "}
              <span className="font-mono text-foreground">{candidate.nick}</span>
            </p>
          </div>
          <button
            aria-label="Fechar"
            onClick={onClose}
            className="rounded-lg p-1.5 text-subtle transition-colors hover:bg-white/5 hover:text-foreground"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3">
          {templates.map((tpl) => {
            const url = formatWhatsAppUrl(candidate.whatsapp, tpl.preview);
            return (
              <a
                key={tpl.id}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (tpl.approvesPlayer) {
                    playApproveSound();
                    onApprove();
                  } else {
                    playClickSound();
                  }
                  onClose();
                }}
                className="group flex items-start gap-4 surface-card surface-card-hover p-4 hover:border-accent/30"
              >
                <span className="text-2xl">{tpl.icon}</span>
                <div className="flex-1 min-w-0">
                  <p className="mb-1 text-sm font-semibold text-silver group-hover:text-accent transition-colors">
                    {tpl.label}
                  </p>
                  <p className="text-xs text-subtle leading-relaxed line-clamp-2">
                    {tpl.preview}
                  </p>
                </div>
                <ExternalLink
                  size={14}
                  className="mt-0.5 shrink-0 text-subtle group-hover:text-accent transition-colors"
                />
              </a>
            );
          })}
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Add Player Modal ─────────────────────────────────────────────────────────

function parseFichaText(raw: string) {
  const clean = raw
    .replace(/[*~#`]/g, "")
    .replace(/(^|\s)_+([^_]+)_+([\s:]|$)/g, "$1$2$3");

  const lines = clean.split("\n").map((l) => l.trim()).filter(Boolean);

  let nick = "";
  let idConta = "";
  let nome = "";
  let idade = "18";
  let whatsapp = "";
  let cidadeEstado = "Brasil";
  let funcao = "rush";
  let patenteAtual = "diamente_mestre";
  let tempoDisponivel = "2-4h";
  let horarioDisponivel = "";
  let experienciaDescricao = "";

  for (const line of lines) {
    const normalizedLine = line.replace(/^_+/, "").replace(/^([a-zA-Z\s]+)_+:/, "$1:");
    const lower = normalizedLine.toLowerCase();

    if (lower.startsWith("nick:") || lower.startsWith("nickname:") || lower.startsWith("nick ")) {
      nick = line.split(/:(.+)/)[1]?.trim() || line.slice(4).trim();
    } else if (lower.startsWith("nome:") || lower.startsWith("nome ")) {
      const val = (line.split(/:(.+)/)[1] || line.slice(4)).trim();
      const matchAge = val.match(
        /^(.*?)(?:[,\-\/\(\[\{]\s*|\s+)(\d{1,2})\s*(?:anos?|a)?(?:\s*[\)\]\}])?$/i
      );
      if (matchAge && Number(matchAge[2]) >= 8 && Number(matchAge[2]) <= 80) {
        nome = matchAge[1].trim();
        if (matchAge[2]) idade = matchAge[2];
      } else {
        nome = val;
      }
    } else if (
      lower.startsWith("idade:") ||
      lower.startsWith("idade") ||
      lower.startsWith("anos:") ||
      lower.startsWith("age:") ||
      /^\b(\d{1,2})\s*(?:anos?|a|yo|yr)\b/i.test(lower) ||
      /^\b(?:tenho\s+)?(\d{1,2})\s*anos\b/i.test(lower)
    ) {
      const match = lower.match(/\b(\d{1,2})\b/);
      if (match && Number(match[1]) >= 8 && Number(match[1]) <= 80) {
        idade = match[1];
      }
    } else if (lower.startsWith("cidade:") || lower.startsWith("cidade/estado:")) {
      cidadeEstado = line.split(/:(.+)/)[1]?.trim() || "";
    } else if (
      lower.startsWith("whatsapp:") ||
      lower.startsWith("whats:") ||
      lower.startsWith("zap:") ||
      lower.startsWith("telefone:") ||
      lower.startsWith("tel:")
    ) {
      whatsapp = line.split(/:(.+)/)[1]?.trim() || "";
    } else if (
      lower.startsWith("id:") ||
      lower.startsWith("id da conta:") ||
      lower.startsWith("id free fire:") ||
      lower.startsWith("uid:") ||
      lower.startsWith("id ff:")
    ) {
      idConta = line.split(/:(.+)/)[1]?.replace(/\D/g, "") || "";
    } else if (
      lower.startsWith("função:") ||
      lower.startsWith("funcao:") ||
      lower.startsWith("funçao:")
    ) {
      const fVal = lower.split(/:(.+)/)[1]?.trim() || "";
      if (fVal.includes("suporte")) funcao = "suporte";
      else if (fVal.includes("fuzil")) funcao = "fuzileiro";
      else if (fVal.includes("granad")) funcao = "granadeiro";
      else if (fVal.includes("gas") || fVal.includes("gás")) funcao = "full_gas";
      else if (fVal.includes("cura")) funcao = "cura";
      else if (fVal.includes("flex")) funcao = "flexivel";
      else funcao = "rush";
    } else if (lower.startsWith("patente:")) {
      const pVal = lower.split(/:(.+)/)[1]?.trim() || "";
      if (pVal.includes("elite")) patenteAtual = "elite";
      else if (pVal.includes("platina") && pVal.includes("diamante")) patenteAtual = "platina_diamente";
      else if (pVal.includes("ouro")) patenteAtual = "ouro_platina";
      else if (pVal.includes("platina")) patenteAtual = "platina_diamente";
      else if (pVal.includes("mestre") || pVal.includes("diamante")) patenteAtual = "diamente_mestre";
      else patenteAtual = "diamente_mestre";
    } else if (lower.startsWith("horário:") || lower.startsWith("horario:")) {
      horarioDisponivel = line.split(/:(.+)/)[1]?.trim() || "";
    } else if (lower.startsWith("disponibilidade:") || lower.startsWith("tempo:")) {
      const tVal = lower.split(/:(.+)/)[1]?.trim() || "";
      if (tVal.includes("4")) tempoDisponivel = "4+h";
      else if (tVal.includes("2")) tempoDisponivel = "2-4h";
      else tempoDisponivel = "1-2h";
    } else if (lower.startsWith("histórico:") || lower.startsWith("historico:")) {
      experienciaDescricao = line.split(/:(.+)/)[1]?.trim() || "";
    }
  }

  // Fallbacks regex
  if (!idConta) {
    const idMatch = clean.match(/\b(\d{7,12})\b/);
    if (idMatch) idConta = idMatch[1];
  }
  if (!idade || idade === "18") {
    const ageMatch =
      clean.match(/\b(\d{1,2})\s*(?:anos?|a|yo|yr|de\s+idade)\b/i) ||
      clean.match(/(?:idade|age)[:\s\-]+(\d{1,2})\b/i);
    if (ageMatch && Number(ageMatch[1]) >= 8 && Number(ageMatch[1]) <= 80) {
      idade = ageMatch[1];
    }
  }
  if (!whatsapp) {
    const zapMatch = clean.match(/(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?9?\d{4}[-\s]?\d{4}/);
    if (zapMatch) whatsapp = zapMatch[0];
  }
  if (!nick) {
    const firstNonHeader = lines.find(
      (l) => !l.toLowerCase().includes("latam") && !l.toLowerCase().includes("candidatura")
    );
    if (firstNonHeader) {
      nick = firstNonHeader.slice(0, 24);
    }
  }

  return {
    nick: nick || "Recruta",
    idConta: idConta || String(Date.now()).slice(-8),
    nome: nome || nick || "Recruta",
    idade,
    cidadeEstado,
    whatsapp: whatsapp || "(11) 99999-9999",
    funcao,
    patenteAtual,
    tempoDisponivel,
    horarioDisponivel: horarioDisponivel || "A combinar",
    experienciaCompetitiva: experienciaDescricao ? "sim" : "nao",
    experienciaDescricao,
  };
}

function AddPlayerModal({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (c: StoredCandidate) => void;
}) {
  const modalRef = useModalA11y<HTMLDivElement>(onClose, { label: "Colar Ficha Completa" });
  const [pastedText, setPastedText] = useState("");
  const parsed = pastedText.trim() ? parseFichaText(pastedText) : null;

  async function handlePasteFromClipboard() {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText && clipText.trim()) {
        setPastedText(clipText);
        toast.success("Texto colado da área de transferência!");
      } else {
        toast.error("A área de transferência está vazia.");
      }
    } catch {
      toast.info("Pressione Ctrl+V no campo para colar.");
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pastedText.trim()) {
      toast.error("Cole o texto da ficha antes de adicionar.");
      return;
    }
    const data = parseFichaText(pastedText);
    const candidate: StoredCandidate = {
      id: `cand-${Date.now()}`,
      nick: data.nick,
      idConta: data.idConta,
      nome: data.nome,
      whatsapp: data.whatsapp,
      funcao: data.funcao,
      patenteAtual: data.patenteAtual,
      idade: data.idade,
      cidadeEstado: data.cidadeEstado,
      experienciaCompetitiva: data.experienciaCompetitiva,
      experienciaDescricao: data.experienciaDescricao,
      tempoDisponivel: data.tempoDisponivel,
      horarioDisponivel: data.horarioDisponivel,
      submittedAt: new Date().toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }),
      status: "pendente",
      staffNote: "Importado via Colar Ficha",
    };
    playApproveSound();
    onAdd(candidate);
    toast.success(`${candidate.nick} adicionado à lista.`);
    onClose();
  }

  return (
    <motion.div
      ref={modalRef}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        className="absolute inset-0 bg-black/75 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        className="panel-raised relative z-10 w-full max-w-lg p-6"
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 8 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <p className="text-xs uppercase tracking-widest text-accent">
              Candidatos
            </p>
            <h3 className="font-display text-2xl text-silver flex items-center gap-2">
              📋 Colar Ficha Completa
            </h3>
            <p className="text-xs text-subtle mt-1">
              Cole o texto enviado pelo jogador (WhatsApp, Discord ou Instagram). O sistema extrai todos os dados na hora!
            </p>
          </div>
          <button
            aria-label="Fechar"
            onClick={onClose}
            className="rounded-lg p-1.5 text-subtle transition-colors hover:bg-white/5 hover:text-foreground"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handlePasteFromClipboard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent/30 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-accent/20 cursor-pointer"
            >
              <ClipboardPaste size={14} />
              Colar da Área de Transferência
            </button>
          </div>

          <div className="relative">
            <textarea
              className="surface-inset w-full p-3 text-sm text-foreground placeholder:text-subtle focus:outline-none resize-none font-mono text-xs"
              rows={8}
              placeholder={`Cole aqui o texto ou ficha inteira do jogador...\n\nExemplo:\nNick: LUK4S_FF\nNome: Lucas Souza\nWhatsApp: (11) 98844-2211\nID da conta: 189420392\nFunção: Rush\nPatente: Mestre`}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              autoFocus
            />
          </div>

          {parsed && (
            <div className="rounded-xl border border-accent/20 bg-accent/5 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-accent">
                <span className="flex items-center gap-1.5">
                  <Sparkles size={13} />
                  Dados Identificados
                </span>
                <span className="text-[11px] text-emerald-400">✓ Pronto para adicionar</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg bg-black/40 px-2.5 py-1.5 border border-white/5">
                  <span className="text-subtle block text-[10px] uppercase">Nick</span>
                  <span className="font-semibold text-silver truncate block">{parsed.nick}</span>
                </div>
                <div className="rounded-lg bg-black/40 px-2.5 py-1.5 border border-white/5">
                  <span className="text-subtle block text-[10px] uppercase">ID</span>
                  <span className="font-mono text-accent truncate block">{parsed.idConta}</span>
                </div>
                <div className="rounded-lg bg-black/40 px-2.5 py-1.5 border border-white/5">
                  <span className="text-subtle block text-[10px] uppercase">WhatsApp</span>
                  <span className="text-silver truncate block">{parsed.whatsapp}</span>
                </div>
                <div className="rounded-lg bg-black/40 px-2.5 py-1.5 border border-white/5">
                  <span className="text-subtle block text-[10px] uppercase">Função</span>
                  <span className="text-silver capitalize truncate block">{parsed.funcao}</span>
                </div>
                <div className="rounded-lg bg-black/40 px-2.5 py-1.5 border border-white/5">
                  <span className="text-subtle block text-[10px] uppercase">Patente</span>
                  <span className="text-silver capitalize truncate block">{labelOf(PATENTES_LATAM, parsed.patenteAtual)}</span>
                </div>
                <div className="rounded-lg bg-black/40 px-2.5 py-1.5 border border-white/5">
                  <span className="text-subtle block text-[10px] uppercase">Nome</span>
                  <span className="text-silver truncate block">{parsed.nome}</span>
                </div>
              </div>
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              className="flex-1 border border-white/10"
              onClick={onClose}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="flex-1 gap-2"
              disabled={!pastedText.trim()}
            >
              <UserPlus size={15} />
              Adicionar Jogador
            </Button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}


// ─── Candidate Card ───────────────────────────────────────────────────────────

function CandidateCard({
  candidate,
  isMember,
  onStatusChange,
  onDelete,
  onNoteChange,
  onWaClick,
  onPromote,
  onDirectAddMember,
}: {
  candidate: StoredCandidate;
  isMember?: boolean;
  onStatusChange: (id: string, status: StoredCandidate["status"]) => void;
  onDelete: (candidate: StoredCandidate) => void;
  onNoteChange: (id: string, note: string) => void;
  onWaClick: (c: StoredCandidate) => void;
  onPromote?: (c: StoredCandidate) => void;
  onDirectAddMember?: (c: StoredCandidate) => void;
}) {
  const [editingNote, setEditingNote] = useState(false);
  const [noteText, setNoteText] = useState(candidate.staffNote ?? "");
  const [copied, setCopied] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editingNote) noteRef.current?.focus();
  }, [editingNote]);

  function copyId() {
    void navigator.clipboard.writeText(candidate.idConta);
    setCopied(true);
    toast.info("ID copiado!");
    setTimeout(() => setCopied(false), 2000);
  }

  function copyFicha() {
    playClickSound();
    void navigator.clipboard.writeText(formatFicha(candidate));
    toast.success("Ficha copiada!");
  }

  function saveNote() {
    onNoteChange(candidate.id, noteText);
    setEditingNote(false);
    toast.success("Nota salva.");
  }

  const funcaoColor =
    FUNCAO_COLORS[candidate.funcao] ??
    "text-slate-400 bg-slate-500/10 border border-slate-500/20";
  const patenteColor = PATENTE_COLORS[candidate.patenteAtual] ?? "text-slate-400";

  return (
    <div className="surface-card surface-card-hover p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        {/* ── Left ── */}
        <div className="flex-1 min-w-0">
          {/* Header row */}
          <div className="mb-3 flex flex-wrap items-start gap-3">
            {/* Avatar + Name */}
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent/10 border border-accent/20">
                <Users size={16} className="text-accent" />
              </div>
              <div>
                <p className="font-display text-xl leading-none text-silver">
                  {candidate.nick}
                </p>
                <p className="mt-0.5 text-xs text-subtle">
                  {candidate.nome || "—"}
                  {candidate.idade ? `, ${candidate.idade} anos` : ""}
                </p>
              </div>
            </div>
            <StatusBadge status={candidate.status} />
          </div>

          {/* Meta */}
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-subtle">
            {candidate.cidadeEstado && (
              <span>{candidate.cidadeEstado}</span>
            )}
            {candidate.cidadeEstado && candidate.submittedAt && (
              <span className="text-white/20">·</span>
            )}
            {candidate.submittedAt && <span>{candidate.submittedAt}</span>}
          </div>

          {/* Chips */}
          <div className="flex flex-wrap gap-1.5 mb-3">
            {candidate.funcao && (
              <span
                className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${funcaoColor}`}
              >
                {labelOf(FUNCOES, candidate.funcao)}
              </span>
            )}
            {candidate.patenteAtual && (
              <span
                className={`inline-flex items-center rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-xs font-medium ${patenteColor}`}
              >
                {labelOf(PATENTES_LATAM, candidate.patenteAtual)}
              </span>
            )}
            {candidate.idConta && (
              <button
                onClick={copyId}
                className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-xs text-subtle transition-colors hover:border-accent/30 hover:text-accent"
              >
                {copied ? (
                  <span className="text-emerald-400">Copiado!</span>
                ) : (
                  <>
                    {candidate.idConta}
                    <Copy size={10} />
                  </>
                )}
              </button>
            )}
            {candidate.horarioDisponivel && (
              <span className="inline-flex items-center rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-xs text-subtle">
                {candidate.horarioDisponivel}
              </span>
            )}
          </div>

          {/* Historical Experience */}
          {candidate.experienciaCompetitiva === "sim" &&
            candidate.experienciaDescricao && (
              <div className="surface-inset mb-3 px-3 py-2.5">
                <p className="mb-1 text-[10px] uppercase tracking-widest text-accent">
                  Histórico Competitivo
                </p>
                <p className="text-xs text-muted leading-relaxed">
                  {candidate.experienciaDescricao}
                </p>
              </div>
            )}

          {/* Staff Note */}
          {editingNote ? (
            <div className="space-y-2">
              <textarea
                ref={noteRef}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                rows={2}
                className="w-full resize-none rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-xs text-foreground placeholder:text-subtle focus:outline-none"
                placeholder="Nota interna do staff..."
              />
              <div className="flex gap-2">
                <button
                  onClick={saveNote}
                  className="rounded-md bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground"
                >
                  Salvar
                </button>
                <button
                  onClick={() => {
                    setEditingNote(false);
                    setNoteText(candidate.staffNote ?? "");
                  }}
                  className="rounded-md border border-white/10 px-3 py-1 text-xs text-subtle hover:text-foreground"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : candidate.staffNote ? (
            <div
              className="cursor-pointer rounded-lg border border-accent/15 bg-accent/5 px-3 py-2.5 transition-all hover:border-accent/25"
              onClick={() => setEditingNote(true)}
            >
              <p className="mb-1 text-[10px] uppercase tracking-widest text-accent">
                Nota Staff
              </p>
              <p className="text-xs text-silver leading-relaxed">
                {candidate.staffNote}
              </p>
            </div>
          ) : (
            <button
              onClick={() => setEditingNote(true)}
              className="text-xs text-subtle underline-offset-2 hover:text-accent hover:underline transition-colors"
            >
              + Nota Staff
            </button>
          )}
        </div>

        {/* ── Right ── */}
        <div className="flex shrink-0 flex-row flex-wrap gap-2 sm:flex-col sm:items-stretch">
          {isMember ? (
            <Button
              className="gap-2 border border-emerald-500/30 bg-emerald-500/10 py-2 text-sm text-emerald-400 hover:bg-emerald-500/20 rounded-xl cursor-pointer transition-all shadow-sm"
              variant="ghost"
              onClick={() => {
                playClickSound();
                onPromote?.(candidate);
              }}
              title="Jogador já está no Roster Oficial de Membros. Clique para gerenciar cargo/line."
            >
              <UserCheck size={14} />
              Membro Oficial
            </Button>
          ) : (
            <Button
              className="gap-2 border border-accent/40 bg-accent/15 py-2 text-sm text-accent hover:bg-accent/25 rounded-xl cursor-pointer transition-all shadow-sm"
              variant="ghost"
              onClick={() => {
                playClickSound();
                if (onDirectAddMember) {
                  onDirectAddMember(candidate);
                } else if (onPromote) {
                  onPromote(candidate);
                }
              }}
              title="Adicionar automaticamente à lista oficial de membros"
            >
              <UserPlus size={14} />
              Adicionar a Membro
            </Button>
          )}
          <Button
            className="gap-2 border border-emerald-500/30 bg-emerald-500/10 py-2 text-sm text-emerald-400 hover:bg-emerald-500/20 rounded-xl cursor-pointer transition-all shadow-sm"
            variant="ghost"
            onClick={() => onWaClick(candidate)}
          >
            <MessageCircle size={14} />
            Chamar no Zap
          </Button>
          <Button
            variant="ghost"
            className="surface-btn gap-2 rounded-xl py-2 text-sm text-subtle hover:text-foreground cursor-pointer"
            onClick={copyFicha}
          >
            <Copy size={14} />
            Copiar Ficha
          </Button>

          {/* Status Actions */}
          <div className="surface-inset flex items-center justify-between gap-1 px-2 py-1.5">
            <button
              title="Aprovar"
              onClick={() => {
                playApproveSound();
                onStatusChange(candidate.id, "aprovado");
              }}
              className={`rounded-lg p-1.5 min-h-10 min-w-10 transition-colors cursor-pointer lg:min-h-0 lg:min-w-0 ${
                candidate.status === "aprovado"
                  ? "text-emerald-400 bg-emerald-500/15"
                  : "text-subtle hover:text-emerald-400 hover:bg-white/5"
              }`}
            >
              <CheckCircle2 size={15} />
            </button>
            <button
              title="Em Análise"
              onClick={() => {
                playClickSound();
                onStatusChange(candidate.id, "pendente");
              }}
              className={`rounded-lg p-1.5 min-h-10 min-w-10 transition-colors cursor-pointer lg:min-h-0 lg:min-w-0 ${
                candidate.status === "pendente"
                  ? "text-amber-400 bg-amber-500/15"
                  : "text-subtle hover:text-amber-400 hover:bg-white/5"
              }`}
            >
              <Clock size={15} />
            </button>
            <button
              title="Recusar"
              onClick={() => {
                playDenySound();
                onStatusChange(candidate.id, "recusado");
              }}
              className={`rounded-lg p-1.5 min-h-10 min-w-10 transition-colors cursor-pointer lg:min-h-0 lg:min-w-0 ${
                candidate.status === "recusado"
                  ? "text-red-400 bg-red-500/15"
                  : "text-subtle hover:text-red-400 hover:bg-white/5"
              }`}
            >
              <XCircle size={15} />
            </button>
            <span className="h-3 w-px bg-white/10" />
            <button
              title="Excluir Candidatura"
              onClick={() => {
                playClickSound();
                onDelete(candidate);
              }}
              className="rounded-lg p-1.5 text-subtle transition-colors hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Login Screen ─────────────────────────────────────────────────────────────

function LoginScreen({ onLogin }: { onLogin: () => void }) {
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [locked, setLocked] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [shaking, setShaking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Cyber grid background
  const gridStyle: React.CSSProperties = {
    backgroundImage: `
      linear-gradient(rgba(0,180,255,0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgba(0,180,255,0.04) 1px, transparent 1px)
    `,
    backgroundSize: "48px 48px",
  };

  function startLockout(seconds: number) {
    setLocked(true);
    setCountdown(seconds);
    timerRef.current = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          clearInterval(timerRef.current!);
          setLocked(false);
          setAttempts(0);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  }

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (locked || submitting) return;

    // A senha vai para o servidor, que compara com a chave do painel (que o
    // cliente nunca vê) e decide se a sessão é válida.
    setSubmitting(true);
    try {
      const result = await adminLogin({ data: { password } });
      if (result.ok) {
        playSuccessSound();
        // Preview em iframe: cookies particionados não chegam ao servidor, então
        // guardamos o token assinado que o servidor devolve (deploy: só o
        // cookie HttpOnly, que o navegador guarda sozinho).
        if (needsBearerToken()) setAdminToken(result.token);
        setPassword("");
        onLogin();
        toast.success("Acesso autorizado. Bem-vindo ao Painel.");
      } else {
        playDenySound();
        setPassword("");
        setShaking(true);
        setTimeout(() => setShaking(false), 500);
        setAttempts(Math.max(0, result.attemptsLeft));
        if (result.locked) {
          startLockout(result.retryAfterSeconds);
        }
        toast.error(result.message);
      }
    } catch (err) {
      console.error("[Admin] Falha no login:", err);
      playDenySound();
      toast.error("Não foi possível autenticar. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="min-h-screen page-bg flex flex-col"
      style={gridStyle}
    >
      {/* Header */}
      <header className="topbar-3d flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2">
          <img src="/latam-mark.webp" alt={`${GUILD_NAME}${GUILD_MARK}`} className="h-7 w-auto" />
          <span className="font-display text-xl text-silver">
            {GUILD_NAME}{" "}
            <span className="text-accent">{GUILD_MARK}</span>
          </span>
        </div>
        <Link
          to="/"
          className="flex items-center gap-1.5 text-sm text-subtle transition-colors hover:text-foreground"
        >
          ← Voltar ao Site
        </Link>
      </header>

      {/* Center */}
      <div className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="w-full max-w-sm">
          {/* Logo glow */}
          <div className="mb-8 flex justify-center">
            <div className="relative">
              <div
                className="absolute inset-0 rounded-full blur-2xl"
                style={{ background: "radial-gradient(circle, rgba(0,180,255,0.35) 0%, transparent 70%)" }}
              />
              <img
                src="/latam-mark.webp"
                alt={`${GUILD_NAME}${GUILD_MARK}`}
                className="relative h-20 w-auto drop-shadow-lg"
              />
            </div>
          </div>

          {/* Labels */}
          <div className="mb-6 text-center">
            <p className="mb-2 text-xs uppercase tracking-widest text-accent">
              Acesso Restrito
            </p>
            <h1 className="font-display text-4xl text-silver leading-none mb-2">
              Painel da Liderança
            </h1>
            <p className="text-sm text-subtle leading-relaxed">
              Acesso exclusivo para líderes e recrutadores da guilda{" "}
              <span className="text-foreground">
                {GUILD_NAME} {GUILD_MARK}
              </span>
              .
            </p>
          </div>

          {/* Form */}
          <motion.form
            onSubmit={handleSubmit}
            animate={shaking ? { x: [0, -8, 8, -6, 6, -3, 3, 0] } : { x: 0 }}
            transition={{ duration: 0.5, ease: "easeInOut" }}
            className="panel-raised space-y-4 p-5"
          >
            {/* Password field */}
            <div className="relative">
              <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle">
                <KeyRound size={15} />
              </div>
              <input
                type={showPw ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={locked}
                placeholder="••••••••••"
                className="surface-inset w-full py-3 pl-10 pr-10 text-sm text-foreground placeholder:text-subtle focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-subtle transition-colors hover:text-foreground"
                tabIndex={-1}
              >
                {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            {/* Lockout countdown */}
            {locked && (
              <div className="surface-inset border-red-500/25 px-4 py-3 text-center">
                <p className="text-xs text-red-400">
                  Acesso bloqueado. Aguarde{" "}
                  <span className="font-mono font-bold">{countdown}s</span>
                </p>
              </div>
            )}

            {/* Submit */}
            <Button
              type="submit"
              className="w-full gap-2"
              disabled={locked || submitting || !password}
            >
              <ShieldCheck size={15} />
              {submitting ? "Verificando…" : "Entrar no Painel"}
            </Button>
          </motion.form>

          {/* Footer note */}
          <div className="mt-6 flex items-center justify-center gap-2 text-xs text-subtle">
            <Lock size={11} />
            <span>Sistema seguro · Acesso monitorado</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

function Dashboard({
  onLogout,
  onUnauthorized,
}: {
  onLogout: () => void;
  onUnauthorized: () => void;
}) {
  const [activeSection, setActiveSection] = useState<ActiveSection>("candidaturas");
  const [candidates, setCandidates] = useState<StoredCandidate[]>(loadCandidates);
  const [members, setMembers] = useState<GuildMember[]>(() => loadMembers());
  const [lines, setLines] = useState<GuildLine[]>(() => loadLines());
  const [warnings, setWarnings] = useState<GuildWarning[]>(() => loadWarnings());
  const [showLinkMemberModal, setShowLinkMemberModal] = useState(false);
  const [showAddWarningModal, setShowAddWarningModal] = useState(false);
  const [initialWarnNick, setInitialWarnNick] = useState<string | undefined>(undefined);
  const [warningToRevoke, setWarningToRevoke] = useState<GuildWarning | null>(null);
  const [showPasteLineModal, setShowPasteLineModal] = useState(false);
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("todos");
  const [search, setSearch] = useState("");
  const [funcaoFilter, setFuncaoFilter] = useState("");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "nick">("newest");
  const [muted, setMuted] = useState(isSoundMuted);
  const [waCandidate, setWaCandidate] = useState<StoredCandidate | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showPasteMemberModal, setShowPasteMemberModal] = useState(false);
  const [candidateToDelete, setCandidateToDelete] = useState<StoredCandidate | null>(null);
  const [memberModal, setMemberModal] = useState<{
    isOpen: boolean;
    initialData?: GuildMember | null;
  }>({ isOpen: false });
  const [lineModal, setLineModal] = useState<{
    isOpen: boolean;
    initialData?: GuildLine | null;
  }>({ isOpen: false });

  // Conectividade Supabase **do servidor** e chave do painel.
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudSource, setCloudSource] = useState("");
  const [rotatedKey, setRotatedKey] = useState<string | null>(null);

  // ─── Cloud (Supabase via servidor) ─────────────────────────────────────────
  //
  // O navegador NÃO acessa o Supabase diretamente: as políticas RLS
  // (supabase/rls.sql) negam o anon nas tabelas do painel, e a sessão do
  // administrador é validada server-side antes de cada operação. A sincronização
  // entre dispositivos saiu do Realtime (que dependia de leitura pública das
  // tabelas) e virou polling pelo servidor.
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** Advertências + migração única das que existiam só no navegador. */
  const loadWarningsFromCloud = useCallback(async () => {
    const data = await fetchWarningsSupabase();
    if (!data) return;

    let localOnly: GuildWarning[] = [];
    try {
      if (localStorage.getItem(WARNINGS_MERGE_FLAG) !== "1") {
        const cloudIds = new Set(data.map((w) => w.id));
        localOnly = loadWarnings().filter((w) => !cloudIds.has(w.id));
      }
    } catch (err) {
      console.warn("[Admin] Migração de advertências locais falhou:", err);
    }

    if (localOnly.length === 0) {
      setWarnings(mergeLegacyWarnings(data));
      return;
    }

    localOnly.forEach((w) => legacyWarningIds.add(w.id));
    setWarnings([...localOnly, ...data]);

    void Promise.allSettled(localOnly.map((w) => upsertWarningSupabase({ data: w }))).then(
      async () => {
        // Só marca como migrado depois de confirmar que a nuvem recebeu tudo.
        const confirm = await fetchWarningsSupabase();
        if (!confirm) return;
        const ids = new Set(confirm.map((w) => w.id));
        if (!localOnly.every((w) => ids.has(w.id))) return;
        try {
          localStorage.setItem(WARNINGS_MERGE_FLAG, "1");
        } catch (err) {
          console.warn("[Admin] Não deu pra salvar o flag da migração:", err);
        }
        legacyWarningIds.clear();
        setWarnings(confirm);
      },
    );
  }, []);

  /** Carrega as quatro listas do Supabase (via servidor) em paralelo. */
  const loadCloudData = useCallback(async () => {
    const results = await Promise.allSettled([
      fetchCandidatesSupabase().then((data) => setCandidates(data)),
      fetchMembersSupabase().then((data) => data && setMembers(data)),
      fetchLinesSupabase().then((data) => data && setLines(data)),
      loadWarningsFromCloud(),
    ]);
    for (const result of results) {
      if (result.status === "rejected") {
        const status = (result.reason as { status?: number } | undefined)?.status;
        if (status === 401) {
          // Sessão expirada/removida no servidor: volta para a tela de login.
          onUnauthorized();
          return;
        }
        console.warn("[Admin] Falha ao carregar do Supabase:", result.reason);
      }
    }
  }, [loadWarningsFromCloud, onUnauthorized]);

  // Status da conectividade Supabase **do servidor** (não da chave anon do
  // cliente, que por si só não dá acesso às tabelas do painel).
  useEffect(() => {
    let cancelled = false;
    adminSupabaseStatus()
      .then((status) => {
        if (cancelled) return;
        setCloudReady(status.configured);
        setCloudSource(status.source);
      })
      .catch(() => {
        if (!cancelled) setCloudReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Carga inicial + polling periódico (substitui o Realtime do navegador).
  useEffect(() => {
    if (!cloudReady) return;
    void loadCloudData();
    const id = setInterval(() => {
      if (mountedRef.current) void loadCloudData();
    }, CLOUD_POLL_MS);
    return () => clearInterval(id);
  }, [cloudReady, loadCloudData]);

  // Persist on change (backup local)
  useEffect(() => saveCandidates(candidates), [candidates]);
  useEffect(() => saveMembers(members), [members]);
  useEffect(() => saveLines(lines), [lines]);
  useEffect(() => saveWarnings(warnings), [warnings]);


  function addCandidateToMembers(
    c: StoredCandidate,
    customCargo?: GuildCargo,
    lineId?: string,
  ): GuildMember {
    const existing = members.find(
      (m) =>
        m.idConta === c.idConta ||
        (m.nick && c.nick && m.nick.trim().toLowerCase() === c.nick.trim().toLowerCase()),
    );

    if (existing) {
      return existing;
    }

    const newMember: GuildMember = {
      id: `mem-${c.id || Date.now()}`,
      nick: c.nick,
      nome: c.nome || c.nick,
      idade: c.idade || undefined,
      idConta: c.idConta,
      whatsapp: c.whatsapp,
      cargo: customCargo || "membro",
      funcao: c.funcao || "rush",
      patente: c.patenteAtual || "diamente_mestre",
      lineId: lineId || undefined,
      status: "ativo",
      entrouEm: new Date().toLocaleDateString("pt-BR", {
        month: "2-digit",
        year: "numeric",
      }),
      nota: c.staffNote || "Aprovado via recrutamento",
    };

    setMembers((prev) => [newMember, ...prev]);
    if (cloudReady) {
      upsertMemberSupabase({ data: newMember }).catch((e) =>
        console.warn("Erro ao salvar membro no Supabase:", e),
      );
    }
    return newMember;
  }

  function updateStatus(id: string, status: StoredCandidate["status"]) {
    const candidate = candidates.find((c) => c.id === id);
    setCandidates((prev) =>
      prev.map((c) => (c.id === id ? { ...c, status } : c)),
    );
    if (cloudReady) {
      updateCandidateSupabase({ data: { id, status } }).catch((e) =>
        console.error("Erro ao atualizar Supabase:", e),
      );
    }
    if (status === "aprovado") {
      playApproveSound();
      if (candidate) {
        addCandidateToMembers(candidate);
        toast.success(`${candidate.nick} aprovado e adicionado aos Membros!`);
      } else {
        toast.success("Candidato aprovado p/ teste.");
      }
    } else if (status === "recusado") {
      toast.error("Candidato recusado.");
      playDenySound();
    } else {
      toast.info("Status atualizado para Em Análise.");
      playClickSound();
    }
  }

  function handleDirectAddMember(c: StoredCandidate) {
    playApproveSound();
    if (c.status !== "aprovado") {
      updateStatus(c.id, "aprovado");
    } else {
      addCandidateToMembers(c);
      toast.success(`${c.nick} adicionado aos Membros!`);
    }
  }

  function deleteCandidate(id: string) {
    setCandidates((prev) => prev.filter((c) => c.id !== id));
    if (cloudReady) {
      deleteCandidateSupabase({ data: { id } }).catch((e) =>
        console.error("Erro ao deletar Supabase:", e),
      );
    }
    toast.success("Candidato removido.");
  }

  function updateNote(id: string, note: string) {
    setCandidates((prev) =>
      prev.map((c) => (c.id === id ? { ...c, staffNote: note } : c)),
    );
    if (cloudReady) {
      updateCandidateSupabase({ data: { id, staffNote: note } }).catch((e) =>
        console.error("Erro ao salvar nota Supabase:", e),
      );
    }
  }

  function addCandidate(c: StoredCandidate) {
    setCandidates((prev) => [c, ...prev]);
    if (cloudReady) {
      insertCandidateSupabase({ data: c }).catch((e) =>
        console.error("Erro ao salvar Supabase:", e),
      );
    }
  }

  function approveViaWa(id: string) {
    updateStatus(id, "aprovado");
  }

  function exportCsv() {
    playClickSound();
    const header = "Nick,Nome,Idade,Cidade,WhatsApp,ID,Função,Patente,Horário,Status,Data";
    const rows = candidates.map((c) =>
      [
        c.nick,
        c.nome,
        c.idade,
        c.cidadeEstado,
        c.whatsapp,
        c.idConta,
        labelOf(FUNCOES, c.funcao),
        labelOf(PATENTES_LATAM, c.patenteAtual),
        c.horarioDisponivel,
        c.status ?? "pendente",
        c.submittedAt ?? "",
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
    );
    const csv = [header, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `latam-candidatos-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Exportação concluída.");
  }

  // ─── Sessão / chave ─────────────────────────────────────────────────────────

  /** Encerra a sessão no servidor (apaga o cookie HttpOnly) e limpa o token. */
  async function handleLogout() {
    playClickSound();
    try {
      await adminLogout();
    } catch (err) {
      console.warn("[Admin] Falha ao encerrar a sessão no servidor:", err);
    }
    setAdminToken(null);
    onLogout();
    toast.info("Sessão encerrada.");
  }

  /** Reemitir a chave do painel (invalida as sessões abertas). */
  async function handleRotateKey() {
    try {
      const result = await adminRotateKey();
      setRotatedKey(result.key);
      toast.success("Chave do painel reemitida — as sessões abertas foram invalidadas.");
    } catch (err) {
      console.error("[Admin] Falha ao rodar a chave:", err);
      toast.error("Não foi possível reemitir a chave. Tente novamente.");
    }
  }

  // Member Handlers
  function handleAddMember() {
    playClickSound();
    setMemberModal({ isOpen: true, initialData: null });
  }

  function handleEditMember(m: GuildMember) {
    playClickSound();
    setMemberModal({ isOpen: true, initialData: m });
  }

  function handleDeleteMember(id: string) {
    playDenySound();
    setMembers((prev) => prev.filter((m) => m.id !== id));
    if (cloudReady) {
      deleteMemberSupabase({ data: { id } }).catch((e) =>
        console.warn("Erro ao deletar membro no Supabase:", e)
      );
    }
    // Clear from line slots
    setLines((prev) =>
      prev.map((line) => {
        const hasSlot = line.slots.some((s) => s.jogadorId === id);
        if (!hasSlot) return line;
        const updated = {
          ...line,
          slots: line.slots.map((s) =>
            s.jogadorId === id
              ? { ...s, jogadorNick: "", jogadorId: undefined, jogadorIdConta: undefined }
              : s,
          ),
        };
        if (cloudReady) {
          upsertLineSupabase({ data: updated }).catch(() => {});
        }
        return updated;
      }),
    );
    toast.success("Membro removido do roster.");
  }

  function handleSaveMember(saved: GuildMember) {
    setMembers((prev) => {
      const exists = prev.some((m) => m.id === saved.id);
      if (exists) {
        return prev.map((m) => (m.id === saved.id ? saved : m));
      }
      return [saved, ...prev];
    });
    if (cloudReady) {
      upsertMemberSupabase({ data: saved }).catch((e) =>
        console.warn("Erro ao salvar membro no Supabase:", e)
      );
    }
    setMemberModal({ isOpen: false });
  }

  function handlePromoteCandidate(c: StoredCandidate) {
    playClickSound();
    const existing = members.find(
      (m) =>
        m.idConta === c.idConta ||
        (m.nick && c.nick && m.nick.trim().toLowerCase() === c.nick.trim().toLowerCase()),
    );

    setMemberModal({
      isOpen: true,
      initialData: existing
        ? existing
        : {
            id: `mem-${c.id || Date.now()}`,
            nick: c.nick,
            nome: c.nome || "",
            idade: c.idade || "",
            idConta: c.idConta,
            whatsapp: c.whatsapp,
            cargo: "membro",
            funcao: c.funcao || "rush",
            patente: c.patenteAtual || "diamente_mestre",
            status: "ativo",
            entrouEm: "Recém-Aprovado",
            nota: c.staffNote || "Promovido via recrutamento",
          },
    });
  }

  // Line Handlers
  function handleAddLine() {
    playClickSound();
    setLineModal({ isOpen: true, initialData: null });
  }

  function handleEditLine(l: GuildLine) {
    playClickSound();
    setLineModal({ isOpen: true, initialData: l });
  }

  function handleDeleteLine(lineId: string) {
    playDenySound();
    setLines((prev) => prev.filter((l) => l.id !== lineId));
    if (cloudReady) {
      deleteLineSupabase({ data: { id: lineId } }).catch((e) =>
        console.warn("Erro ao deletar line no Supabase:", e)
      );
    }
    toast.success("Line excluída com sucesso.");
  }

  function handleSaveLine(saved: GuildLine) {
    setLines((prev) => {
      const exists = prev.some((l) => l.id === saved.id);
      if (exists) {
        return prev.map((l) => (l.id === saved.id ? saved : l));
      }
      return [...prev, saved];
    });
    if (cloudReady) {
      upsertLineSupabase({ data: saved }).catch((e) =>
        console.warn("Erro ao salvar line no Supabase:", e)
      );
    }
    setLineModal({ isOpen: false });
  }

  function handleAssignSlot(
    lineId: string,
    slotNumber: number,
    playerNick: string,
    idConta?: string,
    memberId?: string,
  ) {
    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        const updated = {
          ...line,
          slots: line.slots.map((s) => {
            if (s.slotNumber !== slotNumber) return s;
            return {
              ...s,
              jogadorNick: playerNick,
              jogadorIdConta: idConta || s.jogadorIdConta,
              jogadorId: memberId || s.jogadorId,
            };
          }),
        };
        if (cloudReady) {
          upsertLineSupabase({ data: updated }).catch(() => {});
        }
        return updated;
      }),
    );
  }

  function handleClearSlot(lineId: string, slotNumber: number) {
    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        const updated = {
          ...line,
          slots: line.slots.map((s) => {
            if (s.slotNumber !== slotNumber) return s;
            return {
              ...s,
              jogadorNick: "",
              jogadorId: undefined,
              jogadorIdConta: undefined,
            };
          }),
        };
        if (cloudReady) {
          upsertLineSupabase({ data: updated }).catch(() => {});
        }
        return updated;
      }),
    );
    toast.info("Vaga desescalada.");
  }

  // ─── Warning Handlers ───────────────────────────────────────────────────────

  function handleSaveWarning(w: GuildWarning) {
    setWarnings((prev) => {
      const exists = prev.some((item) => item.id === w.id);
      if (exists) {
        return prev.map((item) => (item.id === w.id ? w : item));
      }
      return [w, ...prev];
    });
    if (cloudReady) {
      upsertWarningSupabase({ data: w }).catch((e) =>
        console.warn("Erro ao salvar advertência no Supabase:", e)
      );
    }
  }

  function handleRevokeWarningConfirm(justificativa: string) {
    if (!warningToRevoke) return;
    const updated: GuildWarning = {
      ...warningToRevoke,
      status: "revogada",
      dataRevogacao: new Date().toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
      motivoRevogacao: justificativa,
    };
    playApproveSound();
    setWarnings((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
    if (cloudReady) {
      upsertWarningSupabase({ data: updated }).catch(() => {});
    }
    toast.success(`Advertência de ${updated.memberNick} revogada!`);
    setWarningToRevoke(null);
  }

  function handleDeleteWarning(id: string) {
    setWarnings((prev) => prev.filter((w) => w.id !== id));
    if (cloudReady) {
      deleteWarningSupabase({ data: { id } }).catch((e) =>
        console.warn("Erro ao excluir advertência no Supabase:", e)
      );
    }
    toast.success("Registro de advertência excluído.");
  }

  // Stats
  const activeWarningsCount = warnings.filter((w) => w.status === "ativa").length;

  const total = candidates.length;
  const emAnalise = candidates.filter((c) => c.status === "pendente").length;
  const aprovados = candidates.filter((c) => c.status === "aprovado").length;
  const recusados = candidates.filter((c) => c.status === "recusado").length;

  // Filter + sort
  const filtered = candidates
    .filter((c) => {
      if (filterStatus !== "todos" && c.status !== filterStatus) return false;
      if (funcaoFilter && c.funcao !== funcaoFilter) return false;
      if (search) {
        const q = search.toLowerCase();
        return (
          c.nick.toLowerCase().includes(q) ||
          c.nome.toLowerCase().includes(q) ||
          c.cidadeEstado.toLowerCase().includes(q) ||
          c.idConta.includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === "nick") return a.nick.localeCompare(b.nick);
      const timeA = parseDateTimestamp(a.submittedAt, a.id);
      const timeB = parseDateTimestamp(b.submittedAt, b.id);
      if (sortBy === "oldest") {
        if (timeA !== timeB) return timeA - timeB;
        return (a.id ?? "").localeCompare(b.id ?? "");
      }
      // "newest" (padrão): candidatos mais recentes sempre no topo!
      if (timeA !== timeB) return timeB - timeA;
      return (b.id ?? "").localeCompare(a.id ?? "");
    });

  const tabs: { value: FilterStatus; label: string; count: number }[] = [
    { value: "todos", label: "Todos", count: total },
    { value: "pendente", label: "Pendentes", count: emAnalise },
    { value: "aprovado", label: "Aprovados", count: aprovados },
    { value: "recusado", label: "Recusados", count: recusados },
  ];

  const selectClass =
    "surface-inset px-3.5 py-2 text-xs font-medium text-foreground focus:outline-none cursor-pointer hover:border-white/20";

  return (
    <div className="min-h-screen page-bg">
      {/* ── Topbar ── */}
      <header className="topbar-3d sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
          {/* Logo & Navigation Tabs */}
          <Link to="/" className="group order-1 flex min-h-11 min-w-11 shrink-0 items-center gap-2 lg:min-h-0 lg:min-w-0">
              <img
                src="/latam-mark.webp"
                alt={`${GUILD_NAME}${GUILD_MARK}`}
                className="h-7 w-auto transition-transform group-hover:scale-105"
              />
              <span className="font-display text-xl text-silver hidden sm:block">
                {GUILD_NAME} <span className="text-accent">{GUILD_MARK}</span>
              </span>
            </Link>

            {/* Nav Section Tabs */}
            <div className="surface-inset tab-strip order-3 flex w-full items-center gap-1 overflow-x-auto p-1 lg:order-2 lg:mr-auto lg:w-auto lg:overflow-visible">
              <button
                onClick={() => {
                  playClickSound();
                  setActiveSection("candidaturas");
                }}
                className={`flex items-center gap-1.5 min-h-11 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-all lg:min-h-0 ${
                  activeSection === "candidaturas"
                    ? "tab-3d-active text-accent border border-accent/30"
                    : "text-subtle hover:text-foreground"
                }`}
              >
                <FileText size={13} />
                <span className="hidden md:inline">Candidaturas</span>
                <span className="md:hidden">Inscritos</span>
                <span className="rounded-full bg-white/10 px-1.5 py-0.2 text-[10px]">
                  {candidates.length}
                </span>
              </button>

              <button
                onClick={() => {
                  playClickSound();
                  setActiveSection("lines");
                }}
                className={`flex items-center gap-1.5 min-h-11 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-all lg:min-h-0 ${
                  activeSection === "lines"
                    ? "tab-3d-active text-accent border border-accent/30"
                    : "text-subtle hover:text-foreground"
                }`}
              >
                <Swords size={13} />
                <span>Lines</span>
                <span className="rounded-full bg-white/10 px-1.5 py-0.2 text-[10px]">
                  {lines.length}
                </span>
              </button>

              <button
                onClick={() => {
                  playClickSound();
                  setActiveSection("membros");
                }}
                className={`flex items-center gap-1.5 min-h-11 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-all lg:min-h-0 ${
                  activeSection === "membros"
                    ? "tab-3d-active text-accent border border-accent/30"
                    : "text-subtle hover:text-foreground"
                }`}
              >
                <Users size={13} />
                <span>Membros</span>
                <span className="rounded-full bg-white/10 px-1.5 py-0.2 text-[10px]">
                  {members.length}
                </span>
              </button>

              <button
                onClick={() => {
                  playClickSound();
                  setActiveSection("advertencias");
                }}
                className={`flex items-center gap-1.5 min-h-11 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-all lg:min-h-0 ${
                  activeSection === "advertencias"
                    ? "tab-3d-active text-red-400 border border-red-500/30"
                    : "text-subtle hover:text-foreground"
                }`}
              >
                <AlertTriangle size={13} />
                <span className="hidden sm:inline">Advertências</span>
                <span className="sm:hidden">Adv</span>
                {activeWarningsCount > 0 ? (
                  <span className="rounded-full bg-red-500/20 text-red-400 border border-red-500/30 px-1.5 py-0.2 text-[10px] font-bold">
                    {activeWarningsCount}
                  </span>
                ) : (
                  <span className="rounded-full bg-white/10 px-1.5 py-0.2 text-[10px]">
                    0
                  </span>
                )}
              </button>
            </div>

          {/* Right actions */}
          <div className="order-2 flex shrink-0 items-center gap-2 lg:order-3">
            {/* Botão Global de Gerar Link pra Membro */}
            <button
              onClick={() => {
                playClickSound();
                setShowLinkMemberModal(true);
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-cyan-400/60 bg-cyan-500/15 hover:bg-cyan-500/25 px-3 py-1.5 text-xs font-bold text-cyan-300 shadow-[0_0_15px_rgba(0,180,255,0.25)] transition-all cursor-pointer lg:min-h-0"
              title="Gerar link para membros preencherem seus dados"
            >
              <Link2 size={14} className="text-cyan-400" />
              <span className="hidden md:inline">Gerar Link pra Membro</span>
              <span className="md:hidden">Gerar Link</span>
            </button>

            {/* Sound toggle */}
            <button
              onClick={() => {
                const m = toggleSound();
                setMuted(m);
              }}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl p-2 text-subtle transition-colors hover:bg-white/5 hover:text-foreground cursor-pointer lg:min-h-0 lg:min-w-0"
              title={muted ? "Ativar som" : "Silenciar"}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>

            {/* Rotate panel key */}
            <button
              onClick={() => {
                playClickSound();
                void handleRotateKey();
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-subtle transition-colors hover:bg-white/5 hover:text-foreground cursor-pointer lg:min-h-0"
              title="Reemitir a chave do painel (invalida as sessões abertas)"
            >
              <KeyRound size={14} />
              <span className="hidden sm:inline">Rodar Chave</span>
            </button>

            {/* Logout */}
            <button
              onClick={() => {
                void handleLogout();
              }}
              className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-subtle transition-colors hover:bg-white/5 hover:text-foreground cursor-pointer lg:min-h-0 lg:min-w-0"
              aria-label="Sair"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        {/* ── Section: Candidaturas ── */}
        {activeSection === "candidaturas" && (
          <>
            {/* Header with Supabase indicator */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-widest text-accent font-semibold">
                  Recrutamento Aberto
                </p>
                <h1 className="font-display text-3xl text-silver">
                  Candidaturas Free Fire
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {cloudReady ? (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-400"
                    title={`Supabase acessível pelo servidor via ${cloudSource}`}
                  >
                    <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
                    Supabase Nuvem Ativo
                  </span>
                ) : (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-400"
                    title={
                      "O servidor não conseguiu acessar o Supabase. Para a nuvem funcionar, " +
                      "configure SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (recomendado) ou " +
                      "SUPABASE_ANON_KEY no ambiente do servidor — a chave anon sozinha " +
                      "não dá acesso às tabelas do painel (RLS)."
                    }
                  >
                    <span className="size-1.5 rounded-full bg-amber-400" />
                    Modo Local (Sem Nuvem)
                  </span>
                )}
              </div>
            </div>

            {/* ── Stat Cards ── */}
            <div className="depth-scene grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StatCard label="Total Inscritos" icon={Users} value={total} />

              <StatCard
                label="Em Análise"
                icon={Clock}
                value={emAnalise}
                accent="amber"
              />

              <StatCard
                label="Aprovados p/ Teste"
                icon={Trophy}
                value={aprovados}
                accent="emerald"
              />
            </div>

            {/* ── Search + Filters ── */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Search */}
              <div className="relative flex-1 min-w-48">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle"
                />
                <input
                  type="text"
                  placeholder="Buscar por nick, nome ou cidade..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="surface-inset w-full py-2 pl-8 pr-8 text-xs text-foreground placeholder:text-subtle focus:outline-none"
                />
                {search && (
                  <button
                    aria-label="Limpar busca"
                    onClick={() => setSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-subtle hover:text-foreground cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {/* Status tabs */}
              <div className="surface-inset tab-strip flex max-w-full items-center gap-1 overflow-x-auto p-1">
                {tabs.map((tab) => (
                  <button
                    key={tab.value}
                    onClick={() => {
                      playClickSound();
                      setFilterStatus(tab.value);
                    }}
                    className={`flex items-center gap-1.5 min-h-11 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-all lg:min-h-0 cursor-pointer ${
                      filterStatus === tab.value
                        ? "bg-accent text-accent-foreground shadow-sm"
                        : "text-subtle hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        filterStatus === tab.value
                          ? "bg-accent-foreground/20 text-accent-foreground"
                          : "bg-white/8 text-subtle"
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>

              {/* Function filter */}
              <select
                value={funcaoFilter}
                onChange={(e) => {
                  playClickSound();
                  setFuncaoFilter(e.target.value);
                }}
                className={selectClass}
              >
                <option value="">Todas as funções</option>
                {FUNCOES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>

              {/* Sort */}
              <select
                value={sortBy}
                onChange={(e) => {
                  playClickSound();
                  setSortBy(e.target.value as typeof sortBy);
                }}
                className={selectClass}
              >
                <option value="newest">Mais recentes</option>
                <option value="oldest">Mais antigos</option>
                <option value="nick">Nick (A-Z)</option>
              </select>

              {/* Export CSV Button */}
              <button
                onClick={exportCsv}
                className="surface-btn inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl p-2 text-subtle hover:text-foreground cursor-pointer shrink-0 lg:min-h-0 lg:min-w-0"
                title="Exportar CSV"
              >
                <Download size={15} />
              </button>

              {/* Colar Ficha Button */}
              <button
                onClick={() => {
                  playClickSound();
                  setShowAddModal(true);
                }}
                className="surface-btn inline-flex min-h-11 items-center gap-1.5 rounded-xl border-accent/30 px-3.5 py-2 text-xs font-semibold text-accent hover:border-accent/50 cursor-pointer shrink-0 lg:min-h-0"
              >
                <ClipboardPaste size={14} />
                <span>Colar Ficha</span>
              </button>
            </div>

            {/* ── Candidate List ── */}
            <div className="space-y-3">
              {filtered.length === 0 ? (
                <div className="py-20 text-center">
                  <Users size={32} className="mx-auto mb-4 text-subtle/40" />
                  <p className="text-subtle">Nenhum candidato encontrado.</p>
                </div>
              ) : (
                filtered.map((c) => {
                  const isMember = members.some(
                    (m) =>
                      m.idConta === c.idConta ||
                      (m.nick && c.nick && m.nick.trim().toLowerCase() === c.nick.trim().toLowerCase()),
                  );
                  return (
                    <CandidateCard
                      key={c.id}
                      candidate={c}
                      isMember={isMember}
                      onStatusChange={updateStatus}
                      onDelete={(cand) => setCandidateToDelete(cand)}
                      onNoteChange={updateNote}
                      onWaClick={(cand) => {
                        playClickSound();
                        setWaCandidate(cand);
                      }}
                      onPromote={handlePromoteCandidate}
                      onDirectAddMember={handleDirectAddMember}
                    />
                  );
                })
              )}
            </div>
          </>
        )}

        {/* ── Section: Lines ── */}
        {activeSection === "lines" && (
          <LinesView
            lines={lines}
            members={members}
            candidates={candidates}
            onAddLine={handleAddLine}
            onPasteLine={() => {
              playClickSound();
              setShowPasteLineModal(true);
            }}
            onEditLine={handleEditLine}
            onDeleteLine={handleDeleteLine}
            onAssignSlot={handleAssignSlot}
            onClearSlot={handleClearSlot}
          />
        )}

        {/* ── Section: Membros ── */}
        {activeSection === "membros" && (
          <MembrosView
            members={members}
            lines={lines}
            warnings={warnings}
            onAddMember={handleAddMember}
            onPasteMember={() => {
              playClickSound();
              setShowPasteMemberModal(true);
            }}
            onEditMember={handleEditMember}
            onDeleteMember={handleDeleteMember}
            onWarnMember={(m) => {
              setInitialWarnNick(m.nick);
              setShowAddWarningModal(true);
            }}
          />
        )}

        {/* ── Section: Advertências ── */}
        {activeSection === "advertencias" && (
          <AdvertenciasView
            warnings={warnings}
            members={members}
            onAddWarning={() => {
              setInitialWarnNick(undefined);
              setShowAddWarningModal(true);
            }}
            onRevokeWarning={(w) => setWarningToRevoke(w)}
            onDeleteWarning={handleDeleteWarning}
          />
        )}
      </main>

      {/* ── Modals ── */}
      <AnimatePresence>
        {waCandidate && (
          <WhatsAppModal
            key="wa-modal"
            candidate={waCandidate}
            onClose={() => setWaCandidate(null)}
            onApprove={() => approveViaWa(waCandidate.id)}
          />
        )}
        {showAddModal && (
          <AddPlayerModal
            key="add-modal"
            onClose={() => setShowAddModal(false)}
            onAdd={addCandidate}
          />
        )}
        {showLinkMemberModal && (
          <LinkMemberModal
            key="link-member-modal"
            onClose={() => setShowLinkMemberModal(false)}
            lines={lines}
          />
        )}
        {showPasteMemberModal && (
          <PasteMemberModal
            key="paste-member-modal"
            lines={lines}
            onClose={() => setShowPasteMemberModal(false)}
            onAdd={handleSaveMember}
          />
        )}
        {showPasteLineModal && (
          <PasteLineModal
            key="paste-line-modal"
            onClose={() => setShowPasteLineModal(false)}
            onAdd={handleSaveLine}
          />
        )}
        {showAddWarningModal && (
          <AddWarningModal
            key="add-warning-modal"
            members={members}
            initialMemberNick={initialWarnNick}
            onClose={() => {
              setShowAddWarningModal(false);
              setInitialWarnNick(undefined);
            }}
            onSave={handleSaveWarning}
          />
        )}
        {warningToRevoke && (
          <RevokeWarningModal
            key="revoke-warning-modal"
            warning={warningToRevoke}
            onClose={() => setWarningToRevoke(null)}
            onConfirm={handleRevokeWarningConfirm}
          />
        )}
        {candidateToDelete && (
          <ConfirmDeleteModal
            key="confirm-delete-candidate"
            isOpen={Boolean(candidateToDelete)}
            title="Excluir Candidatura"
            itemName={candidateToDelete.nick}
            itemDescription={`A ficha de ${candidateToDelete.nome || candidateToDelete.nick} será apagada permanentemente do sistema.`}
            confirmLabel="Sim, Excluir Ficha"
            onClose={() => setCandidateToDelete(null)}
            onConfirm={() => {
              playDenySound();
              deleteCandidate(candidateToDelete.id);
              setCandidateToDelete(null);
            }}
          />
        )}
        {memberModal.isOpen && (
          <MemberModal
            key="member-modal"
            initialData={memberModal.initialData}
            lines={lines}
            onClose={() => setMemberModal({ isOpen: false })}
            onSave={handleSaveMember}
          />
        )}
        {lineModal.isOpen && (
          <AddLineModal
            key="line-modal"
            initialLine={lineModal.initialData}
            onClose={() => setLineModal({ isOpen: false })}
            onSave={handleSaveLine}
          />
        )}
        {rotatedKey && (
          <RotateKeyModal
            key="rotate-key-modal"
            newKey={rotatedKey}
            onClose={() => setRotatedKey(null)}
          />
        )}
      </AnimatePresence>

    </div>
  );
}

// ─── Root Component ───────────────────────────────────────────────────────────

function AdminPage() {
  // A sessão nunca é decidida no navegador: o primeiro render (igual ao do SSR)
  // mostra a tela de login e, só depois do mount, perguntamos ao servidor se
  // já existe uma sessão válida (cookie HttpOnly ou token do preview).
  const [authed, setAuthed] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
    adminSession()
      .then((session) => {
        if (session.authenticated) setAuthed(true);
      })
      .catch(() => {
        /* sem sessão: permanece na tela de login */
      });
  }, []);

  // Expose displayValue to suppress unused import warning (it's part of required imports)
  void displayValue;
  void maskPhone;
  void maskPlayerId;
  void SIM_NAO;
  void HORAS_DISPONIBILIDADE;

  if (!hydrated || !authed) {
    return <LoginScreen onLogin={() => setAuthed(true)} />;
  }
  return (
    <Dashboard
      onLogout={() => setAuthed(false)}
      onUnauthorized={() => setAuthed(false)}
    />
  );
}
