"use client";

/**
 * File « À valider » : les publications qui attendent l'accord du client, de
 * la plus proche à la plus lointaine. Après un geste, la carte quitte la liste
 * et une courte confirmation s'affiche.
 */
import { CalendarDays, Check, CheckCheck, CircleAlert, Info, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { Button, buttonVariants } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { CarteValidation } from "@planner/components/validation/carte-validation";
import type {
  ActionsValidation,
  ModeValidation,
  PublicationAValider,
} from "@planner/components/validation/types";
import { NOM_AGENCE } from "@planner/lib/constants";
import { pluriel } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

export interface FileAValiderProps {
  publications: PublicationAValider[];
  mode: ModeValidation;
  actions: ActionsValidation;
  /** Prochaine publication prévue, quand il n'y a rien à valider. */
  prochaine: { quand: string } | null;
  hrefCalendrier: string;
}

export function FileAValider({
  publications,
  mode,
  actions,
  prochaine,
  hrefCalendrier,
}: FileAValiderProps) {
  // Cartes déjà traitées dans cette page : elles disparaissent tout de suite,
  // sans attendre la liste rafraîchie par le serveur.
  const [traitees, setTraitees] = useState<ReadonlySet<string>>(new Set());
  const [confirmation, setConfirmation] = useState(false);
  const [toutEnCours, setToutEnCours] = useState(false);
  const [erreurTout, setErreurTout] = useState<string | null>(null);
  const enTete = useRef<HTMLParagraphElement>(null);

  const visibles = publications.filter((p) => !traitees.has(p.id));
  const nb = visibles.length;

  function retirer(ids: readonly string[]) {
    setTraitees((avant) => new Set([...avant, ...ids]));
    // La carte qui portait le focus vient de disparaître : on le rend au
    // résumé de la liste, sans faire défiler la page.
    requestAnimationFrame(() => enTete.current?.focus({ preventScroll: true }));
  }

  function surTraitee(id: string, geste: "approuvee" | "modification") {
    retirer([id]);
    toast.success(
      geste === "approuvee"
        ? "Publication approuvée. Merci !"
        : "Votre demande de modification est envoyée à l'agence.",
    );
  }

  async function toutApprouver() {
    setErreurTout(null);
    setToutEnCours(true);
    try {
      const resultat = await actions.toutApprouver({ ids: visibles.map((p) => p.id) });
      if (!resultat.ok) {
        setErreurTout(resultat.erreur);
        return;
      }
      retirer(resultat.approuvees);
      setConfirmation(false);
      toast.success(
        resultat.approuvees.length > 1
          ? `${pluriel(resultat.approuvees.length, "publication")} approuvées. Merci !`
          : "Publication approuvée. Merci !",
      );
      if (resultat.refusees > 0) {
        toast.warning(
          resultat.refusees > 1
            ? `${resultat.refusees} publications n'ont pas pu être approuvées : elles ont changé entre-temps. Rechargez la page pour les revoir.`
            : "Une publication n'a pas pu être approuvée : elle a changé entre-temps. Rechargez la page pour la revoir.",
        );
      }
    } catch {
      setErreurTout(
        "La demande n'est pas partie. Vérifiez votre connexion à Internet, puis réessayez.",
      );
    } finally {
      setToutEnCours(false);
    }
  }

  if (nb === 0) {
    return (
      <EtatVide
        icone={CheckCheck}
        teinte="vert"
        className="bg-card"
        titre="Rien à valider pour le moment"
        description={
          prochaine ? (
            <>
              Prochaine publication prévue :{" "}
              <strong className="font-bold text-foreground">
                {prochaine.quand.charAt(0).toLowerCase() + prochaine.quand.slice(1)}
              </strong>
              .
            </>
          ) : (
            `${NOM_AGENCE} vous préviendra dès qu'une publication attendra votre accord.`
          )
        }
        action={
          <Link href={hrefCalendrier} className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
            <CalendarDays aria-hidden="true" />
            Voir le calendrier
          </Link>
        }
      />
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p
          ref={enTete}
          tabIndex={-1}
          className="rounded-[8px] text-sm font-medium text-muted-foreground outline-none focus-visible:ring-4 focus-visible:ring-navy-100"
        >
          <strong className="font-extrabold text-foreground">{pluriel(nb, "publication")}</strong>{" "}
          {nb > 1 ? "attendent" : "attend"} votre validation.
        </p>
        {mode !== "lecture" && nb > 1 && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={mode === "apercu" || toutEnCours}
            onClick={() => {
              setErreurTout(null);
              setConfirmation(true);
            }}
          >
            <CheckCheck aria-hidden="true" />
            Tout approuver
          </Button>
        )}
      </div>

      {mode === "lecture" && (
        <Encart teinte="bleu" icone={Info}>
          Votre accès permet de consulter et de commenter les publications, pas de les approuver.
        </Encart>
      )}

      <ul className="flex min-w-0 flex-col gap-5">
        {visibles.map((publication) => (
          <li key={publication.id} className="min-w-0">
            <CarteValidation
              publication={publication}
              mode={mode}
              actions={actions}
              onTraitee={surTraitee}
              enPause={toutEnCours}
            />
          </li>
        ))}
      </ul>

      <Dialog open={confirmation} onOpenChange={(ouvert) => !toutEnCours && setConfirmation(ouvert)}>
        <DialogContent showCloseButton={!toutEnCours} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="pr-8 text-base leading-snug font-extrabold">
              {`Approuver les ${pluriel(nb, "publication")} ?`}
            </DialogTitle>
            <DialogDescription>
              {`Les ${pluriel(nb, "publication")} en attente seront approuvées, puis publiées aux dates prévues. Si l'une d'elles doit être corrigée, annulez et demandez une modification sur celle-ci.`}
            </DialogDescription>
          </DialogHeader>
          {erreurTout && (
            <Encart teinte="rouge" icone={CircleAlert} alerte>
              {erreurTout}
            </Encart>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={toutEnCours}
              onClick={() => setConfirmation(false)}
            >
              Annuler
            </Button>
            <Button type="button" size="lg" disabled={toutEnCours} onClick={toutApprouver}>
              {toutEnCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Check aria-hidden="true" />}
              {toutEnCours ? "Approbation en cours…" : "Tout approuver"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
