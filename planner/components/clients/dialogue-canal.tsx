"use client";

/**
 * Fenêtre d'ajout ou de modification d'un canal : réseau, nom, type de compte
 * (LinkedIn et Facebook : page ou profil personnel), adresse publique, façon de publier et, pour Metricool, numéro de
 * la marque dans Metricool.
 */
import type { Fournisseur, Reseau } from "@myc/planner-prisma";
import { Loader2 } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { ajouterCanalClient, enregistrerCanal } from "@/app/(app)/planner/clients/actions";
import { ChoixExplique } from "@planner/components/clients/champs";
import { Encart } from "@planner/components/commun/encart";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE,
} from "@planner/components/commun/styles-formulaire";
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
import {
  aPageOuProfil,
  EXEMPLES_LIBELLE_CANAL,
  EXPLICATIONS_FOURNISSEUR,
  fournisseurParDefaut,
  fournisseursPermis,
  libellesSousType,
  SOUS_TYPES_LINKEDIN,
  type SousTypeLinkedin,
} from "@planner/lib/marques/regles";
import { ADRESSE_MAX, LIBELLE_CANAL_MAX } from "@planner/lib/marques/schemas";
import { voieProposee } from "@planner/lib/marques/synchro";
import type { CanalFiche } from "@planner/lib/marques/vues";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";

interface DialogueCanalProps {
  marqueId: string;
  /** Canal à modifier ; absent pour un ajout. */
  canal?: CanalFiche;
  /** Numéro de marque Metricool déjà utilisé par ce client, proposé d'office. */
  numeroMetricoolConnu: string | null;
  onFermer(): void;
}

function sousTypeInitial(canal?: CanalFiche): SousTypeLinkedin {
  return canal?.sousType === "PROFIL" ? "PROFIL" : "PAGE";
}

