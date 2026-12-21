import { BandeauApercu } from "@planner/components/commun/bandeau-apercu";
import { BandeauMode } from "@planner/components/commun/bandeau-mode";
import { exigerClient } from "@planner/lib/session";

import { NavProduction } from "./crm-nav";

/**
 * Rubrique « Production » du CRM : le MYC Planner, intégré.
 *
 * Connexion unique : la session du CRM suffit (planner/auth-crm.ts retrouve le
 * compte Planner de même e-mail). Sans compte Planner actif : /planner-acces.
 * Le moteur de publication, le poste et les fenêtres connectées continuent de
 * tourner sur planner.makeyourcom.ch, sur la même base : rien n'est à
 * reconnecter.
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
  const acteur = await exigerClient();

  // Aperçu d'un contact client : son espace seul, sans la barre de l'équipe.
  if (acteur.role === "CLIENT") {
    return (
      <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col">
        {children}
        <BandeauApercu auDessusDesOnglets />
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col">
      <NavProduction role={acteur.role} />
      <BandeauMode />
      {children}
      <BandeauApercu auDessusDesOnglets />
    </div>
  );
}
