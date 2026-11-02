import { useEffect, useRef, type RefObject } from "react";

/**
 * A11y compartilhada dos modais do painel admin.
 *
 * Anexe o ref devolvido pelo hook no elemento raiz do overlay
 * (`fixed inset-0 ...`). O hook cuida de:
 *
 * - **Esc** fecha o modal (só o modal do topo, se houver modais aninhados);
 * - **Tab / Shift+Tab** ficam presos dentro do modal (focus trap);
 * - **scroll do fundo travado** enquanto o modal está aberto
 *   (compensa a largura da barra de rolagem pra página não pular);
 * - **foco inicial** no primeiro campo (ou no primeiro controle);
 * - **foco devolvido** pro elemento que abriu o modal, ao fechar.
 */
const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

// Pilha global: com dois modais abertos (ex.: dropdown dentro de modal),
// só o de cima responde a Esc/Tab.
const openStack: HTMLElement[] = [];

function focusableIn(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    // getClientRects funciona com elementos position: fixed (offsetParent não)
    (el) => el.getClientRects().length > 0,
  );
}

export function useModalA11y<T extends HTMLElement = HTMLDivElement>(
  onClose: () => void,
  options: { label: string; active?: boolean },
): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const label = options.label;
  const labelRef = useRef(label);
  labelRef.current = label;
  const active = options.active ?? true;

  useEffect(() => {
    if (!active) return;
    const container = ref.current;
    if (!container) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    openStack.push(container);

    // Semântica de diálogo + fallback de foco (o wrapper não recebe foco por Tab).
    container.setAttribute("role", "dialog");
    container.setAttribute("aria-modal", "true");
    container.setAttribute("aria-label", labelRef.current);
    container.tabIndex = -1;
    container.style.outline = "none";

    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousPaddingRight = body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = "hidden";
    if (scrollbarWidth > 0) body.style.paddingRight = `${scrollbarWidth}px`;

    const focusTimer = window.setTimeout(() => {
      const items = focusableIn(container);
      const firstField = items.find((el) => /^(input|textarea|select)$/i.test(el.tagName));
      (firstField ?? items[0] ?? container).focus({ preventScroll: true });
    }, 0);

    function handleKeyDown(event: KeyboardEvent) {
      if (openStack[openStack.length - 1] !== container) return;

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab") return;

      const items = focusableIn(container);
      if (items.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && container.contains(active);

      if (!inside) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleKeyDown, true);
      const index = openStack.indexOf(container);
      if (index >= 0) openStack.splice(index, 1);
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPaddingRight;
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [active]);

  return ref;
}
