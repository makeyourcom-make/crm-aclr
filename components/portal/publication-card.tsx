"use client";

import { ExternalLink, MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";

import { gestePublicationAction, preparerExempleAction } from "@/app/(portail)/espace-client/actions";
import { CarrouselMedias } from "@/components/portal/carrousel-medias";
import type { PublicationEspace } from "@/lib/planner-espace";
import { composerRetour, POINTS_RETOUR, RETOUR_VIDE } from "@/lib/portal-retour";
import { cn } from "@/lib/utils";
import { ChampExemples } from "@planner/components/exemples/champ-exemples";
import { FilCommentaires } from "@planner/components/validation/fil-commentaires";
import { envoiEnCours, messageComplet, SANS_EXEMPLE } from "@planner/lib/exemples/regles";

const RESEAU: Record<string, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  LINKEDIN: "LinkedIn",
  TIKTOK: "TikTok",
  YOUTUBE: "YouTube",
  GBP: "Fiche Google",
  SITE_WEB: "Site internet",
};

function quand(iso: string | null, fuseau: string): string {
  if (!iso) return "Date à définir";
  const d = new Date(iso);
  const jour = new Intl.DateTimeFormat("fr-CH", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: fuseau || "Europe/Zurich",
  }).format(d);
  const heure = new Intl.DateTimeFormat("fr-CH", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: fuseau || "Europe/Zurich",
  }).format(d);
  return `${jour.charAt(0).toUpperCase()}${jour.slice(1)} à ${heure.replace(":", "h")}`;
}

/** Un long texte se déplie ; à valider, il est toujours montré en entier. */
function Texte({ texte, court }: { texte: string; court: boolean }) {
  const [entier, setEntier] = useState(false);
  const replie = court && !entier && (texte.length > 260 || texte.split("\n").length > 6);
  return (
    <div>
      <p className={cn("text-sm leading-relaxed whitespace-pre-line", replie && "line-clamp-5")}>{texte}</p>
      {replie && (
        <button type="button" onClick={() => setEntier(true)} className="inline-flex min-h-11 items-center text-sm font-semibold text-info-700 underline-offset-4 hover:underline">
          Lire la suite
        </button>
      )}
    </div>
  );
}

const basculer = <T,>(liste: readonly T[], x: T): T[] => (liste.includes(x) ? liste.filter((y) => y !== x) : [...liste, x]);

