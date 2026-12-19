/**
 * Onglet « Accès » de la fiche d'un client (contrat section 30) : un seul endroit
 * pour voir qui a accès à ce client, et le gérer. Blocs empilés :
 *   1. Équipe — vue en lecture seule des administrateurs et collaborateurs qui
 *      ont accès à ce client (rôle + état de connexion). Admin uniquement.
 *   2. Contacts du client — une seule fenêtre « Inviter une personne » avec le
 *      même choix de rôle que la page Équipe (Collaborateur, Administrateur,
 *      Client) ; un collaborateur ne voit que « Client ». La liste gère les
 *      contacts (droit, renvoi, retrait).
 *   3. Lien de validation sans compte — un lien jetable à partager.
 * Remplace les anciens onglets « Contacts » et « Lien de validation ».
 */
import { SectionContacts } from "@planner/components/clients/section-contacts";
import { SectionEquipeAcces } from "@planner/components/clients/section-equipe-acces";
import { SectionLiens } from "@planner/components/clients/section-liens";
import type { CompteEquipe, ContactVue } from "@planner/lib/comptes";
import type { LienPartageVue } from "@planner/lib/marques/vues";

export function SectionAcces({
  marqueId,
  nomClient,
  archive,
  peutInviterEquipe,
  equipe,
  equipeErreur,
  contacts,
  contactsErreur,
  liens,
  liensErreur,
}: {
  marqueId: string;
  nomClient: string;
  archive: boolean;
  /** L'acteur est administrateur : la fenêtre propose aussi Collaborateur et Administrateur. */
  peutInviterEquipe: boolean;
  /** Équipe ayant accès à ce client (admin uniquement) ; null pour un collaborateur. */
  equipe: CompteEquipe[] | null;
  equipeErreur: string | null;
  contacts: ContactVue[];
  contactsErreur: string | null;
  liens: LienPartageVue[];
  liensErreur: string | null;
}) {
  return (
    <div className="space-y-5">
      {equipe !== null && (
        <SectionEquipeAcces marqueId={marqueId} membres={equipe} erreurLecture={equipeErreur} />
      )}
      <SectionContacts
        marqueId={marqueId}
        nomClient={nomClient}
        contacts={contacts}
        estAdmin={peutInviterEquipe}
        archive={archive}
        erreurLecture={contactsErreur}
      />
      <SectionLiens
        marqueId={marqueId}
        nomClient={nomClient}
        archive={archive}
        liens={liens}
        erreurLecture={liensErreur}
      />
    </div>
  );
}
