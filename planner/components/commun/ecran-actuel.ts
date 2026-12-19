"use client";

import { usePathname, useSearchParams } from "next/navigation";

/** Écran affiché, avec ses paramètres : celui où revenir après avoir ouvert une publication. */
export function useEcranActuel(): string {
  const chemin = usePathname();
  const parametres = useSearchParams().toString();
  return parametres ? `${chemin}?${parametres}` : chemin;
}
