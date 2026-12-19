"use client";

/**
 * Aperçu « Voir comme » (contrat, section 21) : garde le bandeau et la page
 * d'accord sur la personne regardée.
 *
 * Le compte regardé est commun à tous les onglets du navigateur, et Next garde
 * la coquille (menu, bandeau) d'une page à l'autre. Si l'aperçu change dans un
 * autre onglet, la page suivante serait celle de la nouvelle personne sous le
 * bandeau de l'ancienne. À chaque changement de page, on compare donc le compte
 * affiché par la coquille au témoin du navigateur ; s'ils diffèrent, on
 * redemande l'ensemble au serveur. Jamais sans changement de page : une saisie
 * en cours dans un autre onglet n'est pas touchée.
 */
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { COOKIE_APERCU_VISIBLE } from "@planner/lib/constants";

function compteRegarde(): string {
  const debut = `${COOKIE_APERCU_VISIBLE}=`;
  const temoin = document.cookie.split("; ").find((morceau) => morceau.startsWith(debut));
  return temoin ? decodeURIComponent(temoin.slice(debut.length)) : "";
}

export function AccordApercu({ cibleId }: { cibleId: string }) {
  const chemin = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (compteRegarde() !== cibleId) router.refresh();
  }, [chemin, cibleId, router]);

  return null;
}
