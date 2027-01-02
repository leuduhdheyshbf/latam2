#!/usr/bin/env node
/**
 * Migra dados do **Supabase** (Postgres) para o **Neon** (Postgres).
 *
 * Lê as 4 tabelas de dados do app do Supabase e grava no Neon, preservando
 * os IDs (UUIDs) — então é **idempotente**: pode rodar várias vezes sem
 * duplicar registros (usa ON CONFLICT DO NOTHING).
 *
 * Pré-requisitos:
 *   - Node.js (já tem no Termux)
 *   - O package `pg` (já está no projeto) — rode de dentro do repo
 *   - Conexão Postgres do Supabase (host/port/db/user/password)
 *   - Conexão Postgres do Neon (DATABASE_URL do Neon)
 *
 * Como obter as conexões:
 *   - Supabase: Dashboard → Project Settings → Database → Connection strings
 *     → "Postgres" → copia a connection string (or compile host/db/user/pass/port)
 *   - Neon: Dashboard → seu projeto → "DATABASE_URL" (Connection string)
 *
 * Uso:
 *   SOURCE_DATABASE_URL="postgres://..." TARGET_DATABASE_URL="postgres://..." \
 *     node scripts/migrate-supabase-to-neon.mjs
 */
import pg from "pg";

const SOURCE_URL = process.env.SOURCE_DATABASE_URL;
const TARGET_URL = process.env.TARGET_DATABASE_URL;

if (!SOURCE_URL) {
  console.error("[migrate] SOURCE_DATABASE_URL não definida (conexão do Supabase).");
  process.exit(1);
}
if (!TARGET_URL) {
  console.error("[migrate] TARGET_DATABASE_URL não definida (conexão do Neon).");
  process.exit(1);
}

/** Tabelas de dados do app (mesma schema nos dois lados). */
const TABLES = ["candidatos", "membros", "lines", "advertencias"];

async function main() {
  const sourcePool = new pg.Pool({ connectionString: SOURCE_URL, max: 1 });
  const targetPool = new pg.Pool({ connectionString: TARGET_URL, max: 1 });

  const sourceClient = await sourcePool.connect();
  const targetClient = await targetPool.connect();

  try {
    // Garantir que o `gen_random_uuid()` existe no Neon (pgcrypto/pg13+).
    await targetClient.query(
      "create extension if not exists \"pgcrypto\"",
    );

    for (const table of TABLES) {
      // Conta no source
      const countRes = await sourceClient.query(
        `select count(*)::int as n from public.${table}`,
      );
      const count = countRes.rows[0].n;
      if (count === 0) {
        console.log(`[migrate] ${table}: vazia no Supabase — nada a migrar.`);
        continue;
      }

      // Conta no target (para saber se já existe)
      const targetCountRes = await targetClient.query(
        `select count(*)::int as n from public.${table}`,
      );
      const targetCount = targetCountRes.rows[0].n;

      // INSERT ... SELECT entre dois bancos distintos não é possível,
      // então lemos do source e gravamos no target com ON CONFLICT DO NOTHING.
      const rows = (
        await sourceClient.query(`select * from public.${table}`)
      ).rows;

      let inserted = 0;
      for (const row of rows) {
        const cols = Object.keys(row);
        const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
        const colList = cols.join(", ");
        // ON CONFLICT (id) DO NOTHING — id é a PK uuid de todas as tabelas.
        const res = await targetClient.query(
          `insert into public.${table} (${colList})
           values (${placeholders})
           on conflict (id) do nothing`,
           cols.map((c) => row[c]),
        );
        inserted += res.rowCount;
      }

      console.log(
        `[migrate] ${table}: ${count} registro(s) no Supabase, ${targetCount} já no Neon, ${inserted} inserido(s).`,
      );
    }

    console.log("[migrate] concluído.");
  } finally {
    sourceClient.release();
    targetClient.release();
    await sourcePool.end();
    await targetPool.end();
  }
}

main().catch((err) => {
  console.error("[migrate] falhou:", err?.message || err);
  process.exit(1);
});
