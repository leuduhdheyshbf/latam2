/**
 * API do painel `/admin` — **client-safe**.
 *
 * Estas funções são `createServerFn`: o navegador só as chama, a lógica roda
 * no servidor (veja `./api.server.ts`). Cada uma que toca em dados do Supabase
 * passa por `adminMiddleware`, que re-valida a sessão do administrador — o
 * navegador não decide quem é admin e não tem mais acesso direto às tabelas.
 *
 * Importe esta módulo do componente do painel; nunca importe `./api.server`
 * nem `./auth.server` do navegador.
 */
import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { recruitmentSchema } from "@/lib/recruitment";

/**
 * Middleware de sessão do painel.
 *
 * - client: no preview em iframe (cookies particionados) encaminha o bearer
 *   guardado em `sessionStorage`; no deploy envia nada e o cookie HttpOnly
 *   faz o trabalho.
 * - server: re-valida a sessão (cookie ou bearer) antes de qualquer operação.
 */
export const adminMiddleware = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    const { getAdminToken } = await import("./session-token");
    return next({ sendContext: { adminToken: getAdminToken() ?? undefined } });
  })
  .server(async ({ next, context }) => {
    const { requireAdminSession } = await import("./auth.server");
    await requireAdminSession(context.adminToken);
    return next({ context: { ...context, adminToken: context.adminToken } });
  });

// ─── Validadores ────────────────────────────────────────────────────────────

const candidatePatchSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["pendente", "aprovado", "recusado"]).optional(),
  staffNote: z.string().max(2000).optional(),
});

const memberSchema = z.object({
  id: z.string().min(1),
  nick: z.string().min(1),
  nome: z.string(),
  idade: z.string().optional(),
  idConta: z.string(),
  whatsapp: z.string(),
  cargo: z.enum(["lider", "vice_lider", "capitao", "titular", "reserva", "membro"]),
  funcao: z.string(),
  patente: z.string(),
  lineId: z.string().nullable().optional(),
  status: z.enum(["ativo", "inativo"]),
  entrouEm: z.string().nullable().optional(),
  nota: z.string().nullable().optional(),
});

const lineSchema = z.object({
  id: z.string().min(1),
  nome: z.string().min(1),
  tag: z.string().min(1),
  status: z.enum(["completa", "buscando_rush", "buscando_suporte", "em_treino"]),
  horarioTreino: z.string(),
  capitaoNick: z.string().nullable().optional(),
  slots: z
    .array(
      z.object({
        slotNumber: z.number(),
        funcaoLabel: z.string(),
        jogadorNick: z.string().nullable().optional(),
        jogadorId: z.string().nullable().optional(),
        jogadorIdConta: z.string().nullable().optional(),
      }),
    )
    .default([]),
});

const warningSchema = z.object({
  id: z.string().min(1),
  memberId: z.string().min(1),
  memberNick: z.string().min(1),
  memberIdConta: z.string().nullable().optional(),
  motivo: z.string().min(1),
  descricao: z.string().nullable().optional(),
  grau: z.enum(["leve", "media", "grave"]),
  pontos: z.number(),
  data: z.string().min(1),
  aplicadaPor: z.string().min(1),
  status: z.enum(["ativa", "revogada", "cumprida"]),
  dataRevogacao: z.string().nullable().optional(),
  motivoRevogacao: z.string().nullable().optional(),
});

// ─── Sessão ─────────────────────────────────────────────────────────────────

export const adminLogin = createServerFn({ method: "POST" })
  .validator(z.object({ password: z.string().min(1).max(500) }))
  .handler(async ({ data }) => {
    const { loginAdmin } = await import("./api.server");
    return loginAdmin(data.password);
  });

export const adminLogout = createServerFn({ method: "POST" }).handler(async () => {
  const { logoutAdmin } = await import("./api.server");
  await logoutAdmin();
  return { ok: true as const };
});

/** Estado da sessão, decidido pelo servidor (não pelo armazenamento do cliente). */
export const adminSession = createServerFn({ method: "POST" }).handler(
  async () => {
    const { adminSessionState } = await import("./api.server");
    return adminSessionState();
  },
);

/** Reemitir a chave do painel (devolve a chave uma vez, para copiar). */
export const adminRotateKey = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .handler(async () => {
    const { rotateAdminKey } = await import("./api.server");
    return rotateAdminKey();
  });

