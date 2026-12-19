"use client";

/**
 * Fiche d'un média : aperçu (image, lecteur vidéo, lien vers le PDF), nom à
 * modifier, publications qui l'utilisent, suppression avec confirmation.
 *
 * À monter avec `key={media.id}` : la fiche garde son propre état.
 */
import { ExternalLink, FileText, Trash2, TriangleAlert } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  renommerMediaAction,
  supprimerMediaAction,
  utilisationsMediaAction,
} from "@/app/(app)/planner/medias/actions";
import { BadgeStatut } from "@planner/components/commun/badge-statut";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_CHAMP, CLASSE_ERREUR_CHAMP, CLASSE_LIBELLE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { Skeleton } from "@planner/components/ui/skeleton";
import { formatDate, formatDateHeure, pluriel } from "@planner/lib/format";
import { sansOptimisation } from "@planner/lib/images";
import { NOM_MAX } from "@planner/lib/medias/regles";
import type { MediaBibliotheque, UtilisationMedia } from "@planner/lib/medias/vues";

import { natureMedia, resumeMedia } from "./details";

function Apercu({ media }: { media: MediaBibliotheque }) {
  if (media.type === "IMAGE") {
    // Le cadre prend les proportions de l'image quand elles sont connues : pas de bandes vides inutiles.
    const proportions = media.largeur && media.hauteur ? `${media.largeur} / ${media.hauteur}` : "4 / 3";
    return (
      // Enveloppe simple : un bloc à proportions fixes posé directement dans la grille de la fenêtre s'y écrase.
      <div>
        <div
          style={{ aspectRatio: proportions }}
          className="relative max-h-[min(46dvh,420px)] w-full overflow-hidden rounded-[14px] bg-navy-50"
        >
          <Image
            src={media.url}
            alt={media.nom}
            fill
            sizes="(min-width: 672px) 640px, 100vw"
            unoptimized={sansOptimisation(media.url)}
            className="object-contain"
          />
        </div>
      </div>
    );
  }
  if (media.type === "VIDEO") {
    return (
      <div>
        <video
          controls
          preload="metadata"
          playsInline
          poster={media.vignetteUrl ?? undefined}
          aria-label={`Lecture de ${media.nom}`}
          className="max-h-[min(46dvh,420px)] w-full rounded-[14px] bg-navy-700"
        >
          <source src={media.url} type={media.mime} />
        </video>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 rounded-[14px] bg-navy-50 px-4 py-5">
      <span
        aria-hidden="true"
        className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-card text-navy-500 shadow-arena"
      >
        <FileText className="size-6" strokeWidth={1.75} />
      </span>
      <p className="min-w-0 text-sm font-medium text-muted-foreground">
        Un document PDF ne s&apos;affiche pas ici : ouvre-le dans un nouvel onglet pour le lire.
      </p>
    </div>
  );
}

function Utilisations({ mediaId }: { mediaId: string }) {
  const [utilisations, setUtilisations] = useState<UtilisationMedia[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let actif = true;
    void utilisationsMediaAction({ id: mediaId }).then((reponse) => {
      if (!actif) return;
      if (reponse.ok) setUtilisations(reponse.utilisations);
      else setErreur(reponse.erreur);
    });
    return () => {
      actif = false;
    };
  }, [mediaId]);

  if (erreur) {
    return (
      <Encart teinte="rouge" alerte>
        {erreur}
      </Encart>
    );
  }
  if (!utilisations) {
    return (
      <div role="status" aria-label="Recherche des publications qui utilisent ce fichier" className="space-y-2">
        <Skeleton className="h-10 w-full rounded-[12px]" />
      </div>
    );
  }
  if (utilisations.length === 0) {
    return (
      <p className="text-[13px] text-muted-foreground">
        Ce fichier n&apos;est utilisé dans aucune publication pour le moment.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-border rounded-[14px] border border-border">
      {utilisations.map((u) => (
        <li key={u.id}>
          <Link
            href={`/planner/publications/${u.id}`}
            className="flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px] outline-none hover:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100 focus-visible:ring-inset"
          >
            <span className="min-w-0 flex-1 basis-40 truncate font-bold text-foreground">{u.nom}</span>
            <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
              {u.dateProgrammee ? formatDateHeure(u.dateProgrammee, u.fuseau) : "Sans date"}
            </span>
            <BadgeStatut etat={u.etat} taille="sm" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function FicheMedia({
  media,
  avecClient,
  surFermeture,
  surRenomme,
  surSupprime,
}: {
  media: MediaBibliotheque;
  /** Affiche le nom du client (vue « tous les clients »). */
  avecClient: boolean;
  surFermeture(): void;
  surRenomme(media: MediaBibliotheque): void;
  surSupprime(id: string): void;
}) {
  const idNom = useId();
  const [nom, setNom] = useState(media.nom);
  const [erreurNom, setErreurNom] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);
  const [erreurSuppression, setErreurSuppression] = useState<string | null>(null);
  const [renommage, demarrerRenommage] = useTransition();
  const [suppression, demarrerSuppression] = useTransition();

  const nomChange = nom.trim() !== media.nom;
  const utilise = media.nbPublications > 0;

  function renommer() {
    if (!nom.trim()) {
      setErreurNom("Donne un nom à ce fichier.");
      return;
    }
    setErreurNom(null);
    demarrerRenommage(async () => {
      const reponse = await renommerMediaAction({ id: media.id, nom });
      if (reponse.ok) {
        setNom(reponse.media.nom);
        surRenomme(reponse.media);
        toast.success("Fichier renommé.");
      } else {
        setErreurNom(reponse.erreur);
      }
    });
  }

  function supprimer() {
    setErreurSuppression(null);
    demarrerSuppression(async () => {
      const reponse = await supprimerMediaAction({ id: media.id });
      if (reponse.ok) {
        toast.success("Fichier supprimé.");
        surSupprime(media.id);
      } else {
        setErreurSuppression(reponse.erreur);
      }
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(ouvert) => {
        if (!ouvert && !suppression) surFermeture();
      }}
    >
      <DialogContent className="gap-5 rounded-[20px] p-5 sm:max-w-2xl sm:p-6">
        <DialogHeader className="pr-8">
          <DialogTitle className="font-display text-lg leading-snug font-extrabold tracking-[-0.01em] break-words">
            {media.nom}
          </DialogTitle>
          <DialogDescription>
            {natureMedia(media)} · {resumeMedia(media)} · ajouté le{" "}
            {formatDate(media.creeLe, media.marque.fuseau)}
            {avecClient ? ` · ${media.marque.nom}` : ""}
          </DialogDescription>
        </DialogHeader>

        <Apercu media={media} />

        <div>
          <a
            href={media.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] text-[13px] font-bold text-info-700 underline-offset-4 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
          >
            <ExternalLink aria-hidden="true" className="size-4" />
            {media.type === "DOCUMENT" ? "Ouvrir le PDF dans un nouvel onglet" : "Ouvrir le fichier dans un nouvel onglet"}
          </a>
        </div>

        <form
          onSubmit={(evenement) => {
            evenement.preventDefault();
            if (nomChange) renommer();
          }}
          noValidate
        >
          <label htmlFor={idNom} className={CLASSE_LIBELLE}>
            Nom du fichier
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id={idNom}
              value={nom}
              maxLength={NOM_MAX}
              onChange={(evenement) => setNom(evenement.target.value)}
              aria-invalid={erreurNom ? true : undefined}
              aria-describedby={erreurNom ? `${idNom}-erreur` : undefined}
              disabled={renommage}
              className={CLASSE_CHAMP}
            />
            <Button type="submit" size="lg" variant="outline" disabled={!nomChange || renommage} className="shrink-0">
              {renommage ? "Enregistrement…" : "Renommer"}
            </Button>
          </div>
          {erreurNom && (
            <p id={`${idNom}-erreur`} role="alert" className={CLASSE_ERREUR_CHAMP}>
              {erreurNom}
            </p>
          )}
        </form>

        <section aria-labelledby={`${idNom}-usages`}>
          <h3 id={`${idNom}-usages`} className={CLASSE_LIBELLE}>
            Où il est utilisé
          </h3>
          <Utilisations mediaId={media.id} />
        </section>

        <div className="border-t border-border pt-4">
          {utilise ? (
            <Encart teinte="or" icone={TriangleAlert}>
              Ce fichier est utilisé dans {pluriel(media.nbPublications, "publication")} : retire-le de{" "}
              {media.nbPublications > 1 ? "ces publications" : "cette publication"} avant de le supprimer.
            </Encart>
          ) : confirmation ? (
            <div className="space-y-3">
              <Encart teinte="rouge" icone={TriangleAlert} titre={`Supprimer « ${media.nom} » ?`}>
                Le fichier sera effacé de la médiathèque pour de bon. Il ne pourra pas être récupéré.
              </Encart>
              {erreurSuppression && (
                <Encart teinte="rouge" alerte>
                  {erreurSuppression}
                </Encart>
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  disabled={suppression}
                  onClick={() => {
                    setConfirmation(false);
                    setErreurSuppression(null);
                  }}
                >
                  Garder le fichier
                </Button>
                <Button type="button" size="lg" variant="destructive" disabled={suppression} onClick={supprimer}>
                  <Trash2 aria-hidden="true" />
                  {suppression ? "Suppression…" : "Supprimer définitivement"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <Button type="button" size="lg" variant="destructive" onClick={() => setConfirmation(true)}>
                <Trash2 aria-hidden="true" />
                Supprimer
              </Button>
              <Button type="button" size="lg" variant="outline" onClick={surFermeture}>
                Fermer
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
