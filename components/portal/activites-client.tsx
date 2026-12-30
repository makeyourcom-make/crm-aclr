"use client";

/**
 * Listes de « Mon activité » (espace client) : avis, commentaires, nouveaux
 * abonnés. Un avis montre la réponse préparée, à valider ou à modifier ; le
 * reste pose une question, à laquelle le client répond oui ou non.
 */
import { Check, Clock, Heart, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";

import { gesteActiviteAction } from "@/app/(portail)/espace-client/actions";
import type { ActiviteClient, GesteClient } from "@/lib/portal-activites";
import { cn } from "@/lib/utils";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { formatRelatif } from "@planner/lib/format";

const LISTES = [
  { famille: "avis", titre: "Avis", vide: "Aucun avis à traiter.", rien: "Aucun avis relevé." },
  { famille: "commentaires", titre: "Commentaires", vide: "Aucun commentaire à traiter.", rien: "Aucun commentaire relevé." },
  { famille: "abonnes", titre: "Nouveaux abonnés", vide: "Aucun nouvel abonné à traiter.", rien: "Aucun nouvel abonné relevé." },
] as const;

/** Lignes montrées d'abord dans chaque liste. */
const PAS = 10;
/** Lignes lues au plus par liste et par entité (`listerActivites`). */
const LIMITE = 150;

const BOUTON =
  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[10px] px-3.5 text-sm font-semibold outline-none focus-visible:ring-4 focus-visible:ring-navy-100 disabled:opacity-60";
const PLEIN = "bg-foreground text-background hover:opacity-90";
const CONTOUR = "border border-border bg-card hover:bg-muted";

export function ColonnesActivite({
  activites,
  plusieurs,
  tout,
  lectureSeule,
}: {
  activites: ActiviteClient[];
  /** Plusieurs entités à l'écran : chaque ligne dit laquelle. */
  plusieurs: boolean;
  tout: boolean;
  lectureSeule: boolean;
}) {
  return (
    <div className="grid items-start gap-4 xl:grid-cols-3">
      {LISTES.map((l) => (
        <Liste
          key={`${l.famille}-${tout}`}
          titre={l.titre}
          vide={tout ? l.rien : l.vide}
          activites={activites.filter((a) => a.famille === l.famille)}
          plusieurs={plusieurs}
          lectureSeule={lectureSeule}
        />
      ))}
    </div>
  );
}

function Liste({
  titre,
  vide,
  activites,
  plusieurs,
  lectureSeule,
}: {
  titre: string;
  vide: string;
  activites: ActiviteClient[];
  plusieurs: boolean;
  lectureSeule: boolean;
}) {
  const [montrees, setMontrees] = useState(PAS);
  const reste = activites.length - montrees;
  return (
    <section aria-label={titre} className="flex min-w-0 flex-col gap-3 rounded-[14px] border border-border bg-card p-4">
      <h2 className="flex items-center justify-between gap-2 text-base font-bold">
        {titre}
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
          {activites.length >= LIMITE ? `${LIMITE}+` : activites.length}
        </span>
      </h2>
      {activites.length === 0 ? (
        <p className="text-sm text-muted-foreground">{vide}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {activites.slice(0, montrees).map((a) => (
            <Ligne key={a.id} a={a} plusieurs={plusieurs} lectureSeule={lectureSeule} />
          ))}
        </ul>
      )}
      {reste > 0 && (
        <button type="button" onClick={() => setMontrees((n) => n + PAS)} className={cn(BOUTON, CONTOUR)}>
          Voir plus ({reste})
        </button>
      )}
    </section>
  );
}

function Ligne({ a, plusieurs, lectureSeule }: { a: ActiviteClient; plusieurs: boolean; lectureSeule: boolean }) {
  const routeur = useRouter();
  const [ouvert, setOuvert] = useState(false);
  // Tant que le client n'a rien tapé, le champ suit la réponse préparée.
  const [tape, setTexte] = useState<string | null>(null);
  const texte = tape ?? a.reponse ?? a.reponseProposee ?? "";
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const abonne = a.famille === "abonnes";
  const avis = a.famille === "avis";
  const avisAValider = avis && a.etat === "question" && a.actif;

  const agir = (geste: GesteClient) =>
    demarrer(async () => {
      setErreur(null);
      const r = await gesteActiviteAction({ activiteId: a.id, geste });
      if (r.error) {
        setErreur(r.error);
        return;
      }
      setOuvert(false);
      routeur.refresh();
    });

  const bouton = (libelle: ReactNode, geste: GesteClient | (() => void), plein = false) => (
    <button
      type="button"
      disabled={enCours || (lectureSeule && typeof geste !== "function")}
      onClick={() => (typeof geste === "function" ? geste() : agir(geste))}
      className={cn(BOUTON, plein ? PLEIN : CONTOUR)}
    >
      {libelle}
    </button>
  );

  const nom = <span className="font-bold break-words">{a.auteur}</span>;

  return (
    <li className="flex flex-col gap-2.5 py-4 first:pt-0 last:pb-0">
      <div className="flex items-start gap-2.5">
        <PastilleReseau reseau={a.reseau} taille="sm" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-snug">
            {a.auteurUrl ? (
              <a href={a.auteurUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {nom}
              </a>
            ) : (
              nom
            )}
            {a.etoiles !== null && (
              <span role="img" aria-label={`${a.etoiles} étoiles sur 5`} className="ml-1.5 whitespace-nowrap text-amber-500">
                {"★".repeat(a.etoiles)}
                <span className="text-navy-100">{"★".repeat(5 - a.etoiles)}</span>
              </span>
            )}
            {a.recommande && (
              <span className={cn("ml-1.5 text-xs font-bold", a.recommande === "oui" ? "text-win-700" : "text-alert-700")}>
                {a.recommande === "oui" ? "vous recommande" : "ne vous recommande pas"}
              </span>
            )}
            {abonne && " s'est abonné à votre compte"}
          </p>
          {!abonne && (
            <p className={cn("mt-1 text-sm leading-relaxed break-words whitespace-pre-line", !a.texte && "text-muted-foreground")}>
              {a.texte || (avis ? "Note laissée sans texte." : "Autocollant ou image, sans texte.")}
            </p>
          )}
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {a.reseauNom}
            {plusieurs && ` · ${a.marque}`} · <span suppressHydrationWarning>relevé {formatRelatif(a.vueLe)}</span>
            {a.sous && ` · sous « ${a.sous} »`}
            {a.lien && (
              <>
                {" · "}
                <a href={a.lien} target="_blank" rel="noopener noreferrer" className="-my-3 inline-block py-3 font-semibold underline hover:text-foreground">
                  voir la publication
                </a>
              </>
            )}
          </p>
        </div>
      </div>

      {(a.repondu || a.aime || a.suivi) && (
        <p className="flex flex-wrap gap-1.5">
          {a.repondu && <Fait>Répondu</Fait>}
          {a.aime && <Fait>Aimé</Fait>}
          {a.suivi && <Fait>Suivi en retour</Fait>}
        </p>
      )}
      {a.reponse && !ouvert && (
        <p className="rounded-[10px] bg-muted px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-line">
          <span className="font-semibold">{a.repondu ? "Réponse envoyée" : "Réponse prévue"} :</span> {a.reponse}
        </p>
      )}
      {a.incident && (
        <p role="status" className="flex items-start gap-2 rounded-[10px] bg-alert-50 px-3 py-2 text-sm text-alert-700">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {a.incident.texte}
        </p>
      )}

      {ouvert || avisAValider ? (
        <div className={cn("flex flex-col gap-2", a.reponseProposee && "rounded-[10px] bg-gold-50 p-3")}>
          <label htmlFor={`rep-${a.id}`} className="text-sm font-semibold">
            {a.reponseProposee ? "Réponse proposée, à valider ou à modifier" : `Votre réponse à ${a.auteur}`}
          </label>
          <textarea
            id={`rep-${a.id}`}
            value={texte}
            rows={avis ? 4 : 2}
            maxLength={a.reponseMax}
            autoFocus={ouvert}
            placeholder={avisAValider && a.reseau === "GBP" ? "Nous préparons une réponse pour vous. Vous pouvez aussi l'écrire vous-même." : undefined}
            onChange={(e) => setTexte(e.target.value)}
            className="w-full rounded-[10px] border border-border bg-background px-3 py-2 text-base outline-none focus:border-foreground/40 md:text-sm"
          />
          <p className="text-xs text-muted-foreground">
            {texte.length} / {a.reponseMax} caractères. Votre réponse sera visible par tous.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={enCours || lectureSeule || !texte.trim()}
              onClick={() => agir({ type: "repondre", texte })}
              className={cn(BOUTON, PLEIN, "min-h-11")}
            >
              {enCours ? "Envoi…" : avis ? "Valider et publier" : "Envoyer"}
            </button>
            {avisAValider ? (
              <button type="button" disabled={enCours || lectureSeule} onClick={() => agir({ type: "ignorer" })} className={cn(BOUTON, CONTOUR, "min-h-11")}>
                Ne pas répondre
              </button>
            ) : (
              <button type="button" disabled={enCours} onClick={() => setOuvert(false)} className={cn(BOUTON, CONTOUR, "min-h-11")}>
                Annuler
              </button>
            )}
          </div>
          {lectureSeule && <p className="text-xs text-muted-foreground">Aperçu admin : l&apos;envoi est désactivé.</p>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {a.etat === "question" && a.actif && (
            <>
              <span className="mr-1 text-sm font-semibold">{abonne ? "Vous abonner en retour ?" : "Répondre ?"}</span>
              {a.suivreALaMain ? (
                <a href={a.auteurUrl ?? `https://www.tiktok.com/@${a.auteur}`} target="_blank" rel="noopener noreferrer" className={cn(BOUTON, PLEIN)}>
                  Ouvrir dans TikTok
                </a>
              ) : abonne ? (
                bouton("Oui", { type: "suivre" }, true)
              ) : (
                bouton("Oui", () => setOuvert(true), true)
              )}
              {bouton(a.suivreALaMain ? "Retirer" : "Non", { type: "ignorer" })}
              {a.aimable &&
                !a.aime &&
                bouton(
                  <>
                    <Heart aria-hidden="true" className="size-4" />
                    Juste aimer
                  </>,
                  { type: "aimer" },
                )}
            </>
          )}
          {a.etat === "attente" && (
            <>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                <Clock aria-hidden="true" className="size-4" />
                {abonne ? "Abonnement prévu" : a.reponse ? "Envoi prévu" : "J'aime prévu"}, au prochain passage
              </span>
              {bouton("Annuler", { type: "annuler" })}
            </>
          )}
          {a.etat === "incident" && (
            <>
              {a.incident?.reessayer && a.actif && bouton("Réessayer", { type: "reessayer" }, true)}
              {bouton("Ignorer", { type: "ignorer" })}
            </>
          )}
          {a.etat === "ignoree" && bouton("Ignoré : revenir dessus", { type: "remettre" })}
        </div>
      )}
      {erreur && (
        <p role="alert" className="text-sm text-alert-700">
          {erreur}
        </p>
      )}
    </li>
  );
}

function Fait({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-win-50 px-2 py-0.5 text-xs font-bold text-win-700">
      <Check aria-hidden="true" className="size-3" />
      {children}
    </span>
  );
}
