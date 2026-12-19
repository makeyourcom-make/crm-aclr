"use client";

/**
 * Essai de connexion par fenêtre pour un réseau qui n'a pas de publication
 * automatique (fiche Google) : ouvrir une fenêtre sur l'ordinateur du poste et
 * voir si le réseau accepte que la personne s'y connecte.
 *
 * Rien n'est rattaché : le canal reste « à la main » tant qu'aucun parcours de
 * publication n'existe pour ce réseau. Un refus du réseau n'est pas contourné.
 */
import { AppWindow, Loader2, Plus, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { creerFenetre, ordonner, supprimerFenetre } from "@/app/(app)/planner/connexions/actions";
import { CLASSE_STATUT, TEXTE_STATUT } from "@planner/components/clients/dialogue-fenetre";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_CHAMP, CLASSE_LIBELLE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import type { FenetreFiche } from "@planner/lib/marques/vues";
import { cn } from "@planner/lib/utils";

interface DialogueEssaiFenetreProps {
  reseau: FenetreFiche["reseau"];
  /** Fenêtres déjà créées pour ce réseau. */
  fenetres: FenetreFiche[];
  posteEnLigne: boolean;
  onFermer(): void;
}

export function DialogueEssaiFenetre({ reseau, fenetres, posteEnLigne, onFermer }: DialogueEssaiFenetreProps) {
  const id = useId();
  const router = useRouter();
  const nomReseau = LIBELLES_RESEAU[reseau];
  const [libelle, setLibelle] = useState(nomReseau);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function lancer(travail: () => Promise<{ ok: true } | { ok: false; erreur: string }>, reussite: string) {
    setErreur(null);
    demarrer(async () => {
      const resultat = await travail();
      if (!resultat.ok) return setErreur(resultat.erreur);
      toast.success(reussite);
      router.refresh();
    });
  }

  function creerEtOuvrir() {
    lancer(async () => {
      const creation = await creerFenetre({ reseau, libelle });
      if (!creation.ok) return creation;
      return ordonner({ sessionId: creation.id, ordre: "OUVRIR_FENETRE" });
    }, "La fenêtre s'ouvre sur ton ordinateur. Connecte-toi dedans.");
  }

  return (
    <Dialog open onOpenChange={(ouvert) => !ouvert && !enCours && onFermer()}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="font-display text-lg leading-snug font-extrabold">
            {`Essayer la connexion par fenêtre : ${nomReseau}`}
          </DialogTitle>
          <DialogDescription render={<div />} className="space-y-2 leading-relaxed">
            <p>
              Le Planner ouvre une fenêtre Chrome sur ton ordinateur et tu t&apos;y connectes toi-même. C&apos;est un essai
              de connexion : le canal reste « à la main » tant que la publication automatique n&apos;est pas construite
              pour ce réseau.
            </p>
          </DialogDescription>
        </DialogHeader>

        <Encart teinte="or" icone={TriangleAlert} titre="Si Google refuse, on s'arrête là">
          Le 3 décembre, Google a refusé la connexion dans une fenêtre du Planner (« ce navigateur n&apos;est peut-être pas
          sécurisé »). Si le même message revient, ferme la fenêtre et supprime-la ici : le Planner ne contourne pas ce
          contrôle.
        </Encart>

        {!posteEnLigne && (
          <Encart teinte="or" icone={TriangleAlert} titre="Le poste de publication ne répond pas">
            Les fenêtres s&apos;ouvrent sur l&apos;ordinateur qui porte le poste. Tant qu&apos;il ne tourne pas, la fenêtre ne
            peut pas s&apos;ouvrir.
          </Encart>
        )}

        {fenetres.length === 0 ? (
          <div>
            <label htmlFor={`${id}-libelle`} className={CLASSE_LIBELLE}>
              Nom de la fenêtre
            </label>
            <input
              id={`${id}-libelle`}
              className={CLASSE_CHAMP}
              value={libelle}
              onChange={(e) => setLibelle(e.target.value)}
              maxLength={80}
              autoComplete="off"
              disabled={enCours}
            />
            <Button
              type="button"
              size="lg"
              className="mt-3"
              disabled={enCours || !posteEnLigne || libelle.trim().length < 2}
              onClick={creerEtOuvrir}
            >
              {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Plus aria-hidden="true" />}
              Créer la fenêtre et l&apos;ouvrir
            </Button>
          </div>
        ) : (
          <ul className="space-y-3">
            {fenetres.map((fenetre) => (
              <li key={fenetre.id} className="rounded-[12px] bg-navy-50/60 px-3.5 py-3">
                <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-foreground">
                  <AppWindow aria-hidden="true" className="size-4 text-info-700" />
                  {fenetre.libelle}
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", CLASSE_STATUT[fenetre.statut])}>
                    {TEXTE_STATUT[fenetre.statut]}
                  </span>
                </p>
                <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                  {fenetre.statut === "CONNECTE"
                    ? `${nomReseau} a accepté la connexion${fenetre.compte ? ` (${fenetre.compte})` : ""}. La publication automatique reste à construire : dis-le, et le canal pourra ensuite être synchronisé.`
                    : fenetre.statut === "A_RECONNECTER"
                      ? (fenetre.incident ?? `${nomReseau} demande de se reconnecter dans la fenêtre.`)
                      : "Personne ne s'est encore connecté dans cette fenêtre. Ouvre-la, connecte-toi, puis vérifie la connexion."}
                </p>
                {fenetre.ordreEnAttente && (
                  <p className="mt-1 text-[13px] font-bold text-info-700" role="status">
                    Demande transmise au poste…
                  </p>
                )}
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant={fenetre.statut === "CONNECTE" ? "outline" : "default"}
                    disabled={enCours || !posteEnLigne}
                    onClick={() =>
                      lancer(
                        () => ordonner({ sessionId: fenetre.id, ordre: "OUVRIR_FENETRE" }),
                        "La fenêtre s'ouvre sur ton ordinateur. Connecte-toi dedans.",
                      )
                    }
                  >
                    <AppWindow aria-hidden="true" />
                    {fenetre.statut === "CONNECTE" ? "Ouvrir la fenêtre" : "Ouvrir pour me connecter"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={enCours || !posteEnLigne}
                    onClick={() =>
                      lancer(() => ordonner({ sessionId: fenetre.id, ordre: "VERIFIER_SESSION" }), "Vérification demandée.")
                    }
                  >
                    <RefreshCw aria-hidden="true" />
                    Vérifier la connexion
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={enCours || fenetre.canalIds.length > 0}
                    onClick={() => lancer(() => supprimerFenetre({ sessionId: fenetre.id }), "Fenêtre supprimée.")}
                  >
                    <Trash2 aria-hidden="true" />
                    Supprimer
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {erreur && (
          <Encart teinte="rouge" alerte>
            {erreur}
          </Encart>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={onFermer}>
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
