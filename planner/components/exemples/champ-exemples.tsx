"use client";

/**
 * « Un exemple ? » sous une demande de modification (contrat, section 80) : un lien, ou une image
 * ou une vidéo jointe. Même bloc pour l'équipe (tutoiement), l'espace client et le lien de
 * validation (`vous`). Il ne garde rien : le formulaire tient la valeur et l'envoie avec le texte.
 */
import { Film, ImageIcon, Loader2, Paperclip, X } from "lucide-react";
import { useId, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { envoyerExemple, type PreparerExemple } from "@planner/components/exemples/envoi";
import { ACCEPTE_EXEMPLES, EXEMPLES_MAX, poidsMaxExemple, typeExemple, type Exemples, type FichierExemple } from "@planner/lib/exemples/regles";

export function ChampExemples({
  valeur,
  changer,
  preparer,
  vous = false,
  disabled = false,
}: {
  valeur: Exemples;
  changer: Dispatch<SetStateAction<Exemples>>;
  preparer: PreparerExemple;
  vous?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const champ = useRef<HTMLInputElement>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const plein = valeur.fichiers.length >= EXEMPLES_MAX;

  const majFichier = (cle: string, maj: Partial<FichierExemple>) =>
    changer((e) => ({ ...e, fichiers: e.fichiers.map((f) => (f.id === cle ? { ...f, ...maj } : f)) }));
  const retirer = (cle: string) => changer((e) => ({ ...e, fichiers: e.fichiers.filter((f) => f.id !== cle) }));

  function ajouter(liste: FileList | null) {
    const choisis = Array.from(liste ?? []);
    if (champ.current) champ.current.value = "";
    if (choisis.length === 0) return;
    const places = EXEMPLES_MAX - valeur.fichiers.length;
    setErreur(choisis.length > places ? `${EXEMPLES_MAX} fichiers au plus.` : null);
    for (const fichier of choisis.slice(0, places)) {
      const type = typeExemple(fichier);
      if (!type) {
        setErreur(`« ${fichier.name} » : une image (JPEG, PNG, WebP, GIF) ou une vidéo (MP4, MOV, WebM), s'il ${vous ? "vous" : "te"} plaît.`);
        continue;
      }
      if (fichier.size > poidsMaxExemple(type)) {
        setErreur(`« ${fichier.name} » est trop lourd : ${poidsMaxExemple(type) / 1024 / 1024} Mo au plus.`);
        continue;
      }
      const cle = `${Date.now()}-${Math.random()}`;
      changer((e) => ({ ...e, fichiers: [...e.fichiers, { id: cle, nom: fichier.name, genre: type.startsWith("video/") ? "video" : "image", part: 0, adresse: null }] }));
      envoyerExemple(fichier, type, preparer, (part) => majFichier(cle, { part })).then(
        (adresse) => majFichier(cle, { adresse, part: 1 }),
        (e: Error) => {
          retirer(cle);
          setErreur(`« ${fichier.name} » : ${/\s/.test(e.message) && !/fetch/i.test(e.message) ? e.message : `l'envoi n'a pas abouti. ${vous ? "Réessayez" : "Réessaie"}.`}`);
        },
      );
    }
  }

  return (
    <div role="group" aria-labelledby={`${id}-titre`} className="flex min-w-0 flex-col gap-2 rounded-[12px] border border-dashed border-border p-3">
      <p id={`${id}-titre`} className="text-[13px] font-bold text-foreground">
        {vous ? "Une photo, une vidéo ou un lien à joindre ?" : "Un exemple à montrer ?"} <span className="font-medium text-muted-foreground">(facultatif)</span>
      </p>
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
        <input
          type="text"
          inputMode="url"
          autoComplete="off"
          aria-label="Lien d'un exemple"
          value={valeur.lien}
          maxLength={1500}
          disabled={disabled}
          onChange={(e) => changer((v) => ({ ...v, lien: e.target.value }))}
          placeholder={vous ? "Collez un lien : https://…" : "Colle un lien : https://…"}
          className="min-h-11 w-full min-w-0 flex-1 rounded-[10px] border border-border bg-background px-3 text-base text-foreground outline-none focus:border-foreground/40 disabled:opacity-60 sm:text-sm"
        />
        <button
          type="button"
          disabled={disabled || plein}
          onClick={() => champ.current?.click()}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[10px] border border-border bg-card px-3.5 text-[13px] font-bold text-foreground hover:bg-muted disabled:opacity-60"
        >
          <Paperclip aria-hidden="true" className="size-4 shrink-0" />
          Joindre une image ou une vidéo
        </button>
        <input ref={champ} type="file" multiple accept={ACCEPTE_EXEMPLES} onChange={(e) => ajouter(e.target.files)} className="hidden" tabIndex={-1} aria-hidden="true" />
      </div>
      {valeur.fichiers.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {valeur.fichiers.map((f) => (
            <li key={f.id} className="flex min-w-0 items-center gap-2 rounded-[10px] bg-muted py-1 pr-1 pl-3 text-[13px] text-foreground">
              {f.adresse === null ? (
                <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin" />
              ) : f.genre === "video" ? (
                <Film aria-hidden="true" className="size-4 shrink-0" />
              ) : (
                <ImageIcon aria-hidden="true" className="size-4 shrink-0" />
              )}
              <span className="min-w-0 flex-1 truncate">{f.nom}</span>
              <span role="status" className="shrink-0 py-2 pr-2 text-xs text-muted-foreground tabular-nums">
                {f.adresse === null ? (f.part > 0 ? `${Math.round(f.part * 100)} %` : "Préparation…") : "Joint"}
              </span>
              {f.adresse !== null && (
                <button type="button" disabled={disabled} onClick={() => retirer(f.id)} aria-label={`Retirer ${f.nom}`} className="flex size-9 shrink-0 items-center justify-center rounded-[8px] hover:bg-card">
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {erreur && (
        <p role="alert" className="text-[13px] font-medium text-red-600">
          {erreur}
        </p>
      )}
    </div>
  );
}