/** Une réponse à toucher ; plusieurs peuvent rester allumées. */
function Choix({ actif, onClick, children }: { actif: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={actif}
      onClick={onClick}
      className={cn(
        "min-h-11 rounded-full border px-4 text-sm font-semibold",
        actif ? "border-foreground bg-foreground text-background" : "border-border bg-background hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

export function PublicationCard({
  p,
  mode,
  readOnly,
  decisionSeule = false,
}: {
  p: PublicationEspace;
  mode: "a-valider" | "programmee" | "parue";
  readOnly: boolean;
  /** Sous un article déjà affiché en entier : la date et les boutons suffisent. */
  decisionSeule?: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [saisie, setSaisie] = useState(RETOUR_VIDE);
  const [exemples, setExemples] = useState(SANS_EXEMPLE);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<null | "approuve" | "modifie" | "retour">(null);
  const [pending, start] = useTransition();

  const reseaux = Array.from(new Set(p.reseaux.map((r) => RESEAU[r.reseau] ?? r.reseau)));
  const date = mode === "parue" ? quand(p.publieLe ?? p.dateProgrammee, p.fuseau) : quand(p.dateProgrammee, p.fuseau);

  const agir = (geste: "approuver" | "modifier" | "commenter") => {
    const retour = geste === "approuver" ? { texte: "" } : composerRetour(date, reseaux, saisie);
    if ("erreur" in retour) return setErreur(retour.erreur);
    const message = geste === "approuver" ? retour : messageComplet(retour.texte, exemples, true);
    if ("erreur" in message) return setErreur(message.erreur);
    start(async () => {
      setErreur(null);
      const r = await gestePublicationAction(geste, p.id, message.texte);
      if (r.error) setErreur(r.error);
      else {
        setFait(geste === "approuver" ? "approuve" : geste === "modifier" ? "modifie" : "retour");
        setOuvert(false);
        setSaisie(RETOUR_VIDE);
        setExemples(SANS_EXEMPLE);
      }
    });
  };

  const formulaire = (geste: "modifier" | "commenter") => (
    <div className="flex flex-col gap-4">
      {reseaux.length > 1 && (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">Sur quel réseau ?</legend>
          <div className="flex flex-wrap gap-2">
            <Choix actif={saisie.reseaux.length === 0} onClick={() => setSaisie({ ...saisie, reseaux: [] })}>
              Tous les réseaux
            </Choix>
            {reseaux.map((r) => (
              <Choix key={r} actif={saisie.reseaux.includes(r)} onClick={() => setSaisie({ ...saisie, reseaux: basculer(saisie.reseaux, r) })}>
                {r}
              </Choix>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Que faut-il changer ?</legend>
        <div className="flex flex-wrap gap-2">
          {POINTS_RETOUR.map((q) => (
            <Choix key={q.cle} actif={saisie.points.includes(q.cle)} onClick={() => setSaisie({ ...saisie, points: basculer(saisie.points, q.cle) })}>
              {q.bouton}
            </Choix>
          ))}
        </div>
      </fieldset>
      {POINTS_RETOUR.filter((q) => saisie.points.includes(q.cle)).map((q) => (
        <div key={q.cle} className="flex flex-col gap-1.5">
          <label htmlFor={`corr-${p.id}-${q.cle}`} className="text-sm font-medium">
            {q.titre} : <span className="font-normal">{q.question}</span>
          </label>
          <textarea
            id={`corr-${p.id}-${q.cle}`}
            value={saisie.reponses[q.cle] ?? ""}
            onChange={(e) => setSaisie({ ...saisie, reponses: { ...saisie.reponses, [q.cle]: e.target.value } })}
            rows={2}
            maxLength={1000}
            placeholder={q.exemple}
            className="w-full rounded-[10px] border border-border bg-background px-3 py-2 text-base outline-none focus:border-foreground/40"
          />
        </div>
      ))}
      {geste === "commenter" && (
        <p className="text-xs text-muted-foreground">
          {p.retourSuspend
            ? "Dès votre envoi, la publication est mise en attente. Elle paraît une fois votre retour traité par notre équipe."
            : "Nous recevons votre retour aussitôt. La publication garde sa date."}
        </p>
      )}
      <ChampExemples
        vous
        valeur={exemples}
        changer={setExemples}
        preparer={(f) => preparerExempleAction(p.id, f.type, f.taille)}
        disabled={pending}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending || envoiEnCours(exemples)}
          onClick={() => agir(geste)}
          className="min-h-11 rounded-[10px] bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:opacity-60"
        >
          {pending ? "Envoi…" : geste === "modifier" ? "Envoyer la correction" : "Envoyer le retour"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => setOuvert(false)}
          className="min-h-11 rounded-[10px] border border-border px-4 py-2.5 text-sm font-semibold hover:bg-muted"
        >
          Fermer
        </button>
      </div>
    </div>
  );

  return (
    <article className="flex flex-col gap-3 rounded-[14px] border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold">{date}</span>
        <div className="flex flex-wrap gap-1.5">
          {reseaux.map((r) => (
            <span key={r} className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
              {r}
            </span>
          ))}
        </div>
      </div>

      {!decisionSeule && <CarrouselMedias medias={p.medias} />}

      {!decisionSeule && p.texte && <Texte texte={p.texte} court={mode !== "a-valider"} />}
      {!decisionSeule && p.reseaux.some((r) => r.format === "ARTICLE") && (
        <Link
          href={`/espace-client/blog/${p.id}`}
          className="inline-flex min-h-9 items-center self-start text-sm font-semibold text-info-700 underline underline-offset-2"
        >
          Lire l&apos;article en entier
        </Link>
      )}

      {mode === "programmee" && p.commentaires.length > 0 && (
        <FilCommentaires commentaires={p.commentaires.map((c, i) => ({ ...c, id: `${p.id}-${i}`, interne: false }))} />
      )}
      {mode === "programmee" && p.retour === "en_cours" && (
        <p className="rounded-[10px] bg-[#fff4dc] px-3 py-2 text-xs font-medium text-[#8a5300]">
          Votre retour est en cours de traitement.{p.retourSuspend && " La publication est en attente jusque-là."}
        </p>
      )}
      {mode === "programmee" && p.retour === "traite" && (
        <p className="rounded-[10px] bg-[#e3f7eb] px-3 py-2 text-xs font-medium text-[#0b7a3b]">Votre retour a été traité.</p>
      )}
      {mode === "programmee" && p.validation === "APPROUVEE" && p.valideeParNom && (
        <p className="text-xs text-muted-foreground">Validée par {p.valideeParNom}</p>
      )}
      {mode === "parue" && p.reseaux.some((r) => r.urlPublique) && (
        <div className="flex flex-wrap gap-2">
          {p.reseaux
            .filter((r) => r.urlPublique)
            .map((r) => (
              <a
                key={`${r.reseau}-${r.compte}`}
                href={r.urlPublique ?? "#"}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-border px-3.5 text-sm font-semibold hover:bg-muted"
              >
                Voir sur {RESEAU[r.reseau] ?? r.reseau}
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </a>
            ))}
        </div>
      )}

      {mode === "programmee" &&
        (readOnly ? (
          <p className="text-xs text-muted-foreground">Aperçu admin : le bouton « Faire un retour » est désactivé.</p>
        ) : ouvert ? (
          <>
            {formulaire("commenter")}
            {erreur && <p className="text-sm text-red-600">{erreur}</p>}
          </>
        ) : (
          <>
            {fait === "retour" && (
              <p role="status" className="rounded-[10px] bg-[#e8eeff] px-3 py-2.5 text-sm font-medium text-[#2350c9]">
                Bien reçu, merci. Nous nous en occupons{p.retourSuspend ? ", et la publication attend notre correction" : ""}.
              </p>
            )}
            <button
              type="button"
              onClick={() => setOuvert(true)}
              className="inline-flex min-h-11 items-center gap-2 self-start rounded-[10px] border border-border px-4 text-sm font-semibold hover:bg-muted"
            >
              <MessageSquarePlus aria-hidden="true" className="size-4" />
              {p.commentaires.length > 0 ? "Écrire un autre message" : "Faire un retour"}
            </button>
          </>
        ))}

      {mode === "a-valider" && fait === "approuve" && (
        <p className="rounded-[10px] bg-[#e3f7eb] px-3 py-2.5 text-sm font-medium text-[#0b7a3b]">
          Merci, c&apos;est validé. La publication partira à la date prévue.
        </p>
      )}
      {mode === "a-valider" && fait === "modifie" && (
        <p className="rounded-[10px] bg-[#e8eeff] px-3 py-2.5 text-sm font-medium text-[#2350c9]">
          Bien reçu. Nous corrigeons et vous la renvoyons pour validation.
        </p>
      )}

      {mode === "a-valider" && !fait && (
        <>
          {p.accordAutoLe && (
            <p className="text-xs text-muted-foreground">
              Sans réponse de votre part, elle sera validée automatiquement le {quand(p.accordAutoLe, p.fuseau).toLowerCase()}.
            </p>
          )}
          {readOnly ? (
            <p className="text-xs text-muted-foreground">Aperçu admin : les boutons sont désactivés.</p>
          ) : ouvert ? (
            formulaire("modifier")
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => agir("approuver")}
                className="rounded-[10px] bg-[#12a150] px-4 py-3 text-sm font-semibold text-white hover:bg-[#0b7a3b] disabled:opacity-60"
              >
                {pending ? "Envoi…" : "Valider"}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setOuvert(true)}
                className="rounded-[10px] border border-border px-4 py-3 text-sm font-semibold hover:bg-muted"
              >
                Demander une correction
              </button>
            </div>
          )}
          {erreur && <p className="text-sm text-red-600">{erreur}</p>}
        </>
      )}
    </article>
  );
}
