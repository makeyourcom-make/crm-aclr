/**
 * Réglages, section « E-mails » : le mode d'envoi actif et le journal des
 * messages (date, destinataire, sujet, envoyé ou simulé, erreur), paginé.
 * En mode essai ce journal contient des liens de connexion : il n'existe que
 * sur cette page, réservée à l'administrateur. Composants serveur.
 */
import { ChevronLeft, ChevronRight, CircleCheck, CircleX, FlaskConical, Inbox, Mail } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { Cellule, Rangee, Tableau } from "@planner/components/pilotage/tableau";
import { buttonVariants } from "@planner/components/ui/button";
import type { ModeEmailActif } from "@planner/lib/config";
import { formatDateHeure, pluriel } from "@planner/lib/format";
import { lienReglages } from "@planner/lib/pilotage/liens";
import type { LigneEmail, PageEmails } from "@planner/lib/pilotage/types";
import { cn } from "@planner/lib/utils";

const ISSUES: Record<
  LigneEmail["issue"],
  { libelle: string; classes: string; icone: typeof CircleCheck }
> = {
  simule: { libelle: "Simulé", classes: "bg-gold-50 text-gold-700", icone: FlaskConical },
  envoye: { libelle: "Envoyé", classes: "bg-win-50 text-win-700", icone: CircleCheck },
  echec: { libelle: "Non envoyé", classes: "bg-alert-50 text-alert-700", icone: CircleX },
};

export function CarteModeEmail({
  mode,
  choix,
}: {
  mode: ModeEmailActif;
  /** Le formulaire qui change le mode d'envoi (composant client fourni par la page). */
  choix: ReactNode;
}) {
  const essai = mode === "essai";
  return (
    <CarteSection
      id="mode-des-e-mails"
      titre="Envoi des e-mails"
      icone={Mail}
      teinte={essai ? "or" : "vert"}
      description={essai ? "Mode essai actif." : "Envoi réel actif."}
    >
      <div className="flex flex-col gap-3 text-[13px] leading-relaxed text-foreground">
        {essai ? (
          <p>
            Aucun e-mail ne part : invitations, liens de connexion, demandes de validation et
            alertes sont seulement écrits dans le journal ci-dessous. Pour faire entrer un client
            pendant les essais, ouvre l&apos;aperçu de son message et copie son lien de connexion.
          </p>
        ) : (
          <p>
            Les e-mails partent pour de vrai vers les clients et l&apos;équipe. Le journal garde la
            trace de chaque envoi ; les liens de connexion y sont masqués.
          </p>
        )}
        {choix}
      </div>
    </CarteSection>
  );
}

function Pagination({ page, nbPages }: { page: number; nbPages: number }) {
  if (nbPages <= 1) return null;
  const classe = cn(buttonVariants({ variant: "outline", size: "lg" }), "flex-1 sm:flex-none");
  const inactif = cn(classe, "pointer-events-none opacity-50");
  return (
    <nav
      aria-label="Pages du journal des e-mails"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4"
    >
      {page > 1 ? (
        <Link href={lienReglages("emails", { page: page - 1 > 1 ? page - 1 : null })} className={classe}>
          <ChevronLeft aria-hidden="true" />
          Plus récents
        </Link>
      ) : (
        <span aria-disabled="true" className={inactif}>
          <ChevronLeft aria-hidden="true" />
          Plus récents
        </span>
      )}
      <p className="order-first w-full text-center text-[13px] font-bold text-muted-foreground sm:order-none sm:w-auto">
        Page {page} sur {nbPages}
      </p>
      {page < nbPages ? (
        <Link href={lienReglages("emails", { page: page + 1 })} className={classe}>
          Plus anciens
          <ChevronRight aria-hidden="true" />
        </Link>
      ) : (
        <span aria-disabled="true" className={inactif}>
          Plus anciens
          <ChevronRight aria-hidden="true" />
        </span>
      )}
    </nav>
  );
}

export function CarteJournalEmails({
  journal,
  mode,
  apercu,
}: {
  journal: PageEmails;
  mode: ModeEmailActif;
  /** Bouton d'aperçu d'un message (composant client fourni par la page). */
  apercu: (email: LigneEmail) => ReactNode;
}) {
  return (
    <CarteSection
      id="journal-des-e-mails"
      titre="Journal des e-mails"
      icone={Inbox}
      teinte="bleu"
      description={
        journal.total > 0
          ? `${pluriel(journal.total, "message")}, du plus récent au plus ancien.`
          : undefined
      }
    >
      {mode === "essai" && journal.total > 0 && (
        <Encart teinte="or" className="mb-4">
          <p>
            Ces messages contiennent des liens de connexion valables. Ne partage ni cette page ni
            une capture de son contenu.
          </p>
        </Encart>
      )}

      {journal.emails.length === 0 ? (
        <EtatVide
          icone={Inbox}
          teinte="bleu"
          titre="Aucun e-mail pour l'instant"
          description="Le premier apparaîtra ici dès qu'un contact sera invité ou qu'une publication sera envoyée en validation."
          action={
            <Link href="/planner/clients" className={buttonVariants({ variant: "default", size: "lg" })}>
              Inviter un contact client
            </Link>
          }
        />
      ) : (
        <Tableau
          libelle="Journal des e-mails"
          colonnes={[
            { titre: "Date" },
            { titre: "Destinataire" },
            { titre: "Sujet" },
            { titre: "Envoi" },
            { titre: "Aperçu", className: "text-right" },
          ]}
        >
          {journal.emails.map((email) => {
            const issue = ISSUES[email.issue];
            const Icone = issue.icone;
            return (
              <Rangee
                key={email.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1"
              >
                <Cellule
                  titre="Date"
                  sansTitre
                  className="order-2 col-span-2 text-xs font-bold whitespace-nowrap text-muted-foreground tabular-nums md:text-sm md:text-foreground"
                >
                  {formatDateHeure(email.quand)}
                </Cellule>
                <Cellule
                  titre="Destinataire"
                  sansTitre
                  className="order-3 col-span-2 text-xs text-muted-foreground md:max-w-56 md:text-sm md:text-foreground"
                >
                  <span className="md:hidden">Pour </span>
                  {email.destinataire}
                </Cellule>
                <Cellule
                  titre="Sujet"
                  sansTitre
                  className="order-1 col-span-2 font-extrabold text-foreground md:font-semibold"
                >
                  {email.sujet || "(sans sujet)"}
                </Cellule>
                <Cellule titre="Envoi" sansTitre className="order-4 mt-1 md:mt-0">
                  <span
                    className={cn(
                      "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold whitespace-nowrap",
                      issue.classes,
                    )}
                  >
                    <Icone aria-hidden="true" className="size-3.5" />
                    {issue.libelle}
                  </span>
                  {email.erreur && (
                    <span className="mt-1 block text-xs leading-relaxed font-semibold text-alert-700">
                      {email.erreur}
                    </span>
                  )}
                </Cellule>
                <Cellule titre="Aperçu" sansTitre className="order-5 mt-1 md:mt-0 md:text-right">
                  {apercu(email)}
                </Cellule>
              </Rangee>
            );
          })}
        </Tableau>
      )}

      <Pagination page={journal.page} nbPages={journal.nbPages} />
    </CarteSection>
  );
}
