import { getImpersonation } from "@/lib/session";
import { AccordApercu } from "@planner/components/commun/accord-apercu";
import { BandeauApercu } from "@planner/components/commun/bandeau-apercu";
import { BandeauMode } from "@planner/components/commun/bandeau-mode";
import { apercuCourant, exigerClient } from "@planner/lib/session";

import { NavProduction } from "./crm-nav";

/**
 * Rubrique « Production » du CRM : le MYC Planner, intégré.
 *
 * Connexion unique : la session du CRM suffit (planner/auth-crm.ts retrouve le
 * compte Planner de même e-mail). Sans compte Planner actif : /planner-acces.
 * Sans compte CRM : session « Production seule » (lib/production).
 *
 * Ce cadre porte AUSSI /planner/espace (l'espace client, qui a sa propre
 * coquille dans le Planner). Il ne doit donc jamais appeler exigerEquipe() :
 * pendant un aperçu « Voir comme » d'un contact client, elle renvoie vers
 * /planner/espace, donc vers ce même cadre, sans fin (page blanche du
 * 21.12.2026). Chaque page de l'équipe appelle elle-même exigerEquipe() ou
 * exigerAdmin().
 *
 * Écrit pour le CRM : jamais écrasé par scripts/sync-planner.mjs.
 */
export default async function LayoutProduction({ children }: { children: React.ReactNode }) {
  const [acteur, apercu, endosse] = await Promise.all([exigerClient(), apercuCourant(), getImpersonation()]);
  // Vue complète d'un collaborateur : le bandeau du CRM, en haut, suffit.
  const bandeau = endosse ? (
    <AccordApercu cibleId={apercu?.cible.id ?? ""} />
  ) : (
    <BandeauApercu auDessusDesOnglets />
  );

  // Le contact client lui-même, connecté à son espace.
  if (acteur.role === "CLIENT" && !apercu) {
    return <div className="mx-auto w-full max-w-5xl min-w-0">{children}</div>;
  }

  // Aperçu d'un contact client : son espace seul, sans la barre de l'équipe.
  if (acteur.role === "CLIENT") {
    return (
      <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col">
        <p className="mx-4 mt-4 rounded-[14px] bg-info-50 px-4 py-3 text-sm text-info-700">
          Ce client n&apos;est pas encore relié à une entreprise du CRM : tu vois seulement ses publications, sans
          contrat ni factures. Le menu du CRM est le tien, il ne le voit pas.
        </p>
        {children}
        {bandeau}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col">
      <NavProduction role={acteur.role} />
      <BandeauMode />
      {apercu && !endosse && (
        <p className="mx-4 mt-4 rounded-[14px] bg-info-50 px-4 py-3 text-sm text-info-700 md:mx-6">
          {apercu.cible.nom} n&apos;a pas de compte CRM : sa vue complète est cette rubrique Production. Le menu du
          CRM est le tien, cette personne ne le voit pas.
        </p>
      )}
      {children}
      {bandeau}
    </div>
  );
}