/** Le composant est monté à l'ouverture : son état repart de zéro à chaque fois. */
export function DialogueCanal({ marqueId, canal, numeroMetricoolConnu, onFermer }: DialogueCanalProps) {
  const id = useId();
  const [reseau, setReseau] = useState<Reseau>(canal?.reseau ?? "INSTAGRAM");
  const [libelle, setLibelle] = useState(canal?.libelle ?? "");
  const [sousType, setSousType] = useState<SousTypeLinkedin>(sousTypeInitial(canal));
  const [urlPublique, setUrlPublique] = useState(canal?.urlPublique ?? "");
  const [fournisseur, setFournisseur] = useState<Fournisseur>(
    canal?.fournisseur ?? fournisseurParDefaut("INSTAGRAM", numeroMetricoolConnu),
  );
  const [aBlanc, setABlanc] = useState(canal?.aBlanc ?? false);
  const [numero, setNumero] = useState(canal?.metricoolBlogId ?? numeroMetricoolConnu ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  // Un canal déjà réglé autrement (fenêtre connectée, ancien réglage Metricool)
  // garde son réglage tant que la personne n'en choisit pas un autre.
  const proposes = fournisseursPermis(reseau);
  const reglageGarde =
    canal && canal.reseau === reseau && !proposes.includes(canal.fournisseur) ? canal.fournisseur : null;
  const permis: readonly Fournisseur[] = reglageGarde ? [...proposes, reglageGarde] : proposes;
  const fournisseurChoisi = permis.includes(fournisseur) ? fournisseur : permis[0];
  const reglageInchange = reglageGarde !== null && fournisseurChoisi === reglageGarde;
  // À l'ajout, la connexion du compte ne se règle pas ici : elle se fait ensuite, dans la liste.
  const voie = voieProposee({ reseau, sousType: aPageOuProfil(reseau) ? sousType : null });
  const aideSynchro = canal
    ? null
    : voie === "META"
      ? "Pour que le Planner publie lui-même sur ce compte : ajoute le canal, puis clique sur « Synchroniser » dans la liste. Tu choisiras entre te connecter toi-même dans une fenêtre, avec les identifiants du compte, et la connexion officielle Meta."
      : voie === "GOOGLE"
        ? "Pour que le Planner publie lui-même sur cette chaîne : ajoute le canal, puis clique sur « Synchroniser » dans la liste. Tu donneras ton accord sur l'écran de Google."
        : voie === "FENETRE"
          ? "Pour que le Planner publie lui-même sur ce compte : ajoute le canal, puis clique sur « Synchroniser » dans la liste. Tu te connecteras toi-même dans une fenêtre, sur ton ordinateur."
          : null;

  function changerReseau(prochain: Reseau) {
    setReseau(prochain);
    // Le moteur suit le réseau tant que la personne n'a pas choisi elle-même.
    setFournisseur(fournisseurParDefaut(prochain, numeroMetricoolConnu));
  }

  function envoyer(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (libelle.trim() === "") {
      setErreur("Donne un nom à ce canal.");
      return;
    }
    setErreur(null);
    const donnees = {
      libelle,
      sousType: aPageOuProfil(reseau) ? sousType : (canal?.sousType ?? null),
      urlPublique: urlPublique || null,
      // L'essai ne concerne qu'un canal que le Planner publie lui-même (fenêtre, connexion YouTube ou Meta).
      ...(canal && (fournisseurChoisi === "NAVIGATEUR" || fournisseurChoisi === "YOUTUBE" || fournisseurChoisi === "META")
        ? { aBlanc }
        : {}),
      // Réglage gardé tel quel : on n'envoie rien, le serveur n'y touche pas.
      ...(reglageInchange
        ? {}
        : { fournisseur: fournisseurChoisi, metricoolBlogId: fournisseurChoisi === "METRICOOL" ? numero : null }),
    };
    demarrer(async () => {
      const resultat = canal
        ? await enregistrerCanal({ marqueId, canalId: canal.id, donnees })
        : await ajouterCanalClient({ marqueId, donnees: { reseau, ...donnees } });
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        return;
      }
      toast.success(canal ? "Canal enregistré." : "Canal ajouté.");
      onFermer();
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(ouvrir) => {
        if (!ouvrir && !enCours) onFermer();
      }}
    >
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        <form className="grid gap-4" onSubmit={envoyer} noValidate>
          <DialogHeader>
            <DialogTitle className="font-display text-lg leading-tight font-extrabold">
              {canal ? "Modifier le canal" : "Ajouter un canal"}
            </DialogTitle>
            <DialogDescription>
              Un canal est un compte ou un site sur lequel tu publies pour ce client. Tu peux en
              avoir plusieurs sur le même réseau.
            </DialogDescription>
          </DialogHeader>

          {canal ? (
            <div>
              <p className={CLASSE_LIBELLE}>Réseau</p>
              <PastilleReseau reseau={canal.reseau} avecLibelle taille="md" />
            </div>
          ) : (
            <div>
              <label htmlFor={`${id}-reseau`} className={CLASSE_LIBELLE}>
                Réseau
              </label>
              <select
                id={`${id}-reseau`}
                value={reseau}
                disabled={enCours}
                onChange={(e) => changerReseau(e.target.value as Reseau)}
                className={CLASSE_LISTE}
              >
                {LISTE_RESEAUX.map((r) => (
                  <option key={r} value={r}>
                    {LIBELLES_RESEAU[r]}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor={`${id}-libelle`} className={CLASSE_LIBELLE}>
              Nom du canal
            </label>
            <input
              id={`${id}-libelle`}
              type="text"
              value={libelle}
              onChange={(e) => setLibelle(e.target.value)}
              maxLength={LIBELLE_CANAL_MAX}
              autoComplete="off"
              autoCapitalize="none"
              autoFocus
              required
              disabled={enCours}
              aria-describedby={`${id}-libelle-aide`}
              className={CLASSE_CHAMP}
              placeholder={EXEMPLES_LIBELLE_CANAL[reseau]}
            />
            <p id={`${id}-libelle-aide`} className={CLASSE_AIDE}>
              C&apos;est le nom que tu verras en choisissant où publier.
            </p>
          </div>

          {aPageOuProfil(reseau) && (
            <ChoixExplique<SousTypeLinkedin>
              nom={`${id}-sous-type`}
              legende={`Type de compte ${LIBELLES_RESEAU[reseau]}`}
              valeur={sousType}
              onChange={setSousType}
              disabled={enCours}
              enLigne
              options={SOUS_TYPES_LINKEDIN.map((valeur) => ({
                valeur,
                titre: libellesSousType(reseau)[valeur],
              }))}
            />
          )}

          <div>
            <label htmlFor={`${id}-url`} className={CLASSE_LIBELLE}>
              Adresse publique <span className="font-medium text-muted-foreground">(facultatif)</span>
            </label>
            <input
              id={`${id}-url`}
              type="url"
              inputMode="url"
              value={urlPublique}
              onChange={(e) => setUrlPublique(e.target.value)}
              maxLength={ADRESSE_MAX}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={enCours}
              className={CLASSE_CHAMP}
              placeholder="https://"
            />
          </div>

          {permis.length > 1 ? (
            <ChoixExplique<Fournisseur>
              nom={`${id}-fournisseur`}
              legende="Comment les publications partent-elles ?"
              valeur={fournisseurChoisi}
              onChange={setFournisseur}
              disabled={enCours}
              options={permis.map((valeur) => ({
                valeur,
                titre: EXPLICATIONS_FOURNISSEUR[valeur].titre,
                detail: EXPLICATIONS_FOURNISSEUR[valeur].detail,
              }))}
            />
          ) : (
            <Encart teinte="bleu" titre={EXPLICATIONS_FOURNISSEUR.MANUEL.titre}>
              Un site se publie toujours à la main. {EXPLICATIONS_FOURNISSEUR.MANUEL.detail}
            </Encart>
          )}

          {aideSynchro && (
            <Encart teinte="bleu" titre="Te connecter au compte, c'est l'étape d'après">
              {aideSynchro}
            </Encart>
          )}

          {canal && fournisseurChoisi === "YOUTUBE" && (
            <div>
              <label htmlFor={`${id}-en-prive`} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-bold text-foreground">
                <input
                  id={`${id}-en-prive`}
                  type="checkbox"
                  checked={aBlanc}
                  disabled={enCours}
                  onChange={(e) => setABlanc(e.target.checked)}
                  aria-describedby={`${id}-en-prive-aide`}
                  className="size-4 accent-navy-700"
                />
                Essai en privé sur cette chaîne
              </label>
              <p id={`${id}-en-prive-aide`} className={CLASSE_AIDE}>
                Coché : à l&apos;heure prévue, la vidéo est envoyée sur la chaîne en privé, quelle que soit
                la visibilité choisie. Personne ne la voit, même si le Planner est en mode réel. Utile
                pour essayer une chaîne qui vient d&apos;être connectée.
              </p>
            </div>
          )}

          {canal && fournisseurChoisi === "META" && (
            <div>
              <label htmlFor={`${id}-sans-publier`} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-bold text-foreground">
                <input
                  id={`${id}-sans-publier`}
                  type="checkbox"
                  checked={aBlanc}
                  disabled={enCours}
                  onChange={(e) => setABlanc(e.target.checked)}
                  aria-describedby={`${id}-sans-publier-aide`}
                  className="size-4 accent-navy-700"
                />
                Essai sans publier sur ce compte
              </label>
              <p id={`${id}-sans-publier-aide`} className={CLASSE_AIDE}>
                Coché : à l&apos;heure prévue, le Planner vérifie l&apos;accord Meta et la lecture des
                médias, sans rien publier, même s&apos;il est en mode réel. Utile pour essayer un
                compte qui vient d&apos;être connecté.
              </p>
            </div>
          )}

          {canal && fournisseurChoisi === "NAVIGATEUR" && (
            <div>
              <label htmlFor={`${id}-a-blanc`} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-bold text-foreground">
                <input
                  id={`${id}-a-blanc`}
                  type="checkbox"
                  checked={aBlanc}
                  disabled={enCours}
                  onChange={(e) => setABlanc(e.target.checked)}
                  aria-describedby={`${id}-a-blanc-aide`}
                  className="size-4 accent-navy-700"
                />
                Essai à blanc sur ce canal
              </label>
              <p id={`${id}-a-blanc-aide`} className={CLASSE_AIDE}>
                Coché : tout est rempli {canal.reseau === "GBP" ? "sur la fiche Google, dans ton Chrome" : "à l'heure prévue dans la fenêtre du compte"}, sans cliquer sur
                le bouton final. Rien ne part sur ce canal, même si le Planner est en mode réel. Utile
                pour essayer un nouveau compte.
              </p>
            </div>
          )}

          {fournisseurChoisi === "METRICOOL" && !reglageInchange && (
            <div>
              <label htmlFor={`${id}-numero`} className={CLASSE_LIBELLE}>
                Numéro de la marque dans Metricool
              </label>
              <input
                id={`${id}-numero`}
                type="text"
                inputMode="numeric"
                value={numero}
                onChange={(e) => setNumero(e.target.value)}
                maxLength={24}
                autoComplete="off"
                disabled={enCours}
                aria-describedby={`${id}-numero-aide`}
                className={CLASSE_CHAMP}
                placeholder="1883968"
              />
              <p id={`${id}-numero-aide`} className={CLASSE_AIDE}>
                Il se lit dans l&apos;adresse de Metricool, après « blogId= ». Le compte du réseau
                doit déjà être relié à cette marque dans Metricool.
              </p>
            </div>
          )}

          {erreur && (
            <Encart teinte="rouge" alerte>
              {erreur}
            </Encart>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={onFermer}>
              Annuler
            </Button>
            <Button type="submit" size="lg" disabled={enCours}>
              {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
              {enCours ? "Enregistrement…" : canal ? "Enregistrer" : "Ajouter le canal"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
