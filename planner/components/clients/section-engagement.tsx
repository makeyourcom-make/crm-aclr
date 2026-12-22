"use client";

/**
 * Espace « Engagement » de la fiche d'un client (contrat, section 25) : les
 * commentaires et les nouveaux abonnés de tous ses réseaux sociaux, réunis dans
 * une seule liste. Une pastille par compte : un clic l'ajoute à la liste ou
 * l'en retire. Les gestes sont ceux de l'écran « Activité » : demandés ici, ils
 * sont reproduits par le poste dans la fenêtre du compte.
 */
import type { Reseau } from "@myc/planner-prisma";
import { MessagesSquare } from "lucide-react";
import { useMemo, useState } from "react";

import { ListeActivites } from "@planner/components/activites/liste";
import { SuiviEnRetour } from "@planner/components/activites/suivi-en-retour";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { resteATraiter, type ActiviteVue, type CompteSuivi } from "@planner/lib/activites/regles";
import { pluriel } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

export interface CompteEngagement {
  canalId: string;
  reseau: Reseau;
  libelle: string;
  /** Le réglage du suivi ; `null` tant que le passage de ce réseau n'est pas écrit. */
  suivi: CompteSuivi | null;
}

const PAS_ECRIT = "Le suivi des activités n'est pas encore écrit pour ce réseau.";

const CLASSE_CHOIX = "inline-flex h-8 items-center rounded-[10px] px-3 text-[13px] font-bold whitespace-nowrap transition-colors";

export function SectionEngagement({
  marqueNom,
  comptes,
  activites,
  erreurLecture,
}: {
  marqueNom: string;
  comptes: CompteEngagement[];
  activites: ActiviteVue[];
  erreurLecture: string | null;
}) {
  const [masques, setMasques] = useState<ReadonlySet<string>>(new Set());
  const [tout, setTout] = useState(false);

  const basculer = (canalId: string) =>
    setMasques((avant) => {
      const suivant = new Set(avant);
      if (suivant.has(canalId)) suivant.delete(canalId);
      else suivant.add(canalId);
      return suivant;
    });

  const aTraiterParCompte = useMemo(() => {
    const compte = new Map<string, number>();
    for (const a of activites) if (resteATraiter(a)) compte.set(a.canalId, (compte.get(a.canalId) ?? 0) + 1);
    return compte;
  }, [activites]);

  const suivables = comptes.filter((c) => c.suivi !== null);
  const visibles = activites.filter((a) => !masques.has(a.canalId) && (tout || resteATraiter(a)));
  // Tout compte prêt est suivi d'office (demande d'Arthur, 18.12) : seuls ceux qui ne peuvent pas être lus sont signalés.
  const aRelier = suivables.filter((c) => !c.suivi!.pret);

  if (comptes.length === 0) {
    return (
      <EtatVide
        icone={MessagesSquare}
        teinte="violet"
        titre="Aucun réseau social pour ce client"
        description="Ajoute un compte Facebook, Instagram, LinkedIn, TikTok ou YouTube dans l'onglet « Canaux » : ses commentaires et ses abonnés se rangeront ici."
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {erreurLecture && <Encart teinte="or">{erreurLecture}</Encart>}
      {aRelier.length > 0 && (
        <Encart teinte="or">
          <details>
            <summary className="cursor-pointer">
              <span className="font-bold">{pluriel(aRelier.length, "compte ne peut pas être lu", "comptes ne peuvent pas être lus")}</span> : à relier ou reconnecter depuis « Connexions ». Voir la liste
            </summary>
            <p className="mt-2 text-xs leading-relaxed">{aRelier.map((c) => c.libelle).join(", ")}.</p>
          </details>
        </Encart>
      )}

      <SuiviEnRetour comptes={suivables.map((c) => c.suivi!)} />

      <CarteSection
        titre={tout ? "Toutes les activités" : "À traiter"}
        icone={MessagesSquare}
        teinte="violet"
        description={`Avis, commentaires et nouveaux abonnés de ${marqueNom}, tous réseaux réunis. Chaque compte est relu une fois par jour, tout seul.`}
        action={
          <div className="flex flex-wrap items-center gap-1 rounded-[12px] border border-border bg-card p-1" role="group" aria-label="Activités affichées">
            {(
              [
                [false, "À traiter"],
                [true, "Tout"],
              ] as const
            ).map(([valeur, libelle]) => (
              <button
                key={libelle}
                type="button"
                aria-pressed={tout === valeur}
                onClick={() => setTout(valeur)}
                className={cn(CLASSE_CHOIX, tout === valeur ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-navy-50 hover:text-foreground")}
              >
                {libelle}
              </button>
            ))}
          </div>
        }
      >
        <div className="mb-5 flex flex-col gap-2">
          <p className="text-xs font-bold text-muted-foreground">Comptes affichés : clique sur un compte pour l&apos;ajouter à la liste ou l&apos;en retirer.</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Comptes affichés dans la liste">
            {comptes.map((compte) => {
              const ecrit = compte.suivi !== null;
              const affiche = ecrit && !masques.has(compte.canalId);
              const nombre = aTraiterParCompte.get(compte.canalId) ?? 0;
              return (
                <button
                  key={compte.canalId}
                  type="button"
                  aria-pressed={affiche}
                  disabled={!ecrit}
                  title={ecrit ? (compte.suivi!.motif ?? undefined) : PAS_ECRIT}
                  onClick={() => basculer(compte.canalId)}
                  className={cn(
                    "inline-flex h-10 max-w-full items-center gap-2 rounded-[12px] border px-2.5 text-[13px] font-bold transition-colors",
                    affiche ? "border-primary bg-navy-50 text-foreground" : "border-border bg-card text-muted-foreground hover:bg-navy-50/60",
                    !ecrit && "cursor-not-allowed opacity-55 hover:bg-card",
                  )}
                >
                  <PastilleReseau reseau={compte.reseau} taille="sm" className={cn(!affiche && "grayscale")} />
                  <span className="truncate">{compte.libelle}</span>
                  {ecrit ? (
                    nombre > 0 && (
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold tabular-nums text-primary-foreground">
                        {nombre}
                      </span>
                    )
                  ) : (
                    <span className="text-[11px] font-normal">bientôt</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {visibles.length === 0 ? (
          <EtatVide
            icone={MessagesSquare}
            titre={tout ? "Aucune activité relevée" : "Rien à traiter"}
            description={
              suivables.length === 0
                ? "Le suivi n'est pas encore écrit pour les réseaux de ce client."
                : masques.size > 0 && activites.some((a) => masques.has(a.canalId))
                  ? "Des comptes sont retirés de la liste : clique sur leur pastille pour les afficher."
                  : "Les nouveaux avis, commentaires et abonnés apparaîtront ici après le prochain passage."
            }
          />
        ) : (
          <ListeActivites
            activites={visibles}
            comptes={comptes.map((c) => ({ canalId: c.canalId, reseau: c.reseau, libelle: c.libelle, marque: marqueNom, sansSuiviEnRetour: c.suivi?.sansSuiviEnRetour ?? null, sansAime: c.suivi?.sansAime ?? null }))}
          />
        )}
      </CarteSection>

    </div>
  );
}
