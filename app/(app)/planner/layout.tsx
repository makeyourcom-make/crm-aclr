import { BandeauApercu } from "@planner/components/commun/bandeau-apercu";
import { BandeauMode } from "@planner/components/commun/bandeau-mode";
import { exigerEquipe } from "@planner/lib/session";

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
 * Écrit pour le CRM : jamais écrasé par scripts/sync-planner.mjs.
 */
export default async function LayoutProduction({ children }: { children: React.ReactNode }) {
  const acteur = await exigerEquipe();
  return (
    <div className="flex min-w-0 flex-col">
      <NavProduction role={acteur.role} />
      <BandeauMode />
      {children}
      <BandeauApercu auDessusDesOnglets />
    </div>
  );
}
