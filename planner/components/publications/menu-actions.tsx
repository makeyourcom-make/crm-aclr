"use client";

/**
 * Menu « Autres actions » d'une publication : approuver en interne, remettre
 * en brouillon, dupliquer, annuler, supprimer. Chaque geste qui ne se rattrape
 * pas demande une confirmation et dit ce qui sera perdu.
 *
 * Le menu n'offre que ce que l'état permet (`gestesPossibles`) ; le serveur
 * reste juge et son refus s'affiche tel quel.
 */
import {
  Ban,
  CircleCheck,
  Copy,
  Ellipsis,
  Loader2,
  PencilLine,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import {
  annulerPublication,
  approuverEnInterne,
  dupliquerPublication,
  remettrePublicationEnBrouillon,
  supprimerLaPublication,
} from "@/app/(app)/planner/publications/actions";
import { DialogueConfirmation, DialogueDupliquer } from "@planner/components/publications/dialogues";
import { envoiRetirable, gestesPossibles } from "@planner/components/publications/textes";
import { Button } from "@planner/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@planner/components/ui/dropdown-menu";
import { CODE_PROGRAMME_RESEAU } from "@planner/lib/poste/codes";
import { nomPublication } from "@planner/lib/publications/nom";
import type { MarqueResume, PublicationVue } from "@planner/lib/publications/vues";

type Fenetre = "approuver" | "annuler" | "supprimer" | "dupliquer" | null;

export interface MenuActionsProps {
  publication: PublicationVue;
  /** Clients vers lesquels on peut dupliquer. */
  marques: readonly MarqueResume[];
  /** Des modifications ne sont pas enregistrées : les gestes qui portent sur la version enregistrée attendent. */
  modifsNonEnregistrees?: boolean;
  /** Une autre requête de l'écran est en cours. */
  occupe?: boolean;
  /** Premier jour proposé pour la copie (« 2026-12-07T00:00 »). */
  minCopie?: string;
  /** Appelé juste avant de quitter l'écran (copie créée, suppression) : lève l'avertissement de sortie. */
  onAvantDepart?(): void;
  libelle?: string;
  /**
   * Lecture seule : il reste peu de gestes, ils sont montrés en boutons, sans
   * menu à ouvrir.
   */
  enBoutons?: boolean;
  /** Libellé du bouton de copie (« Dupliquer pour corriger » après un échec). */
  libelleDupliquer?: string;
}

const CLASSE_ENTREE = "min-h-10 gap-2.5 px-2.5 text-sm font-semibold";

export function MenuActions({
  publication,
  marques,
  modifsNonEnregistrees = false,
  occupe = false,
  minCopie,
  onAvantDepart,
  libelle = "Autres actions",
  enBoutons = false,
  libelleDupliquer = "Dupliquer",
}: MenuActionsProps) {
  const router = useRouter();
  const [fenetre, setFenetre] = useState<Fenetre>(null);
  const [enCours, demarrer] = useTransition();
  const gestes = gestesPossibles(publication);
  const nom = nomPublication(publication, 80);
  const bloque = occupe || enCours;

  function lancer(
    geste: () => Promise<{ ok: true; id: string; attente?: string } | { ok: false; erreur: string }>,
    reussite: (id: string, attente?: string) => void,
  ) {
    demarrer(async () => {
      const resultat = await geste();
      if (resultat.ok) {
        setFenetre(null);
        reussite(resultat.id, resultat.attente);
      } else {
        toast.error(resultat.erreur);
      }
    });
  }

  const remettre = () =>
    lancer(
      () => remettrePublicationEnBrouillon({ id: publication.id }),
      () => toast.success("La publication est de nouveau un brouillon."),
    );

  return (
    <>
      {enBoutons ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={bloque}
            onClick={() => setFenetre("dupliquer")}
          >
            <Copy aria-hidden="true" />
            {libelleDupliquer}
          </Button>
          {gestes.remettreEnBrouillon && (
            <Button type="button" variant="outline" size="lg" disabled={bloque} onClick={remettre}>
              {enCours ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <PencilLine aria-hidden="true" />
              )}
              Remettre en brouillon
            </Button>
          )}
          {gestes.annuler && (
            <Button
              type="button"
              variant="destructive"
              size="lg"
              disabled={bloque}
              onClick={() => setFenetre("annuler")}
            >
              <Ban aria-hidden="true" />
              Annuler la publication
            </Button>
          )}
          {gestes.supprimer && (
            <Button
              type="button"
              variant="destructive"
              size="lg"
              disabled={bloque}
              onClick={() => setFenetre("supprimer")}
            >
              <Trash2 aria-hidden="true" />
              Supprimer
            </Button>
          )}
        </div>
      ) : (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button type="button" variant="outline" size="lg" disabled={bloque} />}
        >
          {enCours ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <Ellipsis aria-hidden="true" />
          )}
          {libelle}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)] p-1.5">
          {modifsNonEnregistrees && (
            <p className="px-2.5 py-2 text-xs leading-relaxed font-semibold text-muted-foreground">
              Enregistre d&apos;abord tes modifications pour approuver, dupliquer ou remettre en
              brouillon.
            </p>
          )}
          {gestes.approuverEnInterne && (
            <DropdownMenuItem
              className={CLASSE_ENTREE}
              disabled={modifsNonEnregistrees}
              onClick={() => setFenetre("approuver")}
            >
              <CircleCheck aria-hidden="true" />
              Approuver en interne
            </DropdownMenuItem>
          )}
          {gestes.remettreEnBrouillon && (
            <DropdownMenuItem
              className={CLASSE_ENTREE}
              disabled={modifsNonEnregistrees}
              onClick={remettre}
            >
              <PencilLine aria-hidden="true" />
              Remettre en brouillon
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className={CLASSE_ENTREE}
            disabled={modifsNonEnregistrees}
            onClick={() => setFenetre("dupliquer")}
          >
            <Copy aria-hidden="true" />
            Dupliquer
          </DropdownMenuItem>
          {(gestes.annuler || gestes.supprimer) && <DropdownMenuSeparator />}
          {gestes.annuler && (
            <DropdownMenuItem
              className={CLASSE_ENTREE}
              variant="destructive"
              onClick={() => setFenetre("annuler")}
            >
              <Ban aria-hidden="true" />
              Annuler la publication
            </DropdownMenuItem>
          )}
          {gestes.supprimer && (
            <DropdownMenuItem
              className={CLASSE_ENTREE}
              variant="destructive"
              onClick={() => setFenetre("supprimer")}
            >
              <Trash2 aria-hidden="true" />
              Supprimer
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      )}

      <DialogueConfirmation
        ouvert={fenetre === "approuver"}
        onFermer={() => setFenetre(null)}
        titre="Le client a donné son accord ?"
        libelleConfirmer="Oui, approuver"
        libelleEnCours="Approbation…"
        enCours={enCours}
        onConfirmer={() =>
          lancer(
            () => approuverEnInterne({ id: publication.id }),
            () => toast.success("Publication approuvée en interne."),
          )
        }
      >
        <p>
          À utiliser quand l&apos;accord est arrivé autrement que par l&apos;outil (téléphone,
          message). La publication « {nom} » partira à l&apos;heure prévue.
        </p>
        <p>L&apos;approbation est notée dans l&apos;historique, à ton nom.</p>
      </DialogueConfirmation>

      <DialogueConfirmation
        ouvert={fenetre === "annuler"}
        onFermer={() => setFenetre(null)}
        titre="Annuler cette publication ?"
        libelleConfirmer="Annuler la publication"
        libelleEnCours="Annulation…"
        libelleRetour="Ne pas annuler"
        destructif
        enCours={enCours}
        onConfirmer={() =>
          lancer(
            () => annulerPublication({ id: publication.id }),
            (_, attente) => (attente ? toast.info(attente) : toast.success("Publication annulée : elle ne partira pas.")),
          )
        }
      >
        <p>
          « {nom} » ne sera pas publiée
          {publication.cibles.some((c) => c.statut === "PUBLIE")
            ? " sur les canaux qui restaient. Ce qui est déjà en ligne le reste."
            : "."}
        </p>
        <p>
          {gestes.remettreEnBrouillon || publication.statut === "BROUILLON"
            ? "Son contenu est gardé : tu pourras la remettre en brouillon ou la dupliquer."
            : "Son contenu est gardé pour consultation. Pour la reprendre, il faudra la dupliquer."}
        </p>
        {publication.cibles.some((c) => c.statut === "ENVOYE" && envoiRetirable(c)) && (
          <p>
            Un envoi est déjà remis à l&apos;outil de publication : il y sera retiré d&apos;abord. Si
            ce retrait échoue, rien n&apos;est annulé et un message te dit quoi vérifier.
          </p>
        )}
        {publication.cibles.some((c) => c.statut === "ENVOYE" && c.reseau === "TIKTOK" && c.erreurCode === CODE_PROGRAMME_RESEAU) && (
          <p>La vidéo programmée chez TikTok y sera supprimée définitivement. Elle reste dans ta médiathèque.</p>
        )}
        {modifsNonEnregistrees && <p>Tes modifications non enregistrées seront perdues.</p>}
      </DialogueConfirmation>

      <DialogueConfirmation
        ouvert={fenetre === "supprimer"}
        onFermer={() => setFenetre(null)}
        titre="Supprimer cette publication ?"
        libelleConfirmer="Supprimer définitivement"
        libelleEnCours="Suppression…"
        libelleRetour="Garder"
        destructif
        enCours={enCours}
        onConfirmer={() =>
          lancer(
            () => supprimerLaPublication({ id: publication.id }),
            () => {
              onAvantDepart?.();
              toast.success("Publication supprimée.");
              router.push("/planner/publications");
            },
          )
        }
      >
        <p>
          « {nom} » disparaîtra pour de bon : son texte, ses réglages, ses commentaires et son
          historique seront perdus.
        </p>
        <p>Les médias restent dans la médiathèque du client.</p>
      </DialogueConfirmation>

      {fenetre === "dupliquer" && (
        <DialogueDupliquer
          ouvert
          onFermer={() => setFenetre(null)}
          marqueOrigine={publication.marque}
          marques={marques}
          min={minCopie}
          enCours={enCours}
          onDupliquer={({ marqueId, heureLocale }) =>
            lancer(
              () =>
                dupliquerPublication({
                  id: publication.id,
                  options: {
                    ...(marqueId !== publication.marque.id ? { marqueId } : {}),
                    ...(heureLocale ? { heureLocale } : {}),
                  },
                }),
              (id) => {
                onAvantDepart?.();
                toast.success("Copie créée : c'est un brouillon, à toi de la compléter.");
                router.push(`/planner/publications/${id}`);
              },
            )
          }
        />
      )}
    </>
  );
}
