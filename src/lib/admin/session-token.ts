/**
 * Token de sessão do painel no **navegador** — client-safe.
 *
 * O servidor sempre emite um cookie HttpOnly (`latam-admin-session`), que é o
 * que protege o deploy. Já o **preview em iframe** tem cookies particionados,
 * que não chegam ao servidor em server functions — exatamente o caso que o
 * auth do app já resolve com um bearer token guardado em `sessionStorage`
 * (veja `@/lib/auth/client`). Segue o mesmo padrão:
 *
 *   - o token é assinado pelo servidor (HMAC com a chave do painel), então
 *     nada no navegador consegue forjar um;
 *   - fica em `sessionStorage` (apaga com a aba), só quando o host é um
 *     preview — no deploy só o cookie HttpOnly é usado.
 */
const ADMIN_TOKEN_KEY = "latam-admin.session-token";

/** Hosts de preview em que os cookies do iframe não chegam ao servidor. */
function isPreviewHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host === "grok-sandbox.com" ||
    host.endsWith(".grok-sandbox.com") ||
    host.endsWith(".e2b.app")
  );
}

/** O token guardado para o preview, ou null (deploy: o cookie basta). */
export function getAdminToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Guarda (ou remove, com null) o token do preview. */
export function setAdminToken(token: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (token) window.sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    else window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    /* storage indisponível — o cookie continua sendo a fonte */
  }
}

/** True quando o navegador precisa manter o bearer (preview em iframe). */
export function needsBearerToken(): boolean {
  return isPreviewHost();
}
