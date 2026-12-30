"use client";

import { ExternalLink, MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";

import { gestePublicationAction, preparerExempleAction } from "@/app/(portail)/espace-client/actions";
import { CarrouselMedias } from "@/components/portal/carrousel-medias";
import { Choix } from "@/components/portal/choix";
import { ChoixUsage, FormulaireRetour, Zone } from "@/components/portal/formulaire-retour";
import type { PublicationEspace } from "@/lib/planner-espace";
import { composerReponse, composerRetour, demandeUnFichier, formeDuVisuel, RETOUR_VIDE, type ContexteRetour } from "@/lib/portal-retour";
import { textesParReseau, type TexteReseau } from "@/lib/portal-textes";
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

/** Le texte de chaque réseau, un à la fois : le client voit exactement ce qui paraîtra. */
function Textes({ textes, court }: { textes: TexteReseau[]; court: boolean }) {
  const [choisi, setChoisi] = useState(0);
  const t = textes[choisi] ?? textes[0];
  if (!t) return null;
  return (
    <div className="flex flex-col gap-2">
      {textes.length > 1 && (
        <div role="group" aria-label="Texte par réseau" className="flex flex-wrap gap-2">
          {textes.map((x, i) => (
            <Choix key={x.reseaux.join()} actif={i === choisi} onClick={() => setChoisi(i)}>
              {x.reseaux.join(" et ")}
            </Choix>
          ))}
        </div>
      )}
      {t.titre && <p className="text-sm font-semibold break-words">{t.titre}</p>}
      {t.texte && <Texte key={choisi} texte={t.texte} court={court} />}
    </div>
  );
}

export function PublicationCard({
  p,
  mode,
  readOnly,
  decisionSeule = false,
  compte = null,
}: {
  p: PublicationEspace;
  mode: "a-valider" | "programmee" | "parue";
  readOnly: boolean;
  /** Sous un article déjà affiché en entier : la date et les boutons suffisent. */
  decisionSeule?: boolean;
  /** Le compte, quand la personne en voit plusieurs : elle sait toujours lequel elle corrige. */
  compte?: string | null;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [saisie, setSaisie] = useState(RETOUR_VIDE);
  const [exemples, setExemples] = useState(SANS_EXEMPLE);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<null | "approuve" | "modifie" | "retour">(null);
  const [apercu, setApercu] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const reseaux = Array.from(new Set(p.reseaux.map((r) => RESEAU[r.reseau] ?? r.reseau)));
  const date = mode === "parue" ? quand(p.publieLe ?? p.dateProgrammee, p.fuseau) : quand(p.dateProgrammee, p.fuseau);

  const textes = textesParReseau(p, (r) => RESEAU[r] ?? r);

  const contexte: ContexteRetour = { compte, quand: date, reseaux, forme: formeDuVisuel(p.medias), nbMedias: p.medias.length };

  // En aperçu, l'administrateur essaie tout le formulaire ; il ne peut ni joindre ni envoyer.
  const avecFichiers = exemples.fichiers.length > 0 || (readOnly && saisie.source === "joint");

  const agir = (geste: "approuver" | "modifier" | "commenter") => {
    const retour = geste === "approuver" ? { texte: "" } : p.attendReponse ? composerReponse(saisie, avecFichiers) : composerRetour(contexte, saisie, avecFichiers);
    if ("erreur" in retour) return setErreur(retour.erreur);
    const message = geste === "approuver" ? retour : messageComplet(retour.texte, exemples, true);
    if ("erreur" in message) return setErreur(message.erreur);
    if (readOnly) {
      setErreur(null);
      return setApercu(message.texte);
    }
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
      {compte && (
        <p className="text-sm">
          Votre retour porte sur le compte <strong>{compte}</strong>.
        </p>
      )}
      {p.attendReponse ? (
        <Zone point="autre" libelle="Votre réponse" exemple="Répondez à notre question, ou joignez le fichier demandé." saisie={saisie} changer={setSaisie} />
      ) : (
        <FormulaireRetour contexte={contexte} medias={p.medias} saisie={saisie} changer={setSaisie} />
      )}
      <ChampExemples
        vous
        valeur={exemples}
        changer={setExemples}
        preparer={(f) => preparerExempleAction(p.id, f.type, f.taille)}
        disabled={pending || readOnly}
      />
      {exemples.fichiers.length > 0 && !(demandeUnFichier(contexte, saisie) && saisie.points.includes("visuel") && saisie.source === "joint") && (
        <ChoixUsage saisie={saisie} changer={setSaisie} />
      )}
      {geste === "commenter" && !p.attendReponse && (
        <p className="text-xs text-muted-foreground">
          {p.deposee
            ? "Cette publication est déjà enregistrée chez le réseau : elle n'est pas mise en attente. Votre retour nous parvient tout de suite, et nous la corrigeons à la main."
            : "Dès votre envoi, la publication est mise en attente. Elle paraît une fois votre retour traité par notre équipe."}
        </p>
      )}
      {erreur && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {erreur}
        </p>
      )}
      {apercu && (
        <div role="status" className="rounded-[10px] bg-[#e8eeff] px-3 py-2.5 text-sm text-[#2350c9]">
          <p className="font-semibold">Aperçu : rien n&apos;est envoyé. Voici le message que tu recevrais :</p>
          <p className="mt-1.5 break-words whitespace-pre-line text-foreground">{apercu}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending || envoiEnCours(exemples)}
          onClick={() => agir(geste)}
          className="min-h-11 rounded-[10px] bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:opacity-60"
        >
          {pending ? "Envoi…" : readOnly ? "Voir le message (aperçu)" : p.attendReponse ? "Envoyer ma réponse" : geste === "modifier" ? "Envoyer la correction" : "Envoyer le retour"}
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

      {!decisionSeule && <Textes textes={textes} court={mode !== "a-valider"} />}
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
      {mode === "programmee" && p.attendReponse && fait !== "retour" && (
        <p className="rounded-[10px] bg-[#e8eeff] px-3 py-2.5 text-sm font-semibold text-[#2350c9]">
          Il nous manque une précision : répondez à notre message ci-dessus pour que nous terminions la correction.
        </p>
      )}
      {mode === "programmee" && p.retour === "en_cours" && !p.attendReponse && (
        <p className="rounded-[10px] bg-[#fff4dc] px-3 py-2 text-xs font-medium text-[#8a5300]">
          Votre retour est en cours de traitement. La publication est en attente jusque-là.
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
        (ouvert ? (
          formulaire("commenter")
        ) : (
          <>
            {fait === "retour" && (
              <p role="status" className="rounded-[10px] bg-[#e8eeff] px-3 py-2.5 text-sm font-medium text-[#2350c9]">
                {p.deposee ? "Bien reçu, merci. Nous nous en occupons." : "Bien reçu, merci. Nous nous en occupons, et la publication attend notre correction."}
              </p>
            )}
            <button
              type="button"
              onClick={() => setOuvert(true)}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 self-start rounded-[10px] border px-4 text-sm font-semibold",
                p.attendReponse ? "border-foreground bg-foreground text-background" : "border-border hover:bg-muted",
              )}
            >
              <MessageSquarePlus aria-hidden="true" className="size-4" />
              {p.attendReponse ? "Répondre" : p.commentaires.length > 0 ? "Écrire un autre message" : "Faire un retour"}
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
          {ouvert ? (
            formulaire("modifier")
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pending || readOnly}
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
          {erreur && !ouvert && <p className="text-sm text-red-600">{erreur}</p>}
        </>
      )}
    </article>
  );
}
