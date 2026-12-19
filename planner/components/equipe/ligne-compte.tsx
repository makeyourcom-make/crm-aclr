/**
 * Une ligne de la page « Équipe » : un membre de l'équipe ou un contact
 * client. Sur téléphone, les informations s'empilent ; dès 1024 px, elles se
 * rangent en colonnes. Composant serveur ; seul le menu d'actions est
 * interactif.
 */
import type { DroitClient } from "@myc/planner-prisma";

import { AvatarInitiales, teintePourRole } from "@planner/components/commun/avatar-initiales";
import { BoutonClients } from "@planner/components/equipe/bouton-clients";
import { BoutonVoirComme } from "@planner/components/equipe/bouton-voir-comme";
import type { MarqueAChoisir } from "@planner/components/equipe/dialogue-membre";
import { MenuCompte } from "@planner/components/equipe/menu-compte";
import { PastilleEtatCompte } from "@planner/components/equipe/pastille-etat";
import { etatCompte } from "@planner/lib/comptes/regles";
import type { CompteEquipe } from "@planner/lib/comptes/types";
import { formatDateHeure, formatRelatif, pluriel } from "@planner/lib/format";
import { DESCRIPTIONS_DROIT, LIBELLES_DROIT, LIBELLES_ROLE } from "@planner/lib/labels";
import { cn } from "@planner/lib/utils";

const GRILLE =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 px-1 py-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.4fr)_minmax(0,1fr)_10.5rem_auto] lg:gap-x-5 lg:py-3.5";

function DerniereConnexion({ compte }: { compte: CompteEquipe }) {
  if (!compte.derniereConnexionLe) {
    return <span className="text-[13px] font-medium text-muted-foreground">Jamais connecté</span>;
  }
  return (
    <span
      className="text-[13px] font-medium text-muted-foreground"
      title={`Dernière connexion le ${formatDateHeure(compte.derniereConnexionLe)}`}
    >
      Connexion {formatRelatif(compte.derniereConnexionLe)}
    </span>
  );
}

function Identite({ compte, estMoi }: { compte: CompteEquipe; estMoi: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <AvatarInitiales nom={compte.nom} teinte={teintePourRole(compte.role)} />
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm leading-tight font-bold text-foreground">
          <span className="min-w-0 break-words">{compte.nom}</span>
          {estMoi && (
            <span className="rounded-full bg-navy-100 px-2 py-0.5 text-[11px] font-bold text-navy-700">
              toi
            </span>
          )}
        </p>
        <p className="mt-0.5 text-[13px] wrap-anywhere text-muted-foreground">{compte.email}</p>
      </div>
    </div>
  );
}

function versMenu(compte: CompteEquipe) {
  return {
    id: compte.id,
    nom: compte.nom,
    email: compte.email,
    role: compte.role,
    actif: compte.actif,
    bloque: compte.bloque,
    etat: etatCompte(compte),
    toutesLesMarques: compte.toutesLesMarques,
    marques: compte.marques.map((m) => ({ id: m.id, nom: m.nom })),
  };
}

/** Ce que la fenêtre « Clients de … » a besoin de savoir d'un compte. */
function versClients(compte: CompteEquipe, role: "COLLABORATEUR" | "CLIENT") {
  return {
    id: compte.id,
    nom: compte.nom,
    role,
    toutesLesMarques: role === "COLLABORATEUR" && compte.toutesLesMarques,
    marques: compte.marques.map((m) => ({ id: m.id, droit: m.droit })),
  };
}

function nomsAttribues(compte: CompteEquipe) {
  return compte.marques.map((m) => ({ id: m.id, nom: m.nom }));
}

/** Accès d'un membre de l'équipe, en une phrase courte. */
function acces(compte: CompteEquipe): string {
  if (compte.role === "ADMIN" || compte.toutesLesMarques) return "Tous les clients";
  if (compte.marques.length === 0) return "Aucun client attribué";
  const noms = compte.marques.map((m) => m.nom);
  const visibles = noms.slice(0, 3).join(", ");
  return noms.length > 3
    ? `${pluriel(noms.length, "client")} : ${visibles} et ${noms.length - 3} de plus`
    : visibles;
}

export function LigneMembre({
  compte,
  estMoi,
  marques,
}: {
  compte: CompteEquipe;
  estMoi: boolean;
  marques: MarqueAChoisir[];
}) {
  return (
    <li className={cn(GRILLE, !compte.actif && "opacity-80")}>
      <Identite compte={compte} estMoi={estMoi} />
      <div className="flex items-center gap-2 lg:order-last">
        {/* L'œil : voir le Planner comme cette personne. Un administrateur voit la même chose que toi. */}
        {compte.role === "COLLABORATEUR" && compte.actif && (
          <BoutonVoirComme userId={compte.id} nom={compte.nom} />
        )}
        <MenuCompte compte={versMenu(compte)} estMoi={estMoi} marques={marques} />
      </div>
      <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 lg:contents">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] leading-snug">
          <p className="min-w-0">
            <span className="font-bold text-foreground">{LIBELLES_ROLE[compte.role]}</span>
            <span className="text-muted-foreground">
              {" · "}
              <span title={compte.marques.map((m) => m.nom).join(", ") || undefined}>
                {acces(compte)}
              </span>
            </span>
          </p>
          {/* Un administrateur voit toujours tout : rien à attribuer. */}
          {compte.role === "COLLABORATEUR" && (
            <BoutonClients
              compte={versClients(compte, "COLLABORATEUR")}
              clients={marques}
              nomsAttribues={nomsAttribues(compte)}
            />
          )}
        </div>
        <DerniereConnexion compte={compte} />
        <PastilleEtatCompte etat={etatCompte(compte)} />
      </div>
    </li>
  );
}

export function LigneContact({
  compte,
  droit,
  marques,
}: {
  compte: CompteEquipe;
  /** Son droit sur le client du groupe affiché ; null s'il ne suit aucun client. */
  droit: DroitClient | null;
  marques: MarqueAChoisir[];
}) {
  return (
    <li className={cn(GRILLE, !compte.actif && "opacity-80")}>
      <Identite compte={compte} estMoi={false} />
      <div className="flex items-center gap-2 lg:order-last">
        {/* L'œil : voir l'espace client tel que ce contact le voit. */}
        {compte.actif && <BoutonVoirComme userId={compte.id} nom={compte.nom} />}
        <MenuCompte compte={versMenu(compte)} />
      </div>
      <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-2 lg:contents">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] leading-snug">
          {droit ? (
            <span className="font-bold text-foreground" title={DESCRIPTIONS_DROIT[droit]}>
              {LIBELLES_DROIT[droit]}
            </span>
          ) : (
            <span className="font-medium text-muted-foreground">Ne voit aucune publication</span>
          )}
          <BoutonClients
            compte={versClients(compte, "CLIENT")}
            clients={marques}
            nomsAttribues={nomsAttribues(compte)}
          />
        </div>
        <DerniereConnexion compte={compte} />
        <PastilleEtatCompte etat={etatCompte(compte)} />
      </div>
    </li>
  );
}
