"use client";

/**
 * Lien de validation sans compte : le nom du relecteur, demandé une seule
 * fois. Il signera les approbations et les commentaires.
 */
import { ArrowRight, Loader2 } from "lucide-react";
import { useActionState } from "react";

import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_ERREUR_CHAMP,
  CLASSE_LIBELLE,
} from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";

export interface EtatFormulaireNom {
  erreur?: string;
  nom?: string;
}

export function FormulaireNom({
  action,
  aide,
}: {
  /** Action serveur, déjà liée au jeton du lien. */
  action(etat: EtatFormulaireNom | undefined, formulaire: FormData): Promise<EtatFormulaireNom>;
  aide: string;
}) {
  const [etat, envoyer, enCours] = useActionState(action, {});

  return (
    <form action={envoyer} noValidate className="flex flex-col gap-4">
      <div>
        <label htmlFor="nom-relecteur" className={CLASSE_LIBELLE}>
          Votre nom
        </label>
        <input
          id="nom-relecteur"
          name="nom"
          type="text"
          autoComplete="name"
          autoCapitalize="words"
          maxLength={80}
          required
          defaultValue={etat.nom ?? ""}
          aria-invalid={etat.erreur ? "true" : undefined}
          aria-describedby={etat.erreur ? "erreur-nom-relecteur" : "aide-nom-relecteur"}
          className={CLASSE_CHAMP}
          placeholder="Prénom et nom"
        />
        {etat.erreur ? (
          <p id="erreur-nom-relecteur" role="alert" className={CLASSE_ERREUR_CHAMP}>
            {etat.erreur}
          </p>
        ) : (
          <p id="aide-nom-relecteur" className={CLASSE_AIDE}>
            {aide}
          </p>
        )}
      </div>
      <Button type="submit" variant="hero" size="xl" disabled={enCours} className="w-full">
        {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {enCours ? "Un instant…" : "Voir les publications"}
        {!enCours && <ArrowRight aria-hidden="true" />}
      </Button>
    </form>
  );
}
