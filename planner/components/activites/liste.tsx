"use client";

/**
 * Liste des activités (écran « Activité », contrat section 25) : un commentaire
 * ou un nouvel abonné par ligne, avec les gestes possibles. Un geste demandé ici
 * est fait par le poste dans la minute, dans la fenêtre du compte.
 */
import type { Reseau } from "@myc/planner-prisma";
import { Check, Clock, ExternalLink, Heart, RotateCcw, Send, TriangleAlert, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { gesteActivite } from "@/app/(app)/planner/activites/actions";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { CLASSE_CHAMP_PETIT, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { AIME_RECOMMANDATION, aimeHorsFenetre, etoilesAvis, familleActivite, recommandationFacebook, reponseMax, suiviHorsFenetre, type ActiviteVue } from "@planner/lib/activites/regles";
import { formatRelatif } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

interface CompteCourt {
  canalId: string;
  reseau: Reseau;
  libelle: string;
  marque: string;
  /** Pourquoi ce compte ne peut pas s'abonner en retour (page LinkedIn), s'il ne le peut pas. */
  sansSuiviEnRetour?: string | null;
  /** Pourquoi ses commentaires ne peuvent pas être aimés d'ici, le cas échéant. */
  sansAime?: string | null;
}

type Geste = { aimer?: boolean; reponse?: string | null; premiere?: boolean; suivre?: boolean; classer?: boolean; reessayer?: boolean };

function Etat({ fait, attente, texte }: { fait: boolean; attente: boolean; texte: [string, string] }) {
  if (!fait && !attente) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold",
        fait ? "bg-win-50 text-win-700" : "bg-navy-50 text-muted-foreground",
      )}
    >
      {fait ? <Check className="size-3" aria-hidden="true" /> : <Clock className="size-3" aria-hidden="true" />}
      {fait ? texte[0] : texte[1]}
    </span>
  );
}

