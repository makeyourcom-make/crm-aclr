"use client";

/**
 * Formulaire « Nouvelle demande » de l'espace client. Le client choisit ce que
 * concerne sa demande et la décrit ; l'équipe la reçoit comme une tâche.
 * Il peut joindre jusqu'à 5 fichiers (photos, logo, PDF, vidéo courte) :
 * envoi direct navigateur -> Vercel Blob via /api/portal/demandes/upload.
 */
import { upload } from "@vercel/blob/client";
import { useRef, useState, useTransition } from "react";

import { creerDemandeAction } from "@/app/(portail)/espace-client/actions";
import { ChoixSociete } from "@/components/portal/choix-societe";

type Piece = { url: string; nom: string; taille: number; type: string };

const PIECES_MAX = 5;
const TAILLE_MAX = 25 * 1024 * 1024;
const ACCEPT =
  "image/*,.heic,.heif,application/pdf,.doc,.docx,.xls,.xlsx,.txt,video/mp4,video/quicktime";

function taille(o: number): string {
  if (o < 1024 * 1024) return `${Math.max(1, Math.round(o / 1024))} Ko`;
  return `${(o / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
}

/** Nom de fichier sûr pour le chemin Blob (accents et espaces retirés). */
function nomSur(nom: string): string {
  const propre = nom
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(-80);
  return propre || "fichier";
}

export function DemandeForm({
  types,
  readOnly,
  dossier,
  entreprises,
}: {
  types: { cle: string; libelle: string }[];
  readOnly: boolean;
  /** Dossier d'envoi des fichiers, celui du compte. */
  dossier: string;
  /** Une seule : la question n'est pas posée. */
  entreprises: { id: string; nom: string }[];
}) {
  const [societe, setSociete] = useState(entreprises.length === 1 ? entreprises[0].id : "");
  const [type, setType] = useState("");
  const [message, setMessage] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoyee, setEnvoyee] = useState(false);
  const [enCours, demarrer] = useTransition();
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [envoiFichiers, setEnvoiFichiers] = useState(0);
  const champFichier = useRef<HTMLInputElement>(null);

  async function ajouterFichiers(liste: FileList | null) {
    if (!liste?.length) return;
    setErreur(null);
    const place = PIECES_MAX - pieces.length;
    const fichiers = Array.from(liste).slice(0, Math.max(0, place));
    if (liste.length > place) {
      setErreur(`${PIECES_MAX} fichiers au maximum par demande.`);
    }
    for (const f of fichiers) {
      if (f.size > TAILLE_MAX) {
        setErreur(`« ${f.name} » dépasse 25 Mo.`);
        continue;
      }
      setEnvoiFichiers((n) => n + 1);
      try {
        const blob = await upload(
          `client-demandes/${dossier}/${nomSur(f.name)}`,
          f,
          {
            access: "public",
            handleUploadUrl: "/api/portal/demandes/upload",
            contentType: f.type || undefined,
          },
        );
        setPieces((p) =>
          p.length >= PIECES_MAX
            ? p
            : [...p, { url: blob.url, nom: f.name, taille: f.size, type: f.type }],
        );
      } catch (e) {
        setErreur(
          e instanceof Error && e.message
            ? `« ${f.name} » : ${e.message}`
            : `« ${f.name} » n'a pas pu être envoyé. Réessayez.`,
        );
      } finally {
        setEnvoiFichiers((n) => n - 1);
      }
    }
    if (champFichier.current) champFichier.current.value = "";
  }

  if (envoyee) {
    return (
      <div className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5">
        <p className="font-semibold">Demande envoyée, merci.</p>
        <p className="text-sm text-muted-foreground">
          Elle est arrivée dans notre planning. Vous suivez son avancement juste
          en dessous.
        </p>
        <button
          type="button"
          onClick={() => {
            setEnvoyee(false);
            setType("");
            setMessage("");
            setPieces([]);
          }}
          className="self-start rounded-[10px] border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
        >
          Faire une autre demande
        </button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        setErreur(null);
        demarrer(async () => {
          const r = await creerDemandeAction(type, message, pieces, societe);
          if (r.error) setErreur(r.error);
          else setEnvoyee(true);
        });
      }}
    >
      <ChoixSociete entreprises={entreprises} valeur={societe} onChange={setSociete} disabled={readOnly || enCours} />

      <fieldset className="flex flex-col gap-2" disabled={readOnly || enCours}>
        <legend className="mb-1 text-sm font-semibold">
          Votre demande concerne
        </legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {types.map((t) => (
            <label
              key={t.cle}
              className={
                type === t.cle
                  ? "flex cursor-pointer items-center gap-2 rounded-[12px] border-2 border-foreground px-3 py-3 text-sm font-medium"
                  : "flex cursor-pointer items-center gap-2 rounded-[12px] border border-border px-3 py-3 text-sm hover:bg-muted"
              }
            >
              <input
                type="radio"
                name="type"
                value={t.cle}
                checked={type === t.cle}
                onChange={() => setType(t.cle)}
                className="size-4"
              />
              {t.libelle}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold">Ce que vous souhaitez</span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={5}
          maxLength={5000}
          disabled={readOnly || enCours}
          placeholder="Exemple : changer nos horaires d'ouverture pour les fêtes, du 24.12 au 2.01."
          className="rounded-[12px] border border-border bg-background px-3 py-2 text-base"
        />
      </label>

      <div className="flex flex-col gap-2 text-sm">
        <span className="font-semibold">
          Fichiers <span className="font-normal text-muted-foreground">(facultatif : photos, logo, PDF...)</span>
        </span>
        {pieces.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {pieces.map((p) => (
              <li
                key={p.url}
                className="flex items-center justify-between gap-2 rounded-[10px] border border-border px-3 py-2"
              >
                <span className="min-w-0 truncate">
                  {p.nom}{" "}
                  <span className="text-xs text-muted-foreground">{taille(p.taille)}</span>
                </span>
                <button
                  type="button"
                  disabled={enCours}
                  onClick={() => setPieces((l) => l.filter((x) => x.url !== p.url))}
                  className="shrink-0 rounded-[8px] px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted"
                >
                  Retirer
                </button>
              </li>
            ))}
          </ul>
        )}
        {pieces.length < PIECES_MAX && (
          <label
            className={
              readOnly || enCours
                ? "flex min-h-11 items-center justify-center rounded-[12px] border border-dashed border-border px-3 py-2 text-muted-foreground opacity-50"
                : "flex min-h-11 cursor-pointer items-center justify-center rounded-[12px] border border-dashed border-border px-3 py-2 font-medium hover:bg-muted"
            }
          >
            <input
              ref={champFichier}
              type="file"
              multiple
              accept={ACCEPT}
              disabled={readOnly || enCours}
              onChange={(e) => void ajouterFichiers(e.target.files)}
              className="sr-only"
            />
            {envoiFichiers > 0 ? "Envoi du fichier..." : "+ Joindre un fichier"}
          </label>
        )}
        <span className="text-xs text-muted-foreground">
          {PIECES_MAX} fichiers au maximum, 25 Mo chacun.
        </span>
      </div>

      {erreur && <p className="text-sm font-medium text-[#c8323a]">{erreur}</p>}

      <button
        type="submit"
        disabled={readOnly || enCours || envoiFichiers > 0}
        className="min-h-11 rounded-[12px] bg-foreground px-4 py-2 text-sm font-semibold text-background disabled:opacity-50"
      >
        {readOnly
          ? "Aperçu admin : envoi désactivé"
          : enCours
            ? "Envoi..."
            : "Envoyer ma demande"}
      </button>
      <p className="text-xs text-muted-foreground">
        Les modifications sont incluses dans votre abonnement.
      </p>
    </form>
  );
}