/** Conectividade Supabase do servidor (chave de serviço ou anon). */
export const adminSupabaseStatus = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .handler(async () => {
    const { adminSupabaseStatus: status } = await import("./api.server");
    return status();
  });

// ─── Candidatos ──────────────────────────────────────────────────────────────

export const adminListCandidates = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .handler(async () => {
    const { adminListCandidates: list } = await import("./api.server");
    return list();
  });

export const adminUpdateCandidate = createServerFn({ method: "POST" })
  .validator(candidatePatchSchema)
  .middleware([adminMiddleware])
  .handler(async ({ data }) => {
    const { adminUpdateCandidate: update } = await import("./api.server");
    await update(data.id, {
      status: data.status,
      staff_note: data.staffNote,
    });
    return { ok: true as const };
  });

export const adminDeleteCandidate = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .middleware([adminMiddleware])
  .handler(async ({ data }) => {
    const { adminDeleteCandidate: remove } = await import("./api.server");
    await remove(data.id);
    return { ok: true as const };
  });

export const adminInsertCandidate = createServerFn({ method: "POST" })
  .validator(recruitmentSchema)
  .middleware([adminMiddleware])
  .handler(async ({ data }) => {
    const { adminInsertCandidate: insert } = await import("./api.server");
    return insert(data);
  });

// ─── Membros ─────────────────────────────────────────────────────────────────

export const adminListMembers = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .handler(async () => {
    const { adminListMembers: list } = await import("./api.server");
    return list();
  });

export const adminUpsertMember = createServerFn({ method: "POST" })
  .validator(memberSchema)
  .middleware([adminMiddleware])
  .handler(async ({ data }) => {
    const { adminUpsertMember: upsert } = await import("./api.server");
    // `null` do validador vira `undefined` para os tipos do app (os setters do
    // banco convertem em NULL de novo).
    await upsert({
      ...data,
      lineId: data.lineId ?? undefined,
      entrouEm: data.entrouEm ?? undefined,
      nota: data.nota ?? undefined,
      idade: data.idade ?? undefined,
    });
    return { ok: true as const };
  });

export const adminDeleteMember = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .middleware([adminMiddleware])
  .handler(async ({ data }) => {
    const { adminDeleteMember: remove } = await import("./api.server");
    await remove(data.id);
    return { ok: true as const };
  });

// ─── Lines ───────────────────────────────────────────────────────────────────

export const adminListLines = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .handler(async () => {
    const { adminListLines: list } = await import("./api.server");
    return list();
  });

export const adminUpsertLine = createServerFn({ method: "POST" })
  .validator(lineSchema)
  .middleware([adminMiddleware])
  .handler(async ({ data }) => {
    const { adminUpsertLine: upsert } = await import("./api.server");
    await upsert({
      ...data,
      capitaoNick: data.capitaoNick ?? undefined,
      slots: data.slots.map((slot) => ({
        slotNumber: slot.slotNumber,
        funcaoLabel: slot.funcaoLabel,
        jogadorNick: slot.jogadorNick ?? undefined,
        jogadorId: slot.jogadorId ?? undefined,
        jogadorIdConta: slot.jogadorIdConta ?? undefined,
      })),
    });
    return { ok: true as const };
  });

export const adminDeleteLine = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .middleware([adminMiddleware])
  .handler(async ({ data }) => {
    const { adminDeleteLine: remove } = await import("./api.server");
    await remove(data.id);
    return { ok: true as const };
  });

// ─── Advertências ────────────────────────────────────────────────────────────

export const adminListWarnings = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .handler(async () => {
    const { adminListWarnings: list } = await import("./api.server");
    return list();
  });

export const adminUpsertWarning = createServerFn({ method: "POST" })
  .validator(warningSchema)
  .middleware([adminMiddleware])
  .handler(async ({ data }) => {
    const { adminUpsertWarning: upsert } = await import("./api.server");
    await upsert({
      ...data,
      memberIdConta: data.memberIdConta ?? undefined,
      descricao: data.descricao ?? undefined,
      dataRevogacao: data.dataRevogacao ?? undefined,
      motivoRevogacao: data.motivoRevogacao ?? undefined,
    });
    return { ok: true as const };
  });

export const adminDeleteWarning = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1) }))
  .middleware([adminMiddleware])
  .handler(async ({ data }) => {
    const { adminDeleteWarning: remove } = await import("./api.server");
    await remove(data.id);
    return { ok: true as const };
  });
