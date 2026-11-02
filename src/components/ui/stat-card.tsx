import type { LucideIcon } from "lucide-react";
import { useReducedMotion } from "motion/react";
import type React from "react";
import { TiltCard } from "@/components/ui/tilt-card";
import { cn } from "@/lib/utils";

export type StatAccent = "muted" | "accent" | "emerald" | "amber" | "orange" | "rose";

const ACCENT_CLASS: Record<StatAccent, string> = {
  muted: "surface-stat--muted",
  accent: "surface-stat--accent",
  emerald: "surface-stat--emerald",
  amber: "surface-stat--amber",
  orange: "surface-stat--orange",
  rose: "surface-stat--rose",
};

const ACCENT_TEXT: Record<StatAccent, string> = {
  muted: "text-silver",
  accent: "text-accent",
  emerald: "text-emerald-400",
  amber: "text-amber-400",
  orange: "text-orange-400",
  rose: "text-rose-400",
};

interface StatCardProps {
  /** Rótulo curto em caixa alta, ex.: "Total Inscritos". */
  label: string;
  icon: LucideIcon;
  /** Número em destaque (fonte display). */
  value: React.ReactNode;
  /** Complemento ao lado do número, ex.: "/ 12". */
  suffix?: React.ReactNode;
  /** Linha auxiliar abaixo do número. */
  hint?: React.ReactNode;
  accent?: StatAccent;
  iconSize?: number;
  className?: string;
  /** Conteúdo extra (barras de progresso, etc.). */
  children?: React.ReactNode;
}

/**
 * KPI da área administrativa.
 *
 * Eleva a superfície (`surface-stat`) e usa a cena 3D do grid (`depth-scene`)
 * para dar paralaxe real: rótulo e ícone ficam em `translateZ(16px)`, o número
 * em `translateZ(32px)`, e o cartão inteiro inclina levemente sob o cursor.
 * Com `prefers-reduced-motion`, cai para um cartão estático.
 */
export function StatCard({
  label,
  icon: Icon,
  value,
  suffix,
  hint,
  accent = "muted",
  iconSize = 15,
  className,
  children,
}: StatCardProps) {
  const reduceMotion = useReducedMotion();

  const cardClass = cn(
    "surface-stat group p-5",
    ACCENT_CLASS[accent],
    className,
  );

  const content = (
    <div
      className="relative flex h-full flex-col [transform-style:preserve-3d]"
    >
      <div className="depth-1 mb-3 flex items-center justify-between gap-3">
        <p className="text-xs uppercase tracking-widest text-subtle">{label}</p>
        <Icon
          size={iconSize}
          className={cn("shrink-0", ACCENT_TEXT[accent])}
          aria-hidden="true"
        />
      </div>

      <div className="depth-2 flex flex-1 flex-col justify-end">
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span
            className={cn(
              "font-display text-4xl leading-none",
              ACCENT_TEXT[accent],
            )}
          >
            {value}
          </span>
          {suffix ? (
            <span className="min-w-0 text-sm font-semibold text-subtle">
              {suffix}
            </span>
          ) : null}
        </div>
        {hint ? <p className="mt-1 text-xs text-subtle">{hint}</p> : null}
        {children}
      </div>
    </div>
  );

  if (reduceMotion) {
    return <div className={cardClass}>{content}</div>;
  }

  return (
    <TiltCard maxTilt={6} glareOpacity={0.09} className={cardClass}>
      {content}
    </TiltCard>
  );
}
