import type { DroitClient } from "@myc/planner-prisma";
import { Building2, Contact, FlaskConical, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EntetePage } from "@planner/components/commun/entete-page";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PageShell } from "@planner/components/commun/page-shell";
import { BoutonInviter } from "@planner/components/equipe/bouton-inviter";
import { LigneContact, LigneMembre } from "@planner/components/equipe/ligne-compte";
import { buttonVariants } from "@planner/components/ui/button";
import { listerComptesEquipe, type CompteEquipe } from "@planner/lib/comptes";
import { modeEmailActif } from "@planner/lib/reglages";
import { COULEUR_MARQUE_PAR_DEFAUT } from "@planner/lib/couleurs";
import { pluriel } from "@planner/lib/format";
import { listerMarques } from "@planner/lib/publications/requetes";
import { exigerAdmin } from "@planner/lib/session";

export const metadata: Metadata = { title: "Équipe" };

interface GroupeContacts {
  id: string;
  nom: string;
  couleur: string;
  logoUrl: string | null;
  archive: boolean;
  contacts: { compte: CompteEquipe; droit: DroitClient }[];
}

/**
 * Équipe et contacts (administrateur uniquement).
 *
 *  - « Équipe » : les comptes de l'agence, leur rôle, leurs clients, leur état ;
 *  - « Contacts des clients » : les personnes qui valident ou consultent,
 *    rangées par client. Elles s'invitent ici (« Inviter un membre », rôle
 *    Client) ou depuis la fiche du client ; ici, on les voit, on les
 *    désactive, on leur renvoie une invitation.
 *
 * Sur chaque ligne (collaborateur ou contact), le bouton « Modifier les
 * clients » ajoute ou enlève des clients à tout moment.
 */
