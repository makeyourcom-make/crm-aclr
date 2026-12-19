"use client";

/**
 * Synchroniser un canal par une fenêtre connectée, depuis la fiche du client
 * (LinkedIn, TikTok, profil Facebook : pas de connexion officielle ; Instagram
 * et page Facebook : au choix de la personne, à la place de l'accord de Meta).
 *
 * Deux temps : choisir la fenêtre (une existante du même réseau, ou une
 * nouvelle), puis s'y connecter soi-même. Le Planner ouvre la fenêtre sur
 * l'ordinateur du poste ; il ne se connecte jamais à la place de la personne.
 */
import { AppWindow, CircleCheck, Loader2, RefreshCw, TriangleAlert, Unlink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { creerFenetre, ordonner, rattacher } from "@/app/(app)/planner/connexions/actions";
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
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import type { CanalFiche, FenetreFiche } from "@planner/lib/marques/vues";
import { cn } from "@planner/lib/utils";

const NOUVELLE = "nouvelle";

/** Nom d'un compte, sans arobase ni majuscules, pour comparer un canal et une fenêtre. */
function nomDeCompte(texte: string | null | undefined): string {
  return (texte ?? "").trim().replace(/^@/, "").toLowerCase();
}

/** Compte Instagram attendu par un canal : son nom s'il commence par une arobase, sinon son adresse publique. */
function compteInstagram(canal: CanalFiche): string {
  if (canal.libelle.trim().startsWith("@")) return nomDeCompte(canal.libelle);
  return nomDeCompte(canal.urlPublique?.match(/instagram\.com\/([A-Za-z0-9._]+)/i)?.[1]);
}

export const TEXTE_STATUT: Record<FenetreFiche["statut"], string> = {
  CONNECTE: "Connectée",
  A_RECONNECTER: "À reconnecter",
  NON_CONNECTE: "Pas encore connectée",
};

export const CLASSE_STATUT: Record<FenetreFiche["statut"], string> = {
  CONNECTE: "bg-win-50 text-win-700",
  A_RECONNECTER: "bg-gold-50 text-gold-700",
  NON_CONNECTE: "bg-navy-50 text-muted-foreground",
};

interface DialogueFenetreProps {
  canal: CanalFiche;
  marqueNom: string;
  /** Fenêtres du même réseau que le canal. */
  fenetres: FenetreFiche[];
  /** Fenêtre à laquelle le canal est déjà rattaché. */
  actuelle: FenetreFiche | null;
  posteEnLigne: boolean;
  onFermer(): void;
}

export function DialogueFenetre({ canal, marqueNom, fenetres, actuelle, posteEnLigne, onFermer }: DialogueFenetreProps) {
  const id = useId();
  const router = useRouter();
  const nomReseau = LIBELLES_RESEAU[canal.reseau];
  // Un compte relié par Meta garde Meta : la fenêtre vient en complément.
  const enComplement = canal.fournisseur === "META";
  // Une fenêtre Instagram ne sert qu'un compte : le poste le vérifie avant de publier.
  const unCompteParFenetre = canal.reseau === "INSTAGRAM";
  const attendu = unCompteParFenetre ? compteInstagram(canal) : "";
  const duMemeCompte = attendu ? fenetres.find((f) => nomDeCompte(f.compte) === attendu) : undefined;
  const [choix, setChoix] = useState<string>(
    unCompteParFenetre ? (duMemeCompte?.id ?? NOUVELLE) : (fenetres[0]?.id ?? NOUVELLE),
  );
  const [libelle, setLibelle] = useState(
    (unCompteParFenetre && attendu ? `${nomReseau} @${attendu}` : `${nomReseau} ${marqueNom}`).slice(0, 80),
  );
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function fermer() {
    if (!enCours) onFermer();
  }

  /** Demande au poste d'ouvrir la fenêtre ; sans poste en marche, dit quoi faire. */
  async function ouvrir(sessionId: string): Promise<string | null> {
    if (!posteEnLigne) return null;
    const ordre = await ordonner({ sessionId, ordre: "OUVRIR_FENETRE" });
    return ordre.ok ? null : ordre.erreur;
  }

  function synchroniser() {
    setErreur(null);
    demarrer(async () => {
      let sessionId = choix;
      let dejaConnectee = fenetres.find((f) => f.id === choix)?.statut === "CONNECTE";
      if (choix === NOUVELLE) {
        const creation = await creerFenetre({ reseau: canal.reseau, libelle });
        if (!creation.ok) return setErreur(creation.erreur);
        sessionId = creation.id;
        dejaConnectee = false;
      }
      const lien = await rattacher({ canalId: canal.id, sessionId, complement: enComplement });
      if (!lien.ok) return setErreur(lien.erreur);

      if (dejaConnectee) {
        toast.success(
          enComplement
            ? `La fenêtre est rattachée à « ${canal.libelle} », en complément de Meta.`
            : `« ${canal.libelle} » est synchronisé : il publiera par cette fenêtre.`,
        );
      } else {
        const refus = await ouvrir(sessionId);
        if (refus) toast.error(refus);
        else if (posteEnLigne) toast.success(`La fenêtre s'ouvre sur ton ordinateur : connecte-toi à ${nomReseau} dedans.`);
        else toast.message("Le canal est rattaché à la fenêtre. Elle s'ouvrira quand le poste de publication tournera sur ton ordinateur.");
      }
      router.refresh();
      onFermer();
    });
  }

  function lancer(travail: () => Promise<{ ok: true } | { ok: false; erreur: string }>, reussite: string, fermerEnsuite = false) {
    setErreur(null);
    demarrer(async () => {
      const resultat = await travail();
      if (!resultat.ok) return setErreur(resultat.erreur);
      toast.success(reussite);
      router.refresh();
      if (fermerEnsuite) onFermer();
    });
  }

  return (
    <Dialog open onOpenChange={(ouvert) => !ouvert && fermer()}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="font-display text-lg leading-snug font-extrabold">
            {actuelle
              ? `Fenêtre de « ${canal.libelle} »`
              : enComplement
                ? `Ajouter une fenêtre à « ${canal.libelle} »`
                : `Synchroniser « ${canal.libelle} »`}
          </DialogTitle>
          <DialogDescription render={<div />} className="space-y-2 leading-relaxed">
            <p>
              {enComplement
                ? `Ce compte publie par la connexion Meta. Une fenêtre de navigateur, sur ton ordinateur, vient en complément : tu t'y connectes toi-même, une seule fois, et le Planner passe par elle quand une publication demande un réglage que Meta ne propose pas (J'aime masqués, recadrage, musique d'un Reel Facebook…).`
                : `Le Planner publie sur ${nomReseau} par une fenêtre de navigateur, sur ton ordinateur. Tu t'y connectes toi-même, une seule fois ; le Planner publie ensuite par elle. L'ordinateur doit être allumé à l'heure des publications.`}
            </p>
          </DialogDescription>
        </DialogHeader>

        {!posteEnLigne && (
          <Encart teinte="or" icone={TriangleAlert} titre="Le poste de publication ne répond pas">
            Les fenêtres s&apos;ouvrent sur l&apos;ordinateur qui porte le poste. Tant qu&apos;il ne tourne pas,
            la fenêtre ne peut ni s&apos;ouvrir ni publier.
          </Encart>
        )}

        {actuelle ? (
          <div className="space-y-3">
            <div className="rounded-[12px] bg-navy-50/60 px-3.5 py-3">
              <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-foreground">
                <AppWindow aria-hidden="true" className="size-4 text-info-700" />
                {actuelle.libelle}
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", CLASSE_STATUT[actuelle.statut])}>
                  {TEXTE_STATUT[actuelle.statut]}
                </span>
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                {actuelle.statut === "CONNECTE"
                  ? `${actuelle.compte ? `Compte connecté : ${actuelle.compte}. ` : ""}${enComplement ? "Elle vient en complément de Meta." : "Ce canal publie par cette fenêtre."}`
                  : actuelle.statut === "A_RECONNECTER"
                    ? (actuelle.incident ??
                      `${nomReseau} demande de se reconnecter. Ouvre la fenêtre et règle ce qu'il demande : le Planner ne le fera pas à ta place.`)
                    : `Personne ne s'est encore connecté dans cette fenêtre. Ouvre-la, connecte-toi à ${nomReseau}, puis vérifie la connexion.`}
              </p>
              {actuelle.ordreEnAttente && (
                <p className="mt-1 text-[13px] font-bold text-info-700" role="status">
                  Demande transmise au poste…
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="lg"
                variant={actuelle.statut === "CONNECTE" ? "outline" : "default"}
                disabled={enCours || !posteEnLigne}
                onClick={() =>
                  lancer(
                    () => ordonner({ sessionId: actuelle.id, ordre: "OUVRIR_FENETRE" }),
                    "La fenêtre s'ouvre sur ton ordinateur. Connecte-toi dedans.",
                  )
                }
              >
                <AppWindow aria-hidden="true" />
                {actuelle.statut === "CONNECTE" ? "Ouvrir la fenêtre" : "Ouvrir pour me connecter"}
              </Button>
              <Button
                type="button"
                size="lg"
                variant="outline"
                disabled={enCours || !posteEnLigne}
                onClick={() =>
                  lancer(() => ordonner({ sessionId: actuelle.id, ordre: "VERIFIER_SESSION" }), "Vérification demandée.")
                }
              >
                <RefreshCw aria-hidden="true" />
                Vérifier la connexion
              </Button>
              <Button
                type="button"
                size="lg"
                variant="ghost"
                disabled={enCours}
                onClick={() =>
                  lancer(
                    () => rattacher({ canalId: canal.id, sessionId: null }),
                    enComplement
                      ? "Fenêtre détachée : le canal reste relié par Meta."
                      : "Canal détaché : il repasse en publication à la main.",
                    true,
                  )
                }
              >
                <Unlink aria-hidden="true" />
                Détacher
              </Button>
            </div>
          </div>
        ) : (
          <fieldset className="space-y-2" disabled={enCours}>
            <legend className={CLASSE_LIBELLE}>{enComplement ? "Quelle fenêtre ajouter ?" : "Par quelle fenêtre publier ?"}</legend>
            {fenetres.map((fenetre) => (
              <label
                key={fenetre.id}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-[12px] border px-3.5 py-3",
                  choix === fenetre.id ? "border-navy-700 bg-navy-50/60" : "border-border",
                )}
              >
                <input
                  type="radio"
                  name={`${id}-fenetre`}
                  className="mt-1 size-4 accent-navy-700"
                  checked={choix === fenetre.id}
                  onChange={() => setChoix(fenetre.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-foreground">
                    {fenetre.libelle}
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", CLASSE_STATUT[fenetre.statut])}>
                      {TEXTE_STATUT[fenetre.statut]}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-[13px] text-muted-foreground">
                    {fenetre.compte ? `Compte connecté : ${fenetre.compte}` : "Compte pas encore lu dans la fenêtre"}
                  </span>
                </span>
              </label>
            ))}
            <label
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-[12px] border px-3.5 py-3",
                choix === NOUVELLE ? "border-navy-700 bg-navy-50/60" : "border-border",
              )}
            >
              <input
                type="radio"
                name={`${id}-fenetre`}
                className="mt-1 size-4 accent-navy-700"
                checked={choix === NOUVELLE}
                onChange={() => setChoix(NOUVELLE)}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-foreground">Une nouvelle fenêtre</span>
                <span className="mt-0.5 block text-[13px] text-muted-foreground">
                  {unCompteParFenetre && attendu
                    ? `Tu t'y connecteras au compte @${attendu}, avec son identifiant et son mot de passe.`
                    : `Pour un compte ${nomReseau} qui n'est connecté dans aucune fenêtre.`}
                </span>
              </span>
            </label>
            {choix === NOUVELLE && (
              <div className="pl-1">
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
                />
              </div>
            )}
            {fenetres.length > 0 && (
              <p className={CLASSE_AIDE}>
                {unCompteParFenetre
                  ? "Une fenêtre = un compte Instagram. Le Planner vérifie que la fenêtre est bien connectée au compte du canal avant de publier : prends une fenêtre par compte."
                  : "Une fenêtre = un compte connecté. Si le compte d'une fenêtre existante gère aussi ce canal, choisis-la : pas besoin de se reconnecter."}
              </p>
            )}
          </fieldset>
        )}

        {erreur && (
          <Encart teinte="rouge" alerte>
            {erreur}
          </Encart>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={fermer}>
            {actuelle ? "Fermer" : "Annuler"}
          </Button>
          {!actuelle && (
            <Button
              type="button"
              size="lg"
              disabled={enCours || (choix === NOUVELLE && libelle.trim().length < 2)}
              onClick={synchroniser}
            >
              {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CircleCheck aria-hidden="true" />}
              {enCours ? "Un instant…" : enComplement ? "Ajouter la fenêtre" : "Synchroniser"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
