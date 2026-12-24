"use client";

/**
 * Connexion d'un site WordPress, dans la ligne du canal (contrat, section 81).
 * La coche verte n'apparaît que si WordPress a accepté la clé.
 */
import { CircleCheck, CircleDashed, ExternalLink, KeyRound, Loader2, PlugZap, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { choisirArriveeWordpress, connecterWordpress, deconnecterWordpress, testerConnexionWordpress } from "@/app/(app)/planner/clients/actions-site";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@planner/components/ui/dialog";
import { formatDateHeure } from "@planner/lib/format";
import type { CanalFiche } from "@planner/lib/marques/vues";
import { cn } from "@planner/lib/utils";
import { ARRIVEES, pageDeLaCle, type Arrivee, type EtatWordpress } from "@planner/lib/wordpress/regles";

export function WordpressSite({ canal, marqueId, wordpress }: { canal: CanalFiche; marqueId: string; wordpress: EtatWordpress }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [test, demarrer] = useTransition();
  const relie = wordpress.etat === "RELIE";
  const arrivee = wordpress.arrivee === "publie" ? "en ligne directement" : "en brouillon dans WordPress";

  function tester() {
    demarrer(async () => {
      const r = await testerConnexionWordpress({ marqueId, canalId: canal.id });
      if (r.ok) toast.success("WordPress répond et accepte la clé.");
      else toast.error(r.erreur);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[12px] bg-navy-50 px-3 py-2">
      <span className="mr-auto inline-flex min-w-0 items-center gap-1.5 text-[13px] font-bold text-foreground">
        {relie ? (
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-win-700" />
        ) : wordpress.etat === "A_REFAIRE" ? (
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-gold-700" />
        ) : (
          <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
        {relie ? (
          <span className="min-w-0">
            WordPress : connecté et testé
            <span className="font-semibold text-muted-foreground">
              {` · articles : ${arrivee}${wordpress.verifieLe ? ` · testé le ${formatDateHeure(wordpress.verifieLe)}` : ""}`}
            </span>
          </span>
        ) : wordpress.etat === "A_REFAIRE" ? (
          "WordPress : la connexion est à refaire"
        ) : (
          <span className="font-semibold text-muted-foreground">WordPress : pas encore connecté, aucun article ne part sur le site</span>
        )}
      </span>
      {wordpress.etat !== "NON_RELIE" && (
        <Button type="button" variant="ghost" size="sm" disabled={test} onClick={tester}>
          {test ? <Loader2 aria-hidden="true" className="animate-spin" /> : <PlugZap aria-hidden="true" />}
          Tester la connexion
        </Button>
      )}
      <Button type="button" variant={relie ? "outline" : "default"} size="sm" onClick={() => setOuvert(true)}>
        <KeyRound aria-hidden="true" />
        {relie ? "Réglages" : wordpress.etat === "A_REFAIRE" ? "Refaire la connexion" : "Connecter WordPress"}
      </Button>
      {ouvert && <DialogueWordpress canal={canal} marqueId={marqueId} wordpress={wordpress} onFermer={() => setOuvert(false)} />}
    </div>
  );
}

function DialogueWordpress({ canal, marqueId, wordpress, onFermer }: { canal: CanalFiche; marqueId: string; wordpress: EtatWordpress; onFermer(): void }) {
  const id = useId();
  const router = useRouter();
  const relie = wordpress.etat === "RELIE";
  const [utilisateur, setUtilisateur] = useState(wordpress.utilisateur ?? "");
  const [cle, setCle] = useState("");
  const [arrivee, setArrivee] = useState<Arrivee>(wordpress.arrivee);
  const [erreur, setErreur] = useState<string | null>(null);
  const [aDelier, setADelier] = useState(false);
  const [enCours, demarrer] = useTransition();
  const lien = pageDeLaCle(canal.urlPublique);
  // Déjà relié et pas de nouvelle clé : seul le choix d'arrivée change.
  const seulementArrivee = relie && !cle.trim();

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    demarrer(async () => {
      const base = { marqueId, canalId: canal.id, arrivee };
      const r = seulementArrivee ? await choisirArriveeWordpress(base) : await connecterWordpress({ ...base, utilisateur, cle });
      if (!r.ok) {
        setErreur(r.erreur);
        return;
      }
      toast.success(seulementArrivee ? "Réglage enregistré." : "WordPress connecté : la clé a été testée.");
      router.refresh();
      onFermer();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !enCours && onFermer()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl" showCloseButton={false}>
        <form className="grid gap-4" onSubmit={envoyer} noValidate autoComplete="off">
          <DialogHeader>
            <DialogTitle className="font-display text-lg leading-tight font-extrabold">{`WordPress de ${canal.libelle}`}</DialogTitle>
            <DialogDescription>
              Les articles programmés ici arrivent dans le blog du site, avec leurs images. Le travail de référencement, s&apos;il est allumé, améliore des titres Google et des phrases.
              Jamais le design, les prix ni une page entière.
            </DialogDescription>
          </DialogHeader>

          <Encart icone={KeyRound} titre="Créer la clé, une seule fois">
            <ol className="list-decimal space-y-1 pl-4">
              <li>Dans WordPress, crée de préférence un compte pour l&apos;agence avec le rôle « Éditeur » (« Gestionnaire de boutique » si le site vend des produits), et connecte-toi avec.</li>
              <li>Ouvre la page de la clé ci-dessous et approuve : WordPress affiche un mot de passe de 24 caractères.</li>
              <li>Colle-le ici. Il est essayé tout de suite, puis gardé chiffré.</li>
            </ol>
            {lien && (
              <a href={lien} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-2")}>
                <ExternalLink aria-hidden="true" />
                Ouvrir la page de la clé
              </a>
            )}
          </Encart>

          <div>
            <label htmlFor={`${id}-utilisateur`} className={CLASSE_LIBELLE}>
              Identifiant du compte WordPress
            </label>
            <input id={`${id}-utilisateur`} type="text" value={utilisateur} disabled={enCours} maxLength={200} autoComplete="off" onChange={(e) => setUtilisateur(e.target.value)} className={CLASSE_CHAMP} />
            <p className={CLASSE_AIDE}>La ligne « Identifiant » dans Comptes, Profil, ou l&apos;adresse e-mail du compte. Pas le nom donné à la clé.</p>
          </div>

          <div>
            <label htmlFor={`${id}-cle`} className={CLASSE_LIBELLE}>
              Mot de passe d&apos;application
            </label>
            <input
              id={`${id}-cle`}
              type="password"
              value={cle}
              disabled={enCours}
              maxLength={200}
              autoComplete="new-password"
              onChange={(e) => setCle(e.target.value)}
              placeholder={relie ? "Déjà enregistré" : ""}
              className={CLASSE_CHAMP}
            />
            <p className={CLASSE_AIDE}>
              {relie ? "Laisse vide pour garder la clé actuelle. " : ""}Jamais le mot de passe habituel du compte. Il se révoque à tout moment dans WordPress.
            </p>
          </div>

          <fieldset>
            <legend className={CLASSE_LIBELLE}>À l&apos;heure prévue, l&apos;article arrive</legend>
            <div className="grid gap-2">
              {ARRIVEES.map((a) => (
                <label key={a.cle} className={cn("flex cursor-pointer gap-2.5 rounded-[12px] border px-3 py-2.5", arrivee === a.cle ? "border-navy-700 bg-navy-50" : "border-border")}>
                  <input type="radio" name={`${id}-arrivee`} value={a.cle} checked={arrivee === a.cle} disabled={enCours} onChange={() => setArrivee(a.cle)} className="mt-1" />
                  <span>
                    <span className="block text-[13px] font-bold text-foreground">{a.libelle}</span>
                    <span className="block text-xs text-muted-foreground">{a.aide}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {erreur && (
            <Encart teinte="rouge" icone={TriangleAlert} alerte>
              {erreur}
            </Encart>
          )}

          <DialogFooter className="gap-2 sm:justify-between">
            {wordpress.etat !== "NON_RELIE" ? (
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
              <Button type="submit" disabled={enCours || (!seulementArrivee && (!utilisateur.trim() || !cle.trim()))}>
                {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
                {seulementArrivee ? "Enregistrer" : "Tester et connecter"}
              </Button>
            </span>
          </DialogFooter>
        </form>

        <DialogueConfirmation
          ouvert={aDelier}
          onOuvertChange={setADelier}
          titre={`Déconnecter le WordPress de « ${canal.libelle} » ?`}
          libelleConfirmer="Déconnecter"
          destructif
          onConfirmer={async () => {
            const r = await deconnecterWordpress({ marqueId, canalId: canal.id });
            if (!r.ok) return r.erreur;
            toast.success("WordPress déconnecté.");
            router.refresh();
            onFermer();
            return null;
          }}
        >
          <p>La clé est oubliée ici et plus aucun article ne part sur ce site. Ceux qui y sont déjà restent. Pense à révoquer aussi la clé dans WordPress.</p>
        </DialogueConfirmation>
      </DialogContent>
    </Dialog>
  );
}
