#!/usr/bin/env node
/**
 * Migra dados do **Supabase** (via REST API) para o **Neon** (Postgres).
 *
 * Alternativa a `migrate-supabase-to-neon.mjs` para quando você **não tem**
 * a connection string do Postgres do Supabase. Em vez de conectar direto no
 * Postgres do Supabase, exporta os dados via a **REST API (PostgREST)** com a
 * chave service_role — que ignora a RLS e lê tudo.
 *
 * Pré-requisitos:
 *   - Node.js (já tem no Termux)
 *   - O package `pg` (já está no projeto) — rode de dentro do repo
 *   - SUPABASE_URL     (ex: https://xxx.supabase.co)
 *   - SUPABASE_SERVICE_ROLE_KEY (chave service_role — ignora RLS)
 *   - TARGET_DATABASE_URL (DATABASE_URL do Neon — você tem)
 *
 * Uso:
 *   SUPABASE_URL="https://xxx.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="sb_secret_..." \
 *   TARGET_DATABASE_URL="postgres://..." \
 *     node scripts/migrate-supabase-to-neon-rest.mjs
 */
import pg from "pg";

const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/+$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TARGET_URL = process.env.TARGET_DATABASE_URL;

if (!SUPABASE_URL) {
  console.error("[migrate] SUPABASE_URL não definida.");
  process.exit(1);
}
if (!SUPABASE_KEY) {
  console.error("[migrate] SUPABASE_SERVICE_ROLE_KEY não definida.");
  process.exit(1);
}
if (!TARGET_URL) {
  console.error("[migrate] TARGET_DATABASE_URL não definida (DATABASE_URL do Neon).");
  process.exit(1);
}

/** Tabelas de dados do app (mesma schema nos dois lados). */
const TABLES = ["candidatos", "membros", "lines", "advertencias"];

/** Faz um GET na REST API do Supabase (PostgREST), retorna array de rows. */
async function fetchTable(table) {
  const url = `${SUPABASE_URL}/rest/v1/${table}?select=*`;
  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase REST ${table}: HTTP ${res.status} — ${text}`);
  }
  return (await res.json()) as Record<string, unknown>[];
}

async function main() {
  const targetPool = new pg.Pool({ connectionString: TARGET_URL, max: 1 });
  const targetClient = await targetPool.connect();

  try {
    // Garantir pgcrypto (gen_random_uuid) no Neon.
    await targetClient.query('create extension if not exists "pgcrypto"');

    for (const table of TABLES) {
      let rows;
      try {
        rows = await fetchTable(table);
      } catch (err) {
        console.warn(`[migrate] ${table}: não foi possível exportar — ${(err as Error).message}`);
        continue;
      }

      if (rows.length === 0) {
        console.log(`[migrate] ${table}: vazia no Supabase — nada a migrar.`);
        continue;
      }

      const targetCountRes = await targetClient.query(
        `select count(*)::int as n from public.${table}`,
      );
      const targetCount = targetCountRes.rows[0].n;

      let inserted = 0;
      for (const row of rows) {
        const cols = Object.keys(row);
        const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
        const colList = cols.join(", ");
        const res = await targetClient.query(
          `insert into public.${table} (${colList})
           values (${placeholders})
           on conflict (id) do nothing`,
          cols.map((c) => row[c]),
        );
        inserted += res.rowCount;
      }

      console.log(
        `[migrate] ${table}: ${rows.length} registro(s) no Supabase, ${targetCount} já no Neon, ${inserted} inserido(s).`,
      );
    }

    console.log("[migrate] concluído.");
  } finally {
    targetClient.release();
    await targetPool.end();
  }
}

main().catch((err) => {
  console.error("[migrate] falhou:", err?.message || err);
  process.exit(1);
});
