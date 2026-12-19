"use client";

/**
 * Fiche d'un client, onglet « Marque » (contrat, section 43) : ce que l'équipe
 * et Claude doivent savoir avant d'écrire pour lui.
 */
import { BookOpenText, Loader2, Sparkles } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { enregistrerFiche } from "@/app/(app)/planner/clients/actions-fiche-marque";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { FICHE_VIDE, RUBRIQUE_MAX, RUBRIQUES, type FicheMarque } from "@planner/lib/fiche-marque/regles";
import { formatDateHeure } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

interface SectionFicheMarqueProps {
  marqueId: string;
  fiche: FicheMarque | null;
  erreurLecture: string | null;
}

export function SectionFicheMarque({ marqueId, fiche: initiale, erreurLecture }: SectionFicheMarqueProps) {
  const id = useId();
  const [fiche, setFiche] = useState(initiale);
  const [contenu, setContenu] = useState(initiale?.contenu ?? FICHE_VIDE);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  const enregistre = fiche?.contenu ?? FICHE_VIDE;
  const change = RUBRIQUES.some(({ cle }) => contenu[cle].trim() !== enregistre[cle]);
  const aRelire = fiche !== null && !fiche.relue;

  function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    demarrer(async () => {
      const resultat = await enregistrerFiche({ marqueId, donnees: { contenu, version: fiche?.modifieLe ?? null } });
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        return;
      }
      setFiche(resultat.fiche);
      setContenu(resultat.fiche.contenu);
      toast.success("Fiche enregistrée. Claude s'en servira dès maintenant.");
    });
  }

  return (
    <CarteSection
      id="fiche-marque"
      titre="Fiche de marque"
      icone={BookOpenText}
      teinte="violet"
      description={
        fiche?.relue
          ? `Enregistrée par ${fiche.modifiePar}, ${formatDateHeure(fiche.modifieLe)}. Le client ne la voit pas.`
          : "Ce que l'équipe et Claude doivent savoir avant d'écrire pour ce client. Le client ne la voit pas."
      }
    >
      {erreurLecture ? (
        <Encart teinte="rouge" alerte>
          {erreurLecture}
        </Encart>
      ) : (
        <form onSubmit={enregistrer} className="flex flex-col gap-5">
          {aRelire && (
            <Encart teinte="or" icone={Sparkles} titre="Préparée par Claude, à relire">
              Ce texte vient des publications déjà sorties. Corrige ce qui ne va pas, puis valide : Claude ne s&apos;en servira
              qu&apos;après.
            </Encart>
          )}
          <div className="grid gap-x-6 gap-y-5 lg:grid-cols-2">
            {RUBRIQUES.map(({ cle, titre, aide }) => (
              <div key={cle} className="min-w-0">
                <label htmlFor={`${id}-${cle}`} className={CLASSE_LIBELLE}>
                  {titre}
                </label>
                <textarea
                  id={`${id}-${cle}`}
                  rows={4}
                  maxLength={RUBRIQUE_MAX}
                  value={contenu[cle]}
                  onChange={(e) => setContenu((avant) => ({ ...avant, [cle]: e.target.value }))}
                  aria-describedby={`${id}-${cle}-aide`}
                  className={cn(CLASSE_ZONE_TEXTE, "field-sizing-content min-h-28")}
                />
                <p id={`${id}-${cle}-aide`} className={CLASSE_AIDE}>
                  {aide}
                </p>
              </div>
            ))}
          </div>
          {erreur && (
            <Encart teinte="rouge" alerte>
              {erreur}
            </Encart>
          )}
          <div className="flex justify-end">
            <Button type="submit" size="lg" disabled={enCours || (!change && !aRelire)} className="w-full sm:w-auto">
              {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
              {enCours ? "Un instant…" : aRelire ? "Valider la fiche" : "Enregistrer"}
            </Button>
          </div>
        </form>
      )}
    </CarteSection>
  );
}
