/**
 * Cliente Supabase **do servidor** para as operações do painel.
 *
 * Toda leitura/atualização/exclusão de candidatos, membros, lines e
 * advertências passa por aqui — nunca mais pelo navegador. Isso é o que faz
 * as políticas RLS (`supabase/rls.sql`) serem a camada de segurança real: sem
 * uma chave com direitos de administrador, o anon não vê nem altera nada.
 *
 * Chaves, em ordem de preferência:
 *
 *   1. `SUPABASE_SERVICE_ROLE_KEY` — a chave `service_role` do projeto. É a
 *      correta para backend: ignora a RLS (o servidor é a camada de
 *      autorização) e não é uma chave publicável. **Nunca** coloque isso no
 *      cliente (nem em `VITE_*`): ela dá acesso total ao projeto.
 *   2. `SUPABASE_ANON_KEY` / `VITE_SUPABASE_ANON_KEY` — a chave publicável.
 *      Funciona, mas fica sujeita às políticas RLS: com `supabase/rls.sql`
 *      aplicada, as tabelas do painel são negadas para o anon, então o painel
 *      cai no modo local. Use a service key para o painel na nuvem funcionar.
 *
 * Nunca importar este módulo do navegador — ele lê `process.env`.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_SUPABASE_ANON_KEY,
  DEFAULT_SUPABASE_URL,
} from "@/lib/supabase-config";

export type ServerSupabaseConfig = {
  url: string;
  key: string;
  /** `service_role` quando a chave de serviço está configurada. */
  usingServiceRole: boolean;
  configured: boolean;
};

/** Le a configuração do Supabase no ambiente do servidor. */
export function serverSupabaseConfig(): ServerSupabaseConfig {
  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.VITE_SUPABASE_URL?.trim() ||
    DEFAULT_SUPABASE_URL;

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const anonKey =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
    DEFAULT_SUPABASE_ANON_KEY;

  const key = serviceKey || anonKey;
  return {
    url,
    key,
    usingServiceRole: Boolean(serviceKey),
    configured: Boolean(url && key && url.startsWith("http") && key.length > 20),
  };
}

/**
 * True quando o servidor tem como falar com o Supabase. O navegador pode
 * estar configurado (chave anon) sem que o servidor consiga — e vice-versa.
 */
export function isAdminSupabaseConfigured(): boolean {
  return serverSupabaseConfig().configured;
}

let clientInstance: SupabaseClient | null = null;
let clientConfig: ServerSupabaseConfig | null = null;

/** Cliente do Supabase para uso **server-side** (memorizado por config). */
export function getAdminSupabase(): SupabaseClient | null {
  const config = serverSupabaseConfig();
  if (!config.configured) return null;
  // A chave de serviço muda a authorização, então não reaproveita o cliente
  // quando a configuração do ambiente muda (dev com override, por exemplo).
  if (!clientInstance || clientConfig?.key !== config.key) {
    clientInstance = createClient(config.url, config.key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    clientConfig = config;
  }
  return clientInstance;
}

/** Descreve a fonte da chave usada (para o indicador do painel). */
export function describeAdminSupabaseSource(): string {
  const config = serverSupabaseConfig();
  if (!config.configured) return "desconfigurado";
  return config.usingServiceRole ? "service_role (servidor)" : "anon (RLS aplicada)";
}
