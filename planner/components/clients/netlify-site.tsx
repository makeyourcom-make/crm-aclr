"use client";

/**
 * Connexion d'un site Netlify, dans la ligne du canal (contrat, section 83).
 * La coche verte n'apparaît qu'après un essai complet : une copie invisible,
 * identique au site, a pu être créée.
 */
import { CircleCheck, CircleDashed, ExternalLink, KeyRound, Loader2, PlugZap, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { connecterNetlify, deconnecterNetlify, testerConnexionNetlify } from "@/app/(app)/planner/clients/actions-site";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@planner/components/ui/dialog";
import { formatDateHeure } from "@planner/lib/format";
import type { CanalFiche } from "@planner/lib/marques/vues";
import { PAGE_CLE_NETLIFY, type EtatNetlify } from "@planner/lib/netlify/regles";
import { cn } from "@planner/lib/utils";

export function NetlifySite({ canal, marqueId, netlify }: { canal: CanalFiche; marqueId: string; netlify: EtatNetlify }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [test, demarrer] = useTransition();
  const relie = netlify.etat === "RELIE";

  function tester() {
    demarrer(async () => {
      const r = await testerConnexionNetlify({ marqueId, canalId: canal.id });
      if (r.ok) toast.success("Netlify répond et la copie de contrôle est identique au site.");
      else toast.error(r.erreur);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[12px] bg-navy-50 px-3 py-2">
      <span className="mr-auto inline-flex min-w-0 items-center gap-1.5 text-[13px] font-bold text-foreground">
        {relie ? (
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-win-700" />
        ) : netlify.etat === "A_REFAIRE" ? (
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-gold-700" />
        ) : (
          <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
        {relie ? (
          <span className="min-w-0">
            Netlify : connecté et testé
            {netlify.verifieLe && <span className="font-semibold text-muted-foreground">{` · testé le ${formatDateHeure(netlify.verifieLe)}`}</span>}
          </span>
        ) : netlify.etat === "A_REFAIRE" ? (
          "Netlify : la clé de l'agence est à refaire"
        ) : (
          <span className="font-semibold text-muted-foreground">Netlify : pas encore connecté, aucune amélioration ne part sur le site</span>
        )}
      </span>
      {netlify.etat !== "NON_RELIE" && (
        <Button type="button" variant="ghost" size="sm" disabled={test} onClick={tester}>
          {test ? <Loader2 aria-hidden="true" className="animate-spin" /> : <PlugZap aria-hidden="true" />}
          Tester la connexion
        </Button>
      )}
      <Button type="button" variant={relie ? "outline" : "default"} size="sm" onClick={() => setOuvert(true)}>
        <KeyRound aria-hidden="true" />
        {relie ? "Réglages" : netlify.etat === "A_REFAIRE" ? "Refaire la connexion" : "Connecter Netlify"}
      </Button>
      {ouvert && <DialogueNetlify canal={canal} marqueId={marqueId} netlify={netlify} onFermer={() => setOuvert(false)} />}
    </div>
  );
}

function DialogueNetlify({ canal, marqueId, netlify, onFermer }: { canal: CanalFiche; marqueId: string; netlify: EtatNetlify; onFermer(): void }) {
  const id = useId();
  const router = useRouter();
  const [cle, setCle] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [aDelier, setADelier] = useState(false);
  const [enCours, demarrer] = useTransition();
  // Une seule clé pour tous les sites de l'agence : elle ne se colle que la première fois.
  const cleConnue = netlify.cleConnue;

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    demarrer(async () => {
      const r = await connecterNetlify({ marqueId, canalId: canal.id, cle });
      if (!r.ok) {
        setErreur(r.erreur);
        return;
      }
      toast.success("Netlify connecté : la copie de contrôle est identique au site.");
      router.refresh();
      onFermer();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !enCours && onFermer()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl" showCloseButton={false}>
        <form className="grid gap-4" onSubmit={envoyer} noValidate autoComplete="off">
          <DialogHeader>
            <DialogTitle className="font-display text-lg leading-tight font-extrabold">{`Netlify de ${canal.libelle}`}</DialogTitle>
            <DialogDescription>
              Les améliorations de référencement validées partent sur le site : un titre Google, une description, une phrase ou un lien. Jamais le design, le menu ni un formulaire.
            </DialogDescription>
          </DialogHeader>

          {cleConnue ? (
            <Encart icone={KeyRound} titre="La clé de l'agence est déjà là">
              Rien à coller : le site est retrouvé par son adresse, puis essayé sur une copie invisible.
            </Encart>
          ) : (
            <Encart icone={KeyRound} titre="Créer la clé, une seule fois pour tous les sites">
              <ol className="list-decimal space-y-1 pl-4">
                <li>Ouvre la page des clés ci-dessous, avec le compte Netlify de l&apos;agence.</li>
                <li>Clique sur « New access token », nomme-la « Make Your Com », choisis une date de fin et crée-la.</li>
                <li>Colle-la ici. Elle est essayée tout de suite, puis gardée chiffrée.</li>
              </ol>
              <a href={PAGE_CLE_NETLIFY} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-2")}>
                <ExternalLink aria-hidden="true" />
                Ouvrir la page des clés
              </a>
            </Encart>
          )}

          <div>
            <label htmlFor={`${id}-cle`} className={CLASSE_LIBELLE}>
              Clé Netlify de l&apos;agence
            </label>
            <input
              id={`${id}-cle`}
              type="password"
              value={cle}
              disabled={enCours}
              maxLength={200}
              autoComplete="new-password"
              onChange={(e) => setCle(e.target.value)}
              placeholder={cleConnue ? "Déjà enregistrée" : ""}
              className={CLASSE_CHAMP}
            />
            <p className={CLASSE_AIDE}>
              {cleConnue ? "Laisse vide pour garder la clé actuelle. " : ""}Jamais le mot de passe du compte. Elle ouvre tous les sites de l&apos;agence : seul un administrateur la donne.
            </p>
          </div>

          {enCours && <p className="text-[13px] text-muted-foreground">Essai sur une copie invisible, quelques secondes…</p>}
          {erreur && (
            <Encart teinte="rouge" icone={TriangleAlert} alerte>
              {erreur}
            </Encart>
          )}

          <DialogFooter className="gap-2 sm:justify-between">
            {netlify.etat !== "NON_RELIE" ? (
              <Button type="button" variant="ghost" disabled={enCours} onClick={() => setADelier(true)}>
                Déconnecter
              </Button>
            ) : (
              <span />
            )}
            <span className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" disabled={enCours} onClick={onFermer}>
                Fermer
              </Button>
              <Button type="submit" disabled={enCours || (!cleConnue && !cle.trim())}>
                {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
                Tester et connecter
              </Button>
            </span>
          </DialogFooter>
        </form>

        <DialogueConfirmation
          ouvert={aDelier}
          onOuvertChange={setADelier}
          titre={`Déconnecter Netlify de « ${canal.libelle} » ?`}
          libelleConfirmer="Déconnecter"
          destructif
          onConfirmer={async () => {
            const r = await deconnecterNetlify({ marqueId, canalId: canal.id });
            if (!r.ok) return r.erreur;
            toast.success("Netlify déconnecté.");
            router.refresh();
            onFermer();
            return null;
          }}
        >
          <p>Plus aucune amélioration ne part sur ce site. Ce qui y est déjà reste. La clé de l&apos;agence est oubliée ici avec le dernier site relié.</p>
        </DialogueConfirmation>
      </DialogContent>
    </Dialog>
  );
}