function LigneActivite({ activite, compte }: { activite: ActiviteVue; compte: CompteCourt | undefined }) {
  const routeur = useRouter();
  const [a, setA] = useState(activite);
  const [saisie, setSaisie] = useState(false);
  // Tant que rien n'est tapé, le champ suit la proposition : elle s'affiche dès que l'agent l'a écrite.
  const [tape, setTexte] = useState<string | null>(null);
  const texte = tape ?? activite.reponse ?? activite.reponseProposee ?? "";
  const [enCours, demarrer] = useTransition();
  const commentaire = a.type === "COMMENTAIRE";
  // Avis d'une fiche Google : sa note est rangée dans `publication` (section 61).
  const etoiles = compte?.reseau === "GBP" ? etoilesAvis(a.publication) : null;
  const maximum = compte ? reponseMax(compte.reseau) : 500;
  // Recommandation d'une page Facebook (section 63) : un avis, qui se répond mais ne s'aime pas.
  const recommande = compte?.reseau === "FACEBOOK" ? recommandationFacebook(a.publication) : null;
  const avis = etoiles !== null || recommande !== null;
  const sansAime = compte ? (compte.sansAime ?? aimeHorsFenetre(compte.reseau) ?? (recommande ? AIME_RECOMMANDATION : null)) : null;
  // Instagram : la « publication » d'un commentaire est son adresse sur le réseau.
  const adresse = commentaire && a.publication?.startsWith("https://") ? a.publication : null;

  const geste = (demande: Geste, message: string) =>
    demarrer(async () => {
      const resultat = await gesteActivite({ activiteId: a.id, geste: demande });
      if (!resultat.ok) {
        toast.error(resultat.erreur);
        return;
      }
      setA(resultat.activite);
      setSaisie(false);
      toast.success(message);
      routeur.refresh();
    });

  // TikTok : l'abonnement en retour se fait dans l'application ; la ligne ouvre le profil.
  const suivreALaMain = !commentaire && compte ? suiviHorsFenetre(compte.reseau) !== null : false;
  const reponseEnAttente = Boolean(a.reponse) && !a.reponduLe;
  const suiviEnAttente = !commentaire && !suivreALaMain && a.aSuivre && !a.suiviLe;
  const aimeEnAttente = commentaire && a.aAimer && !a.aimeLe;
  const enAttente = !a.classeeLe && !a.incident && (reponseEnAttente || suiviEnAttente || aimeEnAttente);
  // Une seule question par ligne, à laquelle on répond Oui ou Non ; la ligne s'en va une fois le geste fait.
  const question =
    a.classeeLe || a.incident || enAttente
      ? null
      : commentaire
        ? a.reponduLe
          ? null
          : "Répondre ?"
        : a.suiviLe || (compte?.sansSuiviEnRetour && !suivreALaMain)
          ? null
          : "Suivre en retour ?";
  // Avis : jamais « Oui / Non ». La réponse est là, sous l'avis : on la valide, ou on la corrige (demande d'Arthur, 30.12.2026).
  const aValider = question !== null && commentaire && avis;
  const quoi = commentaire ? (a.texte ? a.texte : avis ? "(note sans texte)" : "(autocollant ou image, sans texte)") : "s'est abonné";

  return (
    <li className="flex flex-col gap-2.5 py-3.5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {compte && <PastilleReseau reseau={compte.reseau} taille="sm" className="mt-0.5" />}
          <div className="min-w-0">
            <p className="text-sm leading-snug text-foreground">
              {a.auteurUrl ? (
                <a href={a.auteurUrl} target="_blank" rel="noreferrer" className="font-bold hover:underline">
                  {avis ? "" : "@"}
                  {a.auteur}
                </a>
              ) : (
                <span className="font-bold">
                  {avis ? "" : "@"}
                  {a.auteur}
                </span>
              )}
              {etoiles !== null && (
                <span className="ml-1.5 whitespace-nowrap text-amber-500" aria-label={`${etoiles} étoiles sur 5`} title={`${etoiles} sur 5`}>
                  {"★".repeat(etoiles)}
                  <span className="text-navy-100">{"★".repeat(5 - etoiles)}</span>
                </span>
              )}
              {recommande !== null && (
                <span className={cn("ml-1.5 whitespace-nowrap text-xs font-bold", recommande === "oui" ? "text-win-700" : "text-alert-700")}>
                  {recommande === "oui" ? "recommande" : "ne recommande pas"}
                </span>
              )}
              {!commentaire && a.texte && a.texte !== a.auteur ? <span className="text-muted-foreground"> ({a.texte})</span> : null}{" "}
              <span className={cn("break-words", commentaire && !a.texte && "text-muted-foreground")}>{commentaire ? `: ${quoi}` : quoi}</span>
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {compte ? `${compte.libelle} · ${compte.marque} · ` : ""}
              {etoiles !== null ? "avis Google relevé" : recommande ? "recommandation Facebook relevée" : "relevé"} {formatRelatif(a.vueLe)}
              {commentaire && a.publication && !adresse && !avis ? ` · sous « ${a.publication.slice(0, 70)}${a.publication.length > 70 ? "…" : ""} »` : ""}
              {adresse && (
                <>
                  {" · "}
                  <a href={adresse} target="_blank" rel="noreferrer" className="font-bold underline hover:text-foreground">
                    voir le commentaire
                  </a>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Etat fait={Boolean(a.aimeLe)} attente={false} texte={["Aimé", ""]} />
          <Etat fait={Boolean(a.reponduLe)} attente={false} texte={["Répondu", ""]} />
          <Etat fait={Boolean(a.suiviLe)} attente={false} texte={["Suivi en retour", ""]} />
        </div>
      </div>

      {a.reponse && (
        <p className="rounded-[10px] bg-navy-50/60 px-3 py-2 text-xs leading-relaxed text-foreground">
          <span className="font-bold">{a.reponduLe ? "Réponse envoyée" : "Réponse prévue"}</span>
          {a.demandePar ? ` (par ${a.demandePar === "regle" ? "la règle du compte" : a.demandePar})` : ""} : « {a.reponse} »
        </p>
      )}
      {a.incident && (
        <div className="flex items-start gap-2 rounded-[10px] bg-alert-50 py-2 pl-3 pr-2 text-xs leading-relaxed text-alert-700">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <p role="status" className="min-w-0 flex-1">
            {a.incident} Le geste n&apos;est pas refait tout seul.
          </p>
          {!a.classeeLe && (
            <button
              type="button"
              aria-label={`Retirer ce message, ${a.auteur}`}
              title="Retirer de la liste"
              disabled={enCours}
              onClick={() => geste({ classer: true }, "Retiré de la liste.")}
              className="-my-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-alert-700/10 focus-visible:outline-2 focus-visible:outline-alert-700 disabled:opacity-50"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {aValider && (
        <div className="flex flex-col gap-2 rounded-[10px] bg-gold-50 p-3">
          <label htmlFor={`reponse-${a.id}`} className="text-xs font-bold text-foreground">
            {activite.reponseProposee ? "Réponse proposée, à valider ou à modifier" : etoiles !== null ? "Réponse en préparation" : "Ta réponse"}
          </label>
          <textarea id={`reponse-${a.id}`} rows={4} maxLength={maximum} value={texte} disabled={enCours} onChange={(e) => setTexte(e.target.value)} placeholder={etoiles !== null ? "Elle s'affichera ici toute seule. Tu peux aussi l'écrire toi-même." : undefined} className={CLASSE_ZONE_TEXTE} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={enCours || !texte.trim()}
              onClick={() => geste({ reponse: texte.trim(), premiere: true }, etoiles !== null ? "Validée : la réponse part sur la fiche Google dans les minutes qui viennent, Chrome ouvert." : "Validée : la réponse part au prochain passage du robot.")}
            >
              <Check aria-hidden="true" />
              Valider et publier
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={enCours} onClick={() => geste({ classer: true }, "C'est noté : rien ne sera répondu.")}>
              Ne pas répondre
            </Button>
          </div>
        </div>
      )}

      {saisie && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            className={cn(CLASSE_CHAMP_PETIT, "min-w-[220px] flex-1")}
            aria-label={`Réponse à @${a.auteur}`}
            value={texte}
            maxLength={maximum}
            autoFocus
            onChange={(e) => setTexte(e.target.value)}
            placeholder="Ta réponse"
          />
          <span className="text-xs text-muted-foreground">
            {texte.length} / {maximum}
          </span>
          <Button
            type="button"
            size="sm"
            disabled={enCours || !texte.trim()}
            onClick={() => geste({ reponse: texte.trim(), ...(sansAime || a.aimeLe ? {} : { aimer: true }) }, "C'est noté : le robot répond à son prochain passage.")}
          >
            <Send aria-hidden="true" />
            Envoyer
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {question && !saisie && !aValider && (
          <>
            <span className="text-sm font-bold text-foreground">{question}</span>
            {suivreALaMain ? (
              <a href={a.auteurUrl ?? `https://www.tiktok.com/@${a.auteur}`} target="_blank" rel="noreferrer" className={buttonVariants({ size: "xs" })}>
                <ExternalLink aria-hidden="true" />
                Ouvrir dans TikTok
              </a>
            ) : (
              <Button
                type="button"
                size="xs"
                disabled={enCours}
                onClick={() =>
                  commentaire
                    ? setSaisie(true)
                    : geste({ suivre: true }, "C'est noté : le robot s'abonne à son prochain passage.")
                }
              >
                Oui
              </Button>
            )}
            <Button type="button" variant="outline" size="xs" disabled={enCours} onClick={() => geste({ classer: true }, suivreALaMain ? "Retiré de la liste." : "C'est noté : rien ne sera fait.")}>
              {suivreALaMain ? "Retirer" : "Non"}
            </Button>
            {commentaire && !avis && !sansAime && !a.aimeLe && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={enCours}
                onClick={() => geste({ aimer: true }, "C'est noté : le robot met un J'aime à son prochain passage.")}
              >
                <Heart aria-hidden="true" />
                Juste aimer
              </Button>
            )}
          </>
        )}
        {saisie && (
          <Button type="button" variant="ghost" size="xs" disabled={enCours} onClick={() => setSaisie(false)}>
            Annuler
          </Button>
        )}
        {enAttente && (
          <>
            <Etat fait={false} attente texte={["", "Au prochain passage du robot"]} />
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={enCours}
              onClick={() =>
                geste(commentaire ? { reponse: null, ...(a.aAimer ? { aimer: false } : {}) } : { suivre: false }, "Annulé : rien ne partira.")
              }
            >
              Annuler
            </Button>
          </>
        )}
        {a.incident && !suivreALaMain && (
          <Button type="button" variant="outline" size="xs" disabled={enCours} onClick={() => geste({ reessayer: true }, "Le geste sera retenté au prochain passage.")}>
            <RotateCcw aria-hidden="true" />
            Réessayer
          </Button>
        )}
        {a.classeeLe && (
          <Button type="button" variant="ghost" size="xs" disabled={enCours} onClick={() => geste({ classer: false }, "La question est reposée.")}>
            <RotateCcw aria-hidden="true" />
            Reposer la question
          </Button>
        )}
      </div>
    </li>
  );
}

function Colonne({ titre, vide, activites, parCanal }: { titre: string; vide: string; activites: ActiviteVue[]; parCanal: Map<string, CompteCourt> }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-[14px] border border-border bg-card/60 p-4" aria-label={titre}>
      <h3 className="flex items-center justify-between gap-2 text-sm font-bold text-foreground">
        {titre}
        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-navy-50 px-1.5 text-[11px] tabular-nums text-muted-foreground">{activites.length}</span>
      </h3>
      {activites.length === 0 ? (
        <p className="text-xs text-muted-foreground">{vide}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {activites.map((activite) => (
            <LigneActivite key={`${activite.id}-${activite.aimeLe}-${activite.reponduLe}-${activite.suiviLe}-${activite.incident}`} activite={activite} compte={parCanal.get(activite.canalId)} />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Trois colonnes (demande d'Arthur, 18.12) : les avis (fiches Google, recommandations Facebook),
 * les commentaires des réseaux sociaux, les nouveaux abonnés.
 */
export function ListeActivites({ activites, comptes }: { activites: ActiviteVue[]; comptes: CompteCourt[] }) {
  const parCanal = new Map(comptes.map((c) => [c.canalId, c]));
  const de = (famille: ReturnType<typeof familleActivite>) => activites.filter((a) => familleActivite(a, parCanal.get(a.canalId)?.reseau) === famille);
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Colonne titre="Avis" vide="Aucun avis à traiter." activites={de("avis")} parCanal={parCanal} />
      <Colonne
        titre="Commentaires des réseaux"
        vide="Aucun commentaire à traiter sur Instagram, Facebook, LinkedIn ou TikTok."
        activites={de("commentaires")}
        parCanal={parCanal}
      />
      <Colonne titre="Nouveaux abonnés" vide="Aucun nouvel abonné à traiter." activites={de("abonnes")} parCanal={parCanal} />
    </div>
  );
}
