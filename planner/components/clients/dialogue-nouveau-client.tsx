"use client";

/**
 * Bouton « Nouveau client » et sa fenêtre : nom, groupe, fuseau, validation
 * par le client. Une fois créé, on arrive sur sa fiche pour ajouter ses canaux.
 */
import { Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { creerClient } from "@/app/(app)/planner/clients/actions";
import { InterrupteurExplique, ListeFuseaux } from "@planner/components/clients/champs";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { GROUPE_MAX, NOM_CLIENT_MAX } from "@planner/lib/marques/schemas";

interface DialogueNouveauClientProps {
  /** Groupes déjà utilisés, proposés à la saisie. */
  groupes: readonly string[];
  /** Bouton principal de l'écran (dégradé) ou bouton ordinaire. */
  variante?: "hero" | "default";
}

export function DialogueNouveauClient({ groupes, variante = "hero" }: DialogueNouveauClientProps) {
  const id = useId();
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [nom, setNom] = useState("");
  const [groupe, setGroupe] = useState("");
  const [fuseau, setFuseau] = useState<string>(FUSEAU_PAR_DEFAUT);
  const [validationRequise, setValidationRequise] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function changerOuverture(prochain: boolean) {
    if (enCours) return;
    if (prochain) {
      setNom("");
      setGroupe("");
      setFuseau(FUSEAU_PAR_DEFAUT);
      setValidationRequise(true);
      setErreur(null);
    }
    setOuvert(prochain);
  }

  function envoyer(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (nom.trim() === "") {
      setErreur("Donne un nom à ce client.");
      return;
    }
    setErreur(null);
    demarrer(async () => {
      const resultat = await creerClient({ nom, groupe: groupe || null, fuseau, validationRequise });
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        return;
      }
      toast.success("Client créé. Ajoute maintenant ses canaux.");
      setOuvert(false);
      router.push(`/planner/clients/${resultat.id}?onglet=canaux`);
    });
  }

  return (
    <>
      <Button type="button" variant={variante} size="lg" onClick={() => changerOuverture(true)}>
        <Plus aria-hidden="true" />
        Nouveau client
      </Button>

      <Dialog open={ouvert} onOpenChange={changerOuverture}>
        <DialogContent className="sm:max-w-md" showCloseButton={false}>
          <form className="grid gap-4" onSubmit={envoyer} noValidate>
            <DialogHeader>
              <DialogTitle className="font-display text-lg leading-tight font-extrabold">
                Nouveau client
              </DialogTitle>
              <DialogDescription>
                L&apos;essentiel suffit pour commencer : tu ajouteras ses canaux et ses contacts
                juste après.
              </DialogDescription>
            </DialogHeader>

            <div>
              <label htmlFor={`${id}-nom`} className={CLASSE_LIBELLE}>
                Nom du client
              </label>
              <input
                id={`${id}-nom`}
                type="text"
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                maxLength={NOM_CLIENT_MAX}
                autoComplete="off"
                autoFocus
                required
                disabled={enCours}
                aria-invalid={erreur && nom.trim() === "" ? true : undefined}
                className={CLASSE_CHAMP}
                placeholder="Boulangerie du Lac"
              />
            </div>

            <div>
              <label htmlFor={`${id}-groupe`} className={CLASSE_LIBELLE}>
                Groupe <span className="font-medium text-muted-foreground">(facultatif)</span>
              </label>
              <input
                id={`${id}-groupe`}
                type="text"
                value={groupe}
                onChange={(e) => setGroupe(e.target.value)}
                maxLength={GROUPE_MAX}
                autoComplete="off"
                list={`${id}-groupes`}
                disabled={enCours}
                aria-describedby={`${id}-groupe-aide`}
                className={CLASSE_CHAMP}
              />
              <datalist id={`${id}-groupes`}>
                {groupes.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              <p id={`${id}-groupe-aide`} className={CLASSE_AIDE}>
                Pour ranger ensemble plusieurs clients d&apos;une même maison.
              </p>
            </div>

            <div>
              <label htmlFor={`${id}-fuseau`} className={CLASSE_LIBELLE}>
                Fuseau horaire
              </label>
              <ListeFuseaux id={`${id}-fuseau`} valeur={fuseau} onChange={setFuseau} disabled={enCours} />
            </div>

            <InterrupteurExplique
              id={`${id}-validation`}
              libelle="Validation par le client requise"
              explication="Rien ne part tant que le client n'a pas approuvé la publication."
              actif={validationRequise}
              onChange={setValidationRequise}
              disabled={enCours}
            />

            {erreur && (
              <Encart teinte="rouge" alerte>
                {erreur}
              </Encart>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={enCours}
                onClick={() => changerOuverture(false)}
              >
                Annuler
              </Button>
              <Button type="submit" size="lg" disabled={enCours}>
                {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
                {enCours ? "Création…" : "Créer le client"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
