/**
 * Réglages, section « Journal d'activité » : qui a fait quoi, et quand.
 * L'historique des publications et des clients et le journal des connexions
 * sont réunis du plus récent au plus ancien, avec un filtre par client et par
 * personne. Les filtres voyagent dans l'adresse (formulaire sans script).
 * Composant serveur.
 */
import { ChevronRight, History, ListFilter, RotateCcw } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import { CarteSection } from "@planner/components/commun/carte-section";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { CLASSE_LIBELLE, CLASSE_LISTE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { formatDateHeure } from "@planner/lib/format";
import { LIBELLES_ROLE } from "@planner/lib/labels";
import { lienClient, lienPublication, lienReglages } from "@planner/lib/pilotage/liens";
import type { ChoixFiltresActivite, PageActivite } from "@planner/lib/pilotage/types";

/** Valeur du filtre « personne » pour les gestes automatiques (lib/pilotage/reglages.ts). */
const PERSONNE_MOTEUR = "moteur";

export function CarteJournalActivite({
  journal,
  choix,
  filtres,
}: {
  journal: PageActivite;
  choix: ChoixFiltresActivite;
  filtres: { client: string | null; personne: string | null; suite: string | null };
}) {
  const filtre = Boolean(filtres.client || filtres.personne);
  const equipe = choix.personnes.filter((p) => p.role !== "CLIENT");
  const contacts = choix.personnes.filter((p) => p.role === "CLIENT");

  return (
    <CarteSection
      id="journal-d-activite"
      titre="Journal d'activité"
      icone={History}
      teinte="violet"
      description="Publications, validations, clients et connexions : qui a fait quoi, du plus récent au plus ancien."
    >
      <Form
        action="/planner/reglages"
        className="mb-4 grid gap-3 rounded-[14px] bg-navy-50/70 p-3.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
      >
        <input type="hidden" name="section" value="activite" />
        <div className="min-w-0">
          <label htmlFor="filtre-client" className={CLASSE_LIBELLE}>
            Client
          </label>
          <select
            id="filtre-client"
            name="client"
            defaultValue={filtres.client ?? ""}
            className={CLASSE_LISTE}
          >
            <option value="">Tous les clients</option>
            {choix.marques.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nom}
                {m.archive ? " (archivé)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="filtre-personne" className={CLASSE_LIBELLE}>
            Personne
          </label>
          <select
            id="filtre-personne"
            name="personne"
            defaultValue={filtres.personne ?? ""}
            className={CLASSE_LISTE}
          >
            <option value="">Tout le monde</option>
            <option value={PERSONNE_MOTEUR}>Gestes automatiques (moteur)</option>
            {equipe.length > 0 && (
              <optgroup label="Équipe">
                {equipe.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nom} · {LIBELLES_ROLE[p.role]}
                    {p.actif ? "" : " (désactivé)"}
                  </option>
                ))}
              </optgroup>
            )}
            {contacts.length > 0 && (
              <optgroup label="Contacts des clients">
                {contacts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nom}
                    {p.actif ? "" : " (désactivé)"}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <div className="flex gap-2">
          <Button type="submit" size="lg" className="flex-1 sm:flex-none">
            <ListFilter aria-hidden="true" />
            Filtrer
          </Button>
          {filtre && (
            <Link
              href={lienReglages("activite")}
              className={buttonVariants({ variant: "outline", size: "lg" })}
            >
              <RotateCcw aria-hidden="true" />
              Tout afficher
            </Link>
          )}
        </div>
      </Form>

      {journal.lignes.length === 0 ? (
        <EtatVide
          icone={History}
          teinte="violet"
          titre={filtre ? "Rien pour ce filtre" : "Aucune activité pour l'instant"}
          description={
            filtre
              ? "Aucune action enregistrée ne correspond. Élargis la recherche pour tout revoir."
              : "Les actions de l'équipe, des clients et du moteur s'inscriront ici au fil de l'eau."
          }
          action={
            filtre ? (
              <Link
                href={lienReglages("activite")}
                className={buttonVariants({ variant: "default", size: "lg" })}
              >
                Tout afficher
              </Link>
            ) : (
              <Link
                href="/planner/publications/nouvelle"
                className={buttonVariants({ variant: "default", size: "lg" })}
              >
                Écrire une publication
              </Link>
            )
          }
        />
      ) : (
        <ol aria-label="Activité" className="flex flex-col divide-y divide-border/70">
          {journal.lignes.map((ligne) => (
            <li
              key={ligne.cle}
              className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-baseline sm:gap-4"
            >
              <time
                dateTime={ligne.quand}
                className="shrink-0 text-xs font-bold text-muted-foreground tabular-nums sm:w-32"
              >
                {formatDateHeure(ligne.quand)}
              </time>
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-snug break-words text-foreground">
                  <span className="font-extrabold">{ligne.qui}</span>
                  <span aria-hidden="true" className="text-subtle">
                    {" · "}
                  </span>
                  <span className="sr-only"> : </span>
                  {ligne.quoi}
                  {ligne.precision && (
                    <span className="text-muted-foreground"> ({ligne.precision})</span>
                  )}
                </p>
                {(ligne.marque || ligne.publication) && (
                  <p className="mt-0.5 text-xs leading-snug font-semibold break-words text-muted-foreground">
                    {ligne.marque && (
                      <Link
                        href={lienClient(ligne.marque.id)}
                        className="rounded-[4px] underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
                      >
                        {ligne.marque.nom}
                      </Link>
                    )}
                    {ligne.marque && ligne.publication && " · "}
                    {ligne.publication && (
                      <Link
                        href={lienPublication(ligne.publication.id)}
                        className="rounded-[4px] text-info-700 underline-offset-4 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
                      >
                        {ligne.publication.nom}
                      </Link>
                    )}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {(journal.suite || filtres.suite) && (
        <nav
          aria-label="Pages du journal d'activité"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4"
        >
          {filtres.suite ? (
            <Link
              href={lienReglages("activite", { client: filtres.client, personne: filtres.personne })}
              className={buttonVariants({ variant: "outline", size: "lg" })}
            >
              <RotateCcw aria-hidden="true" />
              Revenir au plus récent
            </Link>
          ) : (
            <span />
          )}
          {journal.suite ? (
            <Link
              href={lienReglages("activite", {
                client: filtres.client,
                personne: filtres.personne,
                suite: journal.suite,
              })}
              className={buttonVariants({ variant: "outline", size: "lg" })}
            >
              Plus anciens
              <ChevronRight aria-hidden="true" />
            </Link>
          ) : (
            <p className="text-[13px] font-bold text-muted-foreground">Fin du journal.</p>
          )}
        </nav>
      )}
    </CarteSection>
  );
}
