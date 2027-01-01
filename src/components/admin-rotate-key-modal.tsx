import { useState } from "react";
import { motion } from "motion/react";
import { Check, Copy, KeyRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useModalA11y } from "@/lib/use-modal-a11y";

interface RotateKeyModalProps {
  /** A nova chave, devolvida uma única vez pelo servidor. */
  newKey: string;
  onClose: () => void;
}

/**
 * Mostra a chave reemitida pelo servidor para o administrador copiar.
 *
 * A chave do painel nunca vive no cliente: o servidor a gera/armazena e só
 * devolve o valor uma vez, logo após a rotação. As sessões abertas ficam
 * invalidadas porque o token é assinado com a chave atual.
 */
export function RotateKeyModal({ newKey, onClose }: RotateKeyModalProps) {
  const [copied, setCopied] = useState(false);
  const modalRef = useModalA11y<HTMLDivElement>(onClose, {
    label: "Chave do painel reemitida",
    active: true,
  });

  async function copy() {
    try {
      await navigator.clipboard.writeText(newKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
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
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={onClose}
      />

      <motion.div
        className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-cyan-500/25 bg-[#0e131b] p-6 shadow-2xl shadow-cyan-950/40"
        initial={{ opacity: 0, scale: 0.94, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 10 }}
        transition={{ duration: 0.15, ease: "easeOut" }}
      >
        <button
          aria-label="Fechar"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-subtle transition-colors hover:bg-white/5 hover:text-foreground"
        >
          <X size={18} />
        </button>

        <div className="mb-4 flex items-start gap-4">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 shadow-inner shadow-cyan-500/20">
            <KeyRound size={24} />
          </div>
          <div className="pr-6">
            <p className="text-[10px] uppercase font-bold tracking-widest text-cyan-400">
              Chave Reemitida
            </p>
            <h3 className="font-display text-2xl text-silver leading-tight">
              Nova chave do painel
            </h3>
          </div>
        </div>

        <div className="rounded-xl border border-white/6 bg-[#121821] p-3.5 mb-5">
          <p className="text-xs text-subtle leading-relaxed mb-3">
            Copie agora. Ela não aparecerá de novo: as sessões abertas foram
            invalidadas e a chave antiga não funciona mais.
          </p>
          <div className="flex items-center gap-2">
            <input
              readOnly
              value={newKey}
              onFocus={(e) => e.currentTarget.select()}
              className="surface-inset w-full font-mono text-sm text-cyan-300 focus:outline-none"
            />
            <Button
              type="button"
              onClick={copy}
              className="shrink-0 border border-cyan-400/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Copiado" : "Copiar"}
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-end">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            className="border border-white/10 text-subtle hover:text-foreground hover:bg-white/5"
          >
            Fechar
          </Button>
        </div>
      </motion.div>
    </motion.div>
  );
}
