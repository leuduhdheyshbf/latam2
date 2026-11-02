import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Converte data nos formatos brasileiros ("DD/MM/YYYY, HH:mm", "DD/MM/YYYY"),
 * ISO ("YYYY-MM-DD...") ou fallback de ID timestamp para epoch milissegundos.
 * Usado para ordenação cronológica precisa e evitar o bug do localeCompare em strings.
 */
export function parseDateTimestamp(dateStr?: string, fallbackId?: string): number {
  if (dateStr) {
    const brMatch = dateStr.match(
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/,
    );
    if (brMatch) {
      const day = Number(brMatch[1]);
      const month = Number(brMatch[2]) - 1;
      const year = Number(brMatch[3]);
      const hour = Number(brMatch[4] || 0);
      const minute = Number(brMatch[5] || 0);
      const second = Number(brMatch[6] || 0);
      return new Date(year, month, day, hour, minute, second).getTime();
    }

    const isoTime = Date.parse(dateStr);
    if (!isNaN(isoTime)) {
      return isoTime;
    }
  }

  if (fallbackId) {
    const idMatch = fallbackId.match(/\d{10,13}/);
    if (idMatch) return Number(idMatch[0]);
  }

  return 0;
}
