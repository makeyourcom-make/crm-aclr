"use client";

/**
 * Réglage du suivi d'un compte (écran « Activité », contrat section 25) :
 * allumer le suivi, nombre de passages par jour, règles (aimer, s'abonner en
 * retour, réponses programmées) et bouton « Relever maintenant ».
 */
import { ChevronDown, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { reglerSuiviCompte, releverActivites } from "@/app/(app)/planner/activites/actions";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { CLASSE_AIDE, CLASSE_CHAMP_PETIT, CLASSE_LIBELLE, CLASSE_LISTE_PETITE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { Switch } from "@planner/components/ui/switch";
import {
  aimeHorsFenetre,
  GESTES_PAR_JOUR_MAX,
  HEURES_PASSAGE,
  REGLES_REPONSE_MAX,
  reponseMax,
  type CompteSuivi,
  type RegleReponse,
  type SuiviActivite,
} from "@planner/lib/activites/regles";
import { formatRelatif, pluriel } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

const ETATS_PASSAGE: Record<string, string> = {
  EN_ATTENTE: "en attente du poste",
  EN_COURS: "en cours dans la fenêtre",
  FAIT: "fait",
  ECHEC: "arrêté",
};

function Ligne({
  titre,
  aide,
  coche,
  surChange,
  inactif,
}: {
  titre: string;
  aide: string;
  coche: boolean;
  surChange: (valeur: boolean) => void;
  inactif?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-[13px] font-bold text-foreground">
          {titre}
        </label>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{aide}</p>
      </div>
      <Switch id={id} checked={coche} onCheckedChange={surChange} disabled={inactif} />
    </div>
  );
}

export function ReglagesSuivi({ compte }: { compte: CompteSuivi }) {
  const routeur = useRouter();
  const [suivi, setSuivi] = useState<SuiviActivite>(compte.suivi);
  const [ouvert, setOuvert] = useState(false);
  const [mots, setMots] = useState("");
  const [reponse, setReponse] = useState("");
  const [enCours, demarrer] = useTransition();
  const idMots = useId();
  const idReponse = useId();
  const idPassages = useId();
  const idPlafond = useId();
  const maximum = reponseMax(compte.reseau);
  const sansAime = aimeHorsFenetre(compte.reseau);

  const enregistrer = (demande: SuiviActivite, message: string) => {
    const avant = suivi;
    const suivant = {
      ...demande,
      ...(sansAime ? { aimerCommentaires: false } : {}),
      ...(compte.sansSuiviEnRetour ? { suivreEnRetour: false } : {}),
    };
    setSuivi(suivant);
    demarrer(async () => {
      const resultat = await reglerSuiviCompte({ canalId: compte.canalId, suivi: suivant });
      if (!resultat.ok) {
        setSuivi(avant);
        toast.error(resultat.erreur);
        return;
      }
      setSuivi(resultat.suivi);
      toast.success(message);
      routeur.refresh();
    });
  };

  const relever = () =>
    demarrer(async () => {
      const resultat = await releverActivites({ canalId: compte.canalId });
      if (!resultat.ok) {
        toast.error(resultat.erreur);
        return;
      }
      toast.success("Lecture demandée : le poste passe dans la fenêtre du compte. Recharge la page dans une minute.");
      routeur.refresh();
    });

  const ajouterRegle = () => {
    const liste = mots
      .split(",")
      .map((m) => m.trim())
      .filter((m) => m.length >= 2);
    if (liste.length === 0 || !reponse.trim()) {
      toast.error("Donne au moins un mot (deux lettres ou plus) et la réponse à envoyer.");
      return;
    }
    const regle: RegleReponse = { mots: liste.slice(0, 10), reponse: reponse.trim().slice(0, maximum) };
    enregistrer({ ...suivi, reponses: [...suivi.reponses, regle] }, "Réponse programmée ajoutée.");
    setMots("");
    setReponse("");
  };

  const heures = HEURES_PASSAGE[suivi.passagesParJour].map((h) => h.replace(":", " h ")).join(" et ");
  const regles =
    (suivi.aimerCommentaires && !sansAime ? 1 : 0) + (suivi.suivreEnRetour && !compte.sansSuiviEnRetour ? 1 : 0) + suivi.reponses.length;

  return (
    <div className="rounded-[16px] border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <PastilleReseau reseau={compte.reseau} taille="md" />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-foreground">{compte.libelle}</p>
            <p className="text-xs text-muted-foreground">
              {compte.marque}
              {compte.dernierPassage
                ? ` · dernier passage ${formatRelatif(compte.dernierPassage.le)} (${ETATS_PASSAGE[compte.dernierPassage.statut] ?? compte.dernierPassage.statut})`
                : " · aucun passage pour l'instant"}
              {compte.enAttente > 0 ? ` · ${pluriel(compte.enAttente, "geste")} en attente` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/planner/activites?compte=${compte.canalId}`} className="text-xs font-bold text-muted-foreground underline hover:text-foreground">
            Voir ses activités
          </Link>
          <Button type="button" variant="outline" size="sm" onClick={relever} disabled={enCours || !compte.pret}>
            {enCours ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
            Relever maintenant
          </Button>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-foreground" id={`${idPassages}-suivi`}>
              Suivi
            </span>
            <Switch
              aria-labelledby={`${idPassages}-suivi`}
              checked={suivi.actif}
              disabled={enCours || (!compte.pret && !suivi.actif)}
              onCheckedChange={(actif) => enregistrer({ ...suivi, actif }, actif ? `Suivi allumé : passage à ${heures}.` : "Suivi éteint.")}
            />
          </div>
          <Button type="button" variant="ghost" size="sm" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
            Règles{regles > 0 ? ` (${regles})` : ""}
            <ChevronDown className={cn("transition-transform", ouvert && "rotate-180")} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {(compte.motif || compte.aBlanc || (compte.dernierPassage?.statut === "ECHEC" && compte.dernierPassage.message)) && (
        <p className="border-t border-border px-4 py-2.5 text-xs leading-relaxed text-muted-foreground">
          {compte.motif ??
            (compte.dernierPassage?.statut === "ECHEC" && compte.dernierPassage.message
              ? `Dernier passage arrêté : ${compte.dernierPassage.message}`
              : "Ce compte est en essai à blanc : les gestes sont trouvés dans la fenêtre, rien n'est cliqué ni envoyé.")}
        </p>
      )}

      {ouvert && (
        <div className="flex flex-col gap-5 border-t border-border p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={idPassages} className={CLASSE_LIBELLE}>
                Passages par jour
              </label>
              <select
                id={idPassages}
                className={CLASSE_LISTE_PETITE}
                value={suivi.passagesParJour}
                disabled={enCours}
                onChange={(e) => enregistrer({ ...suivi, passagesParJour: e.target.value === "2" ? 2 : 1 }, "Passages enregistrés.")}
              >
                <option value="1">Un passage (8 h)</option>
                <option value="2">Deux passages (8 h et 17 h)</option>
              </select>
              <p className={CLASSE_AIDE}>Deux passages pour un compte qui reçoit beaucoup de commentaires.</p>
            </div>
            <div>
              <label htmlFor={idPlafond} className={CLASSE_LIBELLE}>
                Gestes par jour, au plus
              </label>
              <input
                id={idPlafond}
                type="number"
                min={1}
                max={GESTES_PAR_JOUR_MAX}
                className={CLASSE_CHAMP_PETIT}
                defaultValue={suivi.gestesParJour}
                disabled={enCours}
                onBlur={(e) => {
                  const valeur = Math.round(Number(e.target.value));
                  if (!Number.isFinite(valeur) || valeur < 1 || valeur > GESTES_PAR_JOUR_MAX) {
                    e.target.value = String(suivi.gestesParJour);
                    return;
                  }
                  if (valeur !== suivi.gestesParJour) enregistrer({ ...suivi, gestesParJour: valeur }, "Plafond enregistré.");
                }}
              />
              <p className={CLASSE_AIDE}>J&apos;aime, réponses et abonnements comptés ensemble. Le reste attend le lendemain.</p>
            </div>
          </div>

          <Ligne
            titre="Aimer chaque nouveau commentaire"
            aide={sansAime ?? "Le poste met un « J'aime » sur les commentaires arrivés depuis le passage précédent."}
            coche={suivi.aimerCommentaires && !sansAime}
            inactif={enCours || Boolean(sansAime)}
            surChange={(aimerCommentaires) => enregistrer({ ...suivi, aimerCommentaires }, aimerCommentaires ? "Règle allumée." : "Règle éteinte.")}
          />
          <Ligne
            titre="S'abonner en retour à chaque nouvel abonné"
            aide={compte.sansSuiviEnRetour ?? "À n'allumer que sur les comptes où tu rends tous les abonnements. Éteint : tu choisis dans la liste, personne par personne."}
            coche={suivi.suivreEnRetour && !compte.sansSuiviEnRetour}
            inactif={enCours || Boolean(compte.sansSuiviEnRetour)}
            surChange={(suivreEnRetour) => enregistrer({ ...suivi, suivreEnRetour }, suivreEnRetour ? "Règle allumée." : "Règle éteinte.")}
          />

          <div>
            <p className="text-[13px] font-bold text-foreground">Réponses programmées</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Si un nouveau commentaire contient l&apos;un des mots, le poste envoie la réponse. La première règle qui correspond l&apos;emporte ; sans règle, aucune réponse ne part
              toute seule.
            </p>
            {suivi.reponses.length > 0 && (
              <ul className="mt-3 flex flex-col gap-2">
                {suivi.reponses.map((regle, rang) => (
                  <li key={`${regle.mots.join("|")}-${rang}`} className="flex items-start justify-between gap-3 rounded-[12px] border border-border bg-navy-50/50 px-3 py-2.5">
                    <div className="min-w-0 text-xs leading-relaxed">
                      <p className="font-bold text-foreground">Si le commentaire contient : {regle.mots.join(", ")}</p>
                      <p className="mt-0.5 break-words text-muted-foreground">Répondre : « {regle.reponse} »</p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Supprimer la réponse programmée pour ${regle.mots.join(", ")}`}
                      disabled={enCours}
                      onClick={() => enregistrer({ ...suivi, reponses: suivi.reponses.filter((_, r) => r !== rang) }, "Réponse programmée supprimée.")}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {suivi.reponses.length < REGLES_REPONSE_MAX && (
              <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
                <div>
                  <label htmlFor={idMots} className={CLASSE_LIBELLE}>
                    Mots, séparés par une virgule
                  </label>
                  <input id={idMots} className={CLASSE_CHAMP_PETIT} value={mots} onChange={(e) => setMots(e.target.value)} placeholder="prix, tarif, combien" />
                </div>
                <div>
                  <label htmlFor={idReponse} className={CLASSE_LIBELLE}>
                    Réponse ({reponse.length} / {maximum})
                  </label>
                  <input
                    id={idReponse}
                    className={CLASSE_CHAMP_PETIT}
                    value={reponse}
                    maxLength={maximum}
                    onChange={(e) => setReponse(e.target.value)}
                    placeholder="Merci ! On t'écrit en message privé."
                  />
                </div>
                <Button type="button" variant="outline" size="sm" onClick={ajouterRegle} disabled={enCours}>
                  <Plus aria-hidden="true" />
                  Ajouter
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
