#!/usr/bin/env node
/**
 * Migra dados do **Supabase** (via REST API) para o **Neon** (Postgres).
 *
 * Correções:
 *  - Converte ids não-UUID ("mem-...") para UUID válidos, com mapa
 *    antigo -> novo para preservar FKs (line_id, member_id).
 *  - Converte datas no formato dd/mm/yyyy para YYYY-MM-DD.
 *
 * Idempotente (ON CONFLICT DO NOTHING) — pode rodar várias vezes.
 */
import pg from "pg";
import { randomUUID } from "crypto";

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TARGET_URL = process.env.TARGET_DATABASE_URL;

if (!SUPABASE_URL) { console.error("[migrate] SUPABASE_URL não definida."); process.exit(1); }
if (!SUPABASE_KEY) { console.error("[migrate] SUPABASE_SERVICE_ROLE_KEY não definida."); process.exit(1); }
if (!TARGET_URL) { console.error("[migrate] TARGET_DATABASE_URL não definida."); process.exit(1); }

// Ordem: lines antes de membros (membros.line_id -> lines.id),
// e membros antes de advertencias (advertencias.member_id -> membros.id).
const TABLES = ["lines", "candidatos", "membros", "advertencias"];

// Mapa global: id antigo (texto) -> novo UUID.
const idMap = new Map();

function isUuid(v) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v));
}

/** Converte um id para UUID válido; se já é UUID, mantém. */
function toUuid(oldId) {
  if (oldId == null || oldId === "") return oldId;
  if (isUuid(oldId)) return String(oldId).toLowerCase();
  if (idMap.has(oldId)) return idMap.get(oldId);
  const newId = randomUUID();
  idMap.set(oldId, newId);
  return newId;
}

/** Aplica o mapa de ids em campos de FK conhecidos. */
function mapFk(value, field) {
  if (value == null || value === "") return value;
  if (field === "line_id" || field === "member_id") {
    return idMap.get(String(value)) || value;
  }
  return value;
}

/**
 * Converte datas para o formato Postgres (YYYY-MM-DD ou timestamp ISO).
 * Suporta:
 *   - dd/mm/yyyy  -> yyyy-mm-dd
 *   - dd/mm/yyyy hh:mm(:ss) -> yyyy-mm-dd hh:mm(:ss)
 *   - já está ISO (yyyy-mm-dd...) -> mantém
 *   - nulo -> nulo
 */
function fixDate(value) {
  if (value == null || value === "") return value;
  if (typeof value !== "string") return value;
  const s = value.trim();

  // dd/mm/yyyy com hora opcional
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    let d = m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    if (m[4] != null) {
      d += " " + m[4].padStart(2, "0") + ":" + m[5] + (m[6] ? ":" + m[6] : ":00");
    }
    return d;
  }
  // já está no formato yyyy-mm-dd -> mantém
  return s;
}

async function fetchTable(table) {
  const url = SUPABASE_URL + "/rest/v1/" + table + "?select=*";
  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + SUPABASE_KEY,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error("Supabase REST " + table + ": HTTP " + res.status + " — " + text);
  }
  return await res.json();
}

async function main() {
  const targetPool = new pg.Pool({ connectionString: TARGET_URL, max: 1 });
  const targetClient = await targetPool.connect();
  try {
    await targetClient.query('create extension if not exists "pgcrypto"');

    for (const table of TABLES) {
      let rows;
      try { rows = await fetchTable(table); }
      catch (err) { console.warn("[migrate] " + table + ": export falhou — " + (err && err.message)); continue; }

      if (rows.length === 0) { console.log("[migrate] " + table + ": vazia no Supabase — nada a migrar."); continue; }

      const tc = await targetClient.query("select count(*)::int as n from public." + table);
      const targetCount = tc.rows[0].n;

      let inserted = 0;
      for (const row of rows) {
        // Pré-gera o UUID do id.
        let id = row.id;
        if (idMap.has(String(id))) { id = idMap.get(String(id)); }
        else { id = toUuid(id); }

        // Mapeia FKs e corrige datas.
        const mapped = { ...row };
        if (mapped.line_id != null) mapped.line_id = mapFk(mapped.line_id, "line_id");
        if (mapped.member_id != null) mapped.member_id = mapFk(mapped.member_id, "member_id");
        mapped.id = id;

        for (const key of Object.keys(mapped)) {
          if (/data|entrou|criado|created|date|time/i.test(key)) {
            mapped[key] = fixDate(mapped[key]);
          }
        }

        const cols = Object.keys(mapped);
        const placeholders = cols.map((_, i) => "$" + (i + 1)).join(", ");
        const colList = cols.join(", ");
        const res = await targetClient.query(
          "insert into public." + table + " (" + colList + ") values (" + placeholders + ") on conflict (id) do nothing",
          cols.map((c) => mapped[c]),
        );
        inserted += res.rowCount;
      }
      console.log("[migrate] " + table + ": " + rows.length + " registro(s) no Supabase, " + targetCount + " já no Neon, " + inserted + " inserido(s).");
    }

    console.log("[migrate] concluído.");
  } finally {
    targetClient.release();
    await targetPool.end();
  }
}

main().catch((err) => { console.error("[migrate] falhou:", (err && err.message) || err); process.exit(1); });
