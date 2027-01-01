/**
 * API dos formulários **públicos** (candidatura e cadastro de membro) —
 * **client-safe**.
 *
 * Estas funções são `createServerFn`: o navegador só as chama, a lógica roda
 * no servidor (veja `./api.server.ts`). Cada operação que toca em dados do
 * Supabase é feita pelo servidor com a **service_role** (ignora a RLS),
 * eliminando a dependência da chave anon + políticas RLS do navegador.
 *
 * São **públicas**: não exigem sessão de administrador — qualquer visitante
 * pode enviar uma candidatura ou se inscrever (é a intenção do formulário).
 *
 * Importe este módulo dos componentes dos formulários; nunca importe
 * `./api.server` do navegador.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { recruitmentSchema } from "@/lib/recruitment";

// ─── Validadores ────────────────────────────────────────────────────────────

const memberSchema = z.object({
  id: z.string().min(1),
  nick: z.string().min(1),
  nome: z.string(),
  idade: z.string().optional(),
  idConta: z.string(),
  whatsapp: z.string(),
  cargo: z.enum([
    "lider",
    "vice_lider",
    "capitao",
    "titular",
    "reserva",
    "membro",
  ]),
  funcao: z.string(),
  patente: z.string(),
  lineId: z.string().nullable().optional(),
  status: z.enum(["ativo", "inativo"]),
  entrouEm: z.string().nullable().optional(),
  nota: z.string().nullable().optional(),
});

// ─── Status ─────────────────────────────────────────────────────────────────

/** Estado da conectividade Supabase **do servidor** (para o indicador). */
export const publicSupabaseStatus = createServerFn({ method: "POST" })
  .handler(async () => {
    const { publicSupabaseStatus: status } = await import("./api.server");
    return status();
  });

// ─── Candidatura ───────────────────────────────────────────────────────────

export const publicSubmitCandidate = createServerFn({ method: "POST" })
  .validator(recruitmentSchema)
  .handler(async ({ data }) => {
    const { publicInsertCandidate: insert } = await import("./api.server");
    return insert(data);
  });

// ─── Cadastro de membro ─────────────────────────────────────────────────────

export const publicUpsertMember = createServerFn({ method: "POST" })
  .validator(memberSchema)
  .handler(async ({ data }) => {
    const { publicUpsertMember: upsert } = await import("./api.server");
    await upsert({
      ...data,
      lineId: data.lineId ?? undefined,
      entrouEm: data.entrouEm ?? undefined,
      nota: data.nota ?? undefined,
      idade: data.idade ?? undefined,
    });
    return { ok: true as const };
  });

// ─── Lines (leitura pública, usada pelo formulário de membro) ───────────────

export const publicListLines = createServerFn({ method: "POST" })
  .handler(async () => {
    const { publicListLines: list } = await import("./api.server");
    return list();
  });
