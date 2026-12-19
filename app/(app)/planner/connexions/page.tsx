import type { Reseau } from "@myc/planner-prisma";
import type { Metadata } from "next";
import { cookies } from "next/headers";

import { EntetePage } from "@planner/components/commun/entete-page";
import { PageShell } from "@planner/components/commun/page-shell";
import { PanneauConnexions } from "@planner/components/connexions/panneau";
import { CarteFichesGoogle } from "@planner/components/connexions/fiches-google";
import { CarteMeta } from "@planner/components/connexions/meta";
import { CarteYoutube } from "@planner/components/connexions/youtube";
import { etatChrome } from "@planner/lib/fiches-google/chrome";
import { COOKIE_RETOUR_YOUTUBE, lireRetourYoutube } from "@planner/lib/google/cookies";
import { etatConnexionsMeta } from "@planner/lib/meta/connexion";
import { COOKIE_RETOUR_META, lireRetourMeta } from "@planner/lib/meta/cookies";
import { modePublicationAffiche } from "@planner/lib/reglages";
import { canauxRattachables, etatPoste, listerSessions, RESEAUX_FENETRE } from "@planner/lib/poste";
import { exigerEquipe } from "@planner/lib/session";
import { etatConnexionsYoutube } from "@planner/lib/youtube/connexion";

export const metadata: Metadata = { title: "Connexions" };
export const dynamic = "force-dynamic";

/**
 * Connexions : les fenêtres de navigateur connectées aux comptes, par
 * lesquelles le Planner publie lui-même (contrat, section 14), et la connexion
 * officielle des chaînes YouTube (section 15) et des pages Facebook (section 17).
 */
export default async function PageConnexions() {
  const acteur = await exigerEquipe();
  const [youtube, meta, mode, temoins, chrome] = await Promise.all([
    etatConnexionsYoutube(acteur),
    etatConnexionsMeta(acteur),
    modePublicationAffiche(),
    cookies(),
    etatChrome(acteur),
  ]);
  const retourYoutube = lireRetourYoutube(temoins.get(COOKIE_RETOUR_YOUTUBE)?.value);
  const retourMeta = lireRetourMeta(temoins.get(COOKIE_RETOUR_META)?.value);
  const [sessions, poste, ...parReseau] = await Promise.all([
    listerSessions(acteur),
    etatPoste(),
    ...RESEAUX_FENETRE.map((reseau) => canauxRattachables(acteur, reseau)),
  ]);
  const rattachables = Object.fromEntries(
    RESEAUX_FENETRE.map((reseau, rang) => [reseau, parReseau[rang] ?? []]),
  ) as Record<Reseau, { id: string; libelle: string; marqueNom: string; surMeta: boolean }[]>;

  return (
    <PageShell largeur="large">
      <EntetePage
        titre="Connexions"
        description="Une fenêtre par compte, qui reste connectée sur cet ordinateur. Tu t'y connectes toi-même, une fois ; le Planner publie ensuite par elle. Les pages Facebook et YouTube peuvent passer par leur connexion officielle, en bas de page."
      />
      <PanneauConnexions
        sessions={sessions}
        poste={poste}
        rattachables={rattachables}
        mode={mode}
      />
      {chrome && (
        <div className="mt-5">
          <CarteFichesGoogle etat={chrome} />
        </div>
      )}
      <div className="mt-5">
        <CarteMeta etat={meta} retour={retourMeta} mode={mode} />
      </div>
      <div className="mt-5">
        <CarteYoutube etat={youtube} retour={retourYoutube} mode={mode} />
      </div>
    </PageShell>
  );
}
