import { LinkIcon, UserRound } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PageShell } from "@planner/components/commun/page-shell";
import { chargerEspace } from "@planner/components/validation/chargement";
import { EspaceMarque } from "@planner/components/validation/espace-marque";
import { FormulaireNom } from "@planner/components/validation/formulaire-nom";
import { COOKIE_RELECTEUR, lireNomRelecteur } from "@planner/components/validation/relecteur";
import type { ActionsValidation } from "@planner/components/validation/types";
import { acteurDepuisLien } from "@planner/lib/auth/liens";
import { NOM_AGENCE } from "@planner/lib/constants";
import { pluriel } from "@planner/lib/format";
import type { Acteur } from "@planner/lib/permissions";

import {
  approuverParLien,
  changerNom,
  commenterParLien,
  demanderModificationParLien,
  preparerExempleParLien,
  enregistrerNom,
  toutApprouverParLien,
} from "./actions";

export const metadata: Metadata = {
  title: "Validation des publications",
  // Le jeton est dans l'adresse : elle ne doit ni être indexée, ni fuiter
  // vers d'autres sites par l'en-tête Referer.
  referrer: "no-referrer",
  robots: { index: false, follow: false, nocache: true },
};

function LienInvalide() {
  return (
    <PageShell largeur="serree" className="py-10">
      <EtatVide
        className="bg-card"
        icone={LinkIcon}
        teinte="or"
        titre="Ce lien n'est plus valable"
        description={`Il a peut-être expiré ou été remplacé. Demandez un nouveau lien à votre contact chez ${NOM_AGENCE} : il vous l'enverra par e-mail.`}
      />
    </PageShell>
  );
}

/**
 * Validation sans compte, par lien de partage : la même expérience que
 * l'espace client, pour une seule marque.
 *
 * Aucune session ici : c'est le jeton de l'adresse qui donne accès, relu en
 * base à chaque affichage et à chaque action. Un lien inconnu, révoqué ou
 * expiré affiche une page calme ; jamais de renvoi vers la connexion.
 */
export default async function PageLienPartage({
  params,
  searchParams,
}: {
  params: Promise<{ jeton: string }>;
  searchParams: Promise<{ [cle: string]: string | string[] | undefined }>;
}) {
  const [{ jeton }, parametres] = await Promise.all([params, searchParams]);
  const lien = await acteurDepuisLien(jeton);
  if (!lien) return <LienInvalide />;

  const nom = lireNomRelecteur((await cookies()).get(COOKIE_RELECTEUR)?.value);
  // Le nom donné par la personne signe ses gestes ; à défaut, le libellé du lien.
  const acteur: Acteur = {
    type: "lien",
    lienId: lien.lienId,
    marqueId: lien.marqueId,
    droit: lien.droit,
    nom: nom ?? lien.nom,
  };

  const donnees = await chargerEspace(acteur, lien.marqueId, parametres);
  if (!donnees) return <LienInvalide />;

  // Le nom, demandé une seule fois, avant de montrer les publications.
  if (!nom) {
    const peutValider = donnees.mode === "validation";
    return (
      <PageShell largeur="serree" className="py-8 sm:py-12">
        <div className="mx-auto flex max-w-md flex-col gap-6 rounded-[20px] border border-border bg-card p-5 shadow-arena sm:p-7">
          <div className="flex min-w-0 items-center gap-3.5">
            <AvatarMarque marque={donnees.marque} taille={46} />
            <div className="min-w-0">
              <h1 className="font-display text-2xl leading-tight font-extrabold tracking-[-0.02em] break-words text-foreground">
                {donnees.marque.nom}
              </h1>
              <p className="mt-0.5 text-sm font-medium text-muted-foreground">
                {donnees.nbAValider > 0
                  ? `${pluriel(donnees.nbAValider, "publication")} ${donnees.nbAValider > 1 ? "attendent" : "attend"} votre avis.`
                  : `Vos publications, préparées par ${NOM_AGENCE}.`}
              </p>
            </div>
          </div>
          <FormulaireNom
            action={enregistrerNom.bind(null, jeton)}
            aide={
              peutValider
                ? "Votre nom, pour que l'agence sache qui a validé. Il ne vous sera demandé qu'une fois."
                : "Votre nom, pour que l'agence sache qui lui écrit. Il ne vous sera demandé qu'une fois."
            }
          />
        </div>
      </PageShell>
    );
  }

  // Le jeton est lié aux actions côté serveur : chaque appel le reçoit en
  // argument et le revérifie.
  const actions: ActionsValidation = {
    approuver: approuverParLien.bind(null, jeton),
    demanderModification: demanderModificationParLien.bind(null, jeton),
    commenter: commenterParLien.bind(null, jeton),
    toutApprouver: toutApprouverParLien.bind(null, jeton),
    preparerExemple: preparerExempleParLien.bind(null, jeton),
  };

  return (
    <EspaceMarque
      donnees={donnees}
      base={`/p/${encodeURIComponent(jeton)}`}
      actions={actions}
      bandeau={
        <form
          action={changerNom}
          className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-[14px] bg-navy-50 px-3.5 py-2 text-[13px] text-foreground"
        >
          <UserRound aria-hidden="true" className="size-4 shrink-0 text-navy-500" />
          <p className="min-w-0 flex-1 break-words">
            {donnees.mode === "validation" ? "Vous validez" : "Vous commentez"} en tant que{" "}
            <strong className="font-extrabold">{nom}</strong>.
          </p>
          <button
            type="submit"
            className="-mr-1.5 inline-flex min-h-10 shrink-0 items-center rounded-[10px] px-1.5 text-[13px] font-bold text-info-700 underline-offset-4 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
          >
            Ce n&apos;est pas vous ?
          </button>
        </form>
      }
    />
  );
}