export default async function PageEquipe() {
  // Réservé à l'administrateur : un collaborateur est renvoyé au tableau de bord.
  const acteur = await exigerAdmin();
  const [comptes, marques] = await Promise.all([
    listerComptesEquipe(acteur),
    listerMarques(acteur, { avecArchives: true }),
  ]);

  const equipe = comptes.filter((c) => c.role !== "CLIENT");
  const contacts = comptes.filter((c) => c.role === "CLIENT");
  const marquesAChoisir = marques.filter((m) => !m.archive).map((m) => ({ id: m.id, nom: m.nom }));

  // Contacts rangés par client ; un contact de deux clients apparaît deux fois.
  const fiches = new Map(marques.map((m) => [m.id, m]));
  const groupes = new Map<string, GroupeContacts>();
  for (const compte of contacts) {
    for (const marque of compte.marques) {
      const fiche = fiches.get(marque.id);
      const groupe = groupes.get(marque.id) ?? {
        id: marque.id,
        nom: marque.nom,
        couleur: fiche?.couleur ?? COULEUR_MARQUE_PAR_DEFAUT,
        logoUrl: fiche?.logoUrl ?? null,
        archive: fiche?.archive ?? false,
        contacts: [],
      };
      groupe.contacts.push({ compte, droit: marque.droit });
      groupes.set(marque.id, groupe);
    }
  }
  const parClient = [...groupes.values()].sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  const sansClient = contacts.filter((c) => c.marques.length === 0);

  const enAttente = equipe.filter((c) => c.actif && c.invitationEnAttente).length;
  const description = [
    pluriel(equipe.length, "personne"),
    enAttente > 0 ? `${pluriel(enAttente, "invitation")} en attente` : null,
    pluriel(contacts.length, "contact", "contacts"),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PageShell largeur="large">
      <EntetePage
        titre="Équipe"
        icone={Users}
        teinte="vert"
        description={description}
        actions={<BoutonInviter marques={marquesAChoisir} />}
      />

      <div className="space-y-6">
        {(await modeEmailActif()) === "essai" && (
          <Encart teinte="or" icone={FlaskConical} titre="Les e-mails ne partent pas pour de vrai">
            <p>
              L&apos;outil est en mode essai : une invitation est préparée mais n&apos;arrive dans
              aucune boîte. Tu la retrouves, avec son lien, dans le journal des e-mails des{" "}
              <Link href="/planner/reglages" className="font-bold text-foreground underline underline-offset-2">
                réglages
              </Link>
              .
            </p>
          </Encart>
        )}

        <CarteSection
          id="equipe"
          titre="Équipe"
          icone={Users}
          teinte="vert"
          description="Les personnes de l'agence qui préparent et publient."
        >
          <ul className="divide-y divide-border" aria-label="Membres de l'équipe">
            {equipe.map((compte) => (
              <LigneMembre
                key={compte.id}
                compte={compte}
                estMoi={compte.id === acteur.id}
                marques={marquesAChoisir}
              />
            ))}
          </ul>
          {equipe.length === 1 && (
            <p className="mt-2 border-t border-border pt-4 text-[13px] leading-relaxed text-muted-foreground">
              Tu es la seule personne de l&apos;équipe pour l&apos;instant. Invite un collègue : il
              recevra un e-mail pour choisir son mot de passe.
            </p>
          )}
        </CarteSection>

        <CarteSection
          id="contacts"
          titre="Contacts des clients"
          icone={Contact}
          teinte="bleu"
          description="Les personnes qui valident ou consultent les publications de leur entreprise."
        >
          {contacts.length === 0 ? (
            <EtatVide
              icone={Contact}
              teinte="bleu"
              titre="Aucun contact pour l'instant"
              description="Pour inviter une personne de chez un client, clique sur « Inviter un membre » et choisis le rôle Client : elle reçoit un lien pour entrer dans son espace, sans mot de passe. Tu peux aussi le faire depuis la fiche du client."
              action={
                <Link href="/planner/clients" className={buttonVariants({ size: "lg" })}>
                  <Building2 aria-hidden="true" />
                  Ouvrir les clients
                </Link>
              }
            />
          ) : (
            <div className="space-y-6">
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                Pour inviter un contact, clique sur « Inviter un membre » et choisis le rôle
                Client. Pour lui ajouter ou lui enlever une entreprise, ou changer ce qu&apos;il
                peut y faire, clique sur « Modifier les clients » sur sa ligne.
              </p>

              {parClient.map((groupe) => (
                <section key={groupe.id} aria-labelledby={`client-${groupe.id}`}>
                  <h3 id={`client-${groupe.id}`} className="flex min-w-0 items-center gap-2.5">
                    <AvatarMarque marque={groupe} taille={28} />
                    <Link
                      href={`/planner/clients/${groupe.id}`}
                      className="inline-flex min-h-10 min-w-0 items-center rounded-[8px] text-sm font-extrabold break-words text-foreground underline-offset-4 hover:underline"
                    >
                      {groupe.nom}
                    </Link>
                    {groupe.archive && (
                      <span className="rounded-full bg-navy-100 px-2 py-0.5 text-[11px] font-bold text-navy-700">
                        archivé
                      </span>
                    )}
                    <span className="shrink-0 text-xs font-medium text-muted-foreground">
                      {pluriel(groupe.contacts.length, "contact")}
                    </span>
                  </h3>
                  <ul className="mt-1 divide-y divide-border" aria-label={`Contacts de ${groupe.nom}`}>
                    {groupe.contacts.map(({ compte, droit }) => (
                      <LigneContact
                        key={compte.id}
                        compte={compte}
                        droit={droit}
                        marques={marquesAChoisir}
                      />
                    ))}
                  </ul>
                </section>
              ))}

              {sansClient.length > 0 && (
                <section aria-labelledby="contacts-sans-client">
                  <h3 id="contacts-sans-client" className="text-sm font-extrabold text-foreground">
                    Sans client
                  </h3>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                    Ces personnes ont été retirées de leur dernier client : elles ne voient plus
                    aucune publication. Pour leur redonner un accès, clique sur « Attribuer des
                    clients » sur leur ligne.
                  </p>
                  <ul className="mt-1 divide-y divide-border" aria-label="Contacts sans client">
                    {sansClient.map((compte) => (
                      <LigneContact
                        key={compte.id}
                        compte={compte}
                        droit={null}
                        marques={marquesAChoisir}
                      />
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </CarteSection>
      </div>
    </PageShell>
  );
}
