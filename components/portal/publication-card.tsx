"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";

import { gestePublicationAction, preparerExempleAction } from "@/app/(portail)/espace-client/actions";
import { CarrouselMedias } from "@/components/portal/carrousel-medias";
import type { PublicationEspace } from "@/lib/planner-espace";
import { cn } from "@/lib/utils";
import { ChampExemples } from "@planner/components/exemples/champ-exemples";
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
  const [texte, setTexte] = useState("");
  const [exemples, setExemples] = useState(SANS_EXEMPLE);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<null | "approuve" | "modifie">(null);
  const [pending, start] = useTransition();

  const reseaux = Array.from(new Set(p.reseaux.map((r) => RESEAU[r.reseau] ?? r.reseau)));
  const date = mode === "parue" ? quand(p.publieLe ?? p.dateProgrammee, p.fuseau) : quand(p.dateProgrammee, p.fuseau);

  const agir = (geste: "approuver" | "modifier") => {
    // Une demande sans mots ne dit pas quoi reprendre de l'exemple.
    if (geste === "modifier" && texte.trim().length < 2) return setErreur("Dites-nous en quelques mots ce qu'il faut changer.");
    const message = geste === "modifier" ? messageComplet(texte, exemples, true) : { texte: "" };
    if ("erreur" in message) return setErreur(message.erreur);
    start(async () => {
      setErreur(null);
      const r = await gestePublicationAction(geste, p.id, message.texte);
      if (r.error) setErreur(r.error);
      else setFait(geste === "approuver" ? "approuve" : "modifie");
    });
  };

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

      {mode === "programmee" && p.retour === "en_cours" && (
        <p className="rounded-[10px] bg-[#fff4dc] px-3 py-2 text-xs font-medium text-[#8a5300]">
          Votre demande de correction est en cours de traitement.
        </p>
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
            <div className="flex flex-col gap-2">
              <label htmlFor={`corr-${p.id}`} className="text-sm font-medium">
                Que faut-il changer ?
              </label>
              <textarea
                id={`corr-${p.id}`}
                value={texte}
                onChange={(e) => setTexte(e.target.value)}
                rows={3}
                placeholder="Exemple : le 24, nous fermons à 15h."
                className="w-full rounded-[10px] border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground/40"
              />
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
                  onClick={() => agir("modifier")}
                  className="rounded-[10px] bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:opacity-60"
                >
                  {pending ? "Envoi…" : "Envoyer la correction"}
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setOuvert(false)}
                  className="rounded-[10px] border border-border px-4 py-2.5 text-sm font-semibold hover:bg-muted"
                >
                  Annuler
                </button>
              </div>
            </div>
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
