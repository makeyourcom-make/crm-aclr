"use client";

/**
 * Fiche d'un client, onglet « Marque », sous la fiche : ses comptes d'inspiration (contrat,
 * section 36), jusqu'à quinze. Le réseau est reconnu d'après le lien. Les
 * robots lisent cette liste ; un compte en pause ne leur est plus donné.
 */
import { ExternalLink, Lightbulb, Loader2, MoreHorizontal, Pause, Pencil, Play, Plus, Star, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  activerCompteInspiration,
  ajouterComptesInspiration,
  modifierCompteInspiration,
  supprimerCompteInspiration,
} from "@/app/(app)/planner/clients/actions-inspiration";
import { InterrupteurExplique } from "@planner/components/clients/champs";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@planner/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@planner/components/ui/dropdown-menu";
import { pluriel } from "@planner/lib/format";
import { CE_QUI_PLAIT_MAX, INSPIRATION_MAX, NOTE_MAX, VIDEOS_MAX, type CompteInspiration, type VideoAimee } from "@planner/lib/inspiration/regles";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import { cn } from "@planner/lib/utils";

const CLASSE_ENTREE = "min-h-10 gap-2 px-2.5 font-semibold";

interface SectionInspirationProps {
  marqueId: string;
  comptes: CompteInspiration[];
  erreurLecture: string | null;
}

export function SectionInspiration({ marqueId, comptes, erreurLecture }: SectionInspirationProps) {
  const router = useRouter();
  const [ajout, setAjout] = useState(false);
  const [aModifier, setAModifier] = useState<CompteInspiration | null>(null);
  const [aSupprimer, setASupprimer] = useState<CompteInspiration | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [, demarrer] = useTransition();
  const reste = INSPIRATION_MAX - comptes.length;
  const enPause = comptes.filter((c) => !c.actif).length;

  function basculer(compte: CompteInspiration) {
    setOccupe(compte.id);
    demarrer(async () => {
      const resultat = await activerCompteInspiration({ marqueId, id: compte.id, actif: !compte.actif });
      setOccupe(null);
      if (!resultat.ok) {
        toast.error(resultat.erreur);
        return;
      }
      toast.success(compte.actif ? `${compte.identifiant} est en pause.` : `${compte.identifiant} est de nouveau suivi.`);
      router.refresh();
    });
  }

  const boutonAjouter = (
    <Button type="button" size="lg" disabled={reste <= 0} onClick={() => setAjout(true)}>
      <Plus aria-hidden="true" />
      Ajouter des comptes
    </Button>
  );

  return (
    <CarteSection
      id="inspiration"
      titre="Comptes d'inspiration"
      icone={Lightbulb}
      teinte="or"
      description={
        <>
          On s&apos;inspire du style, on ne republie jamais leurs vidéos.
          {comptes.length > 0 && (
            <span className="block">
              {`${pluriel(comptes.length, "compte")} sur ${INSPIRATION_MAX}${enPause > 0 ? ` · ${enPause} en pause` : ""}${reste <= 0 ? " · liste pleine" : ""}`}
            </span>
          )}
        </>
      }
      action={comptes.length > 0 ? boutonAjouter : undefined}
    >
      {erreurLecture ? (
        <Encart teinte="rouge" alerte>
          {erreurLecture}
        </Encart>
      ) : comptes.length === 0 ? (
        <EtatVide
          icone={Lightbulb}
          teinte="or"
          titre="Aucun compte d'inspiration"
          description={`Colle les liens des comptes Instagram, TikTok ou YouTube que tu aimes, jusqu'à ${INSPIRATION_MAX}.`}
          action={boutonAjouter}
        />
      ) : (
        <ul className="divide-y divide-border">
          {comptes.map((compte) => (
            <li key={compte.id} className="flex items-start gap-3 py-3.5 first:pt-0 last:pb-0">
              <PastilleReseau reseau={compte.reseau} taille="lg" className={cn("mt-0.5", !compte.actif && "opacity-40")} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <a
                    href={compte.lien}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      "inline-flex min-w-0 items-center gap-1 text-[15px] leading-snug font-extrabold underline-offset-4 hover:underline",
                      compte.actif ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    <span className="min-w-0 break-all">{compte.identifiant}</span>
                    <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                    <span className="sr-only">(nouvel onglet)</span>
                  </a>
                  {compte.priorite === "HAUTE" && (
                    <span className="inline-flex h-5 items-center gap-1 rounded-full bg-gold-50 px-2 text-[11px] font-bold text-gold-700">
                      <Star aria-hidden="true" className="size-3" />
                      Prioritaire
                    </span>
                  )}
                  {!compte.actif && (
                    <span className="inline-flex h-5 items-center rounded-full bg-navy-100 px-2 text-[11px] font-bold text-navy-700">En pause</span>
                  )}
                </div>
                <p className="mt-0.5 text-[13px] font-medium text-muted-foreground">{LIBELLES_RESEAU[compte.reseau]}</p>
                {compte.ceQuiPlait ? (
                  <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-line text-foreground">{compte.ceQuiPlait}</p>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAModifier(compte)}
                    className="mt-1 text-[13px] font-bold text-info-700 underline-offset-4 hover:underline"
                  >
                    Dire ce qui te plaît
                  </button>
                )}
                {compte.videosAimees.length > 0 && (
                  <ul className="mt-1.5 space-y-1">
                    {compte.videosAimees.map((video, rang) => (
                      <li key={`${rang}-${video.lien}`} className="text-[13px] leading-relaxed text-muted-foreground">
                        <a
                          href={video.lien}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-bold text-info-700 underline-offset-4 hover:underline"
                        >
                          {`Vidéo ${rang + 1}`}
                          <span className="sr-only"> (nouvel onglet)</span>
                        </a>
                        {video.note && <span className="break-words">{` · ${video.note}`}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-lg"
                      disabled={occupe === compte.id}
                      aria-label={`Actions pour ${compte.identifiant}`}
                    />
                  }
                >
                  {occupe === compte.id ? <Loader2 aria-hidden="true" className="animate-spin" /> : <MoreHorizontal aria-hidden="true" />}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem className={CLASSE_ENTREE} onClick={() => setAModifier(compte)}>
                    <Pencil aria-hidden="true" />
                    Modifier
                  </DropdownMenuItem>
                  <DropdownMenuItem className={CLASSE_ENTREE} onClick={() => basculer(compte)}>
                    {compte.actif ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                    {compte.actif ? "Mettre en pause" : "Reprendre"}
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" className={CLASSE_ENTREE} onClick={() => setASupprimer(compte)}>
                    <Trash2 aria-hidden="true" />
                    Supprimer
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}

      {ajout && <DialogueCompte marqueId={marqueId} reste={reste} onFermer={() => setAjout(false)} />}
      {aModifier && (
        <DialogueCompte key={aModifier.id} marqueId={marqueId} reste={reste} compte={aModifier} onFermer={() => setAModifier(null)} />
      )}

      <DialogueConfirmation
        ouvert={aSupprimer !== null}
        onOuvertChange={(ouvert) => {
          if (!ouvert) setASupprimer(null);
        }}
        titre={`Supprimer ${aSupprimer?.identifiant ?? "ce compte"} ?`}
        libelleConfirmer="Supprimer"
        destructif
        onConfirmer={async () => {
          if (!aSupprimer) return null;
          const resultat = await supprimerCompteInspiration({ marqueId, id: aSupprimer.id });
          if (!resultat.ok) return resultat.erreur;
          toast.success("Compte retiré de la liste.");
          router.refresh();
          return null;
        }}
      >
        <p>Le compte, ce qui te plaît et les vidéos notées sont effacés. Pour l&apos;écarter un moment, mets-le plutôt en pause.</p>
      </DialogueConfirmation>
    </CarteSection>
  );
}

/** Ajout (un ou plusieurs liens) ou modification d'un compte. */
function DialogueCompte({
  marqueId,
  reste,
  compte,
  onFermer,
}: {
  marqueId: string;
  reste: number;
  compte?: CompteInspiration;
  onFermer(): void;
}) {
  const id = useId();
  const router = useRouter();
  const [liens, setLiens] = useState(compte?.lien ?? "");
  const [plait, setPlait] = useState(compte?.ceQuiPlait ?? "");
  const [haute, setHaute] = useState(compte?.priorite === "HAUTE");
  const [videos, setVideos] = useState<VideoAimee[]>(compte?.videosAimees ?? []);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  const changerVideo = (rang: number, champ: Partial<VideoAimee>) =>
    setVideos((liste) => liste.map((v, i) => (i === rang ? { ...v, ...champ } : v)));

  function enregistrer(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    setErreur(null);
    const communs = { ceQuiPlait: plait, priorite: haute ? "HAUTE" : "NORMALE" };
    demarrer(async () => {
      if (compte) {
        const resultat = await modifierCompteInspiration({ marqueId, id: compte.id, donnees: { ...communs, lien: liens, videosAimees: videos } });
        if (!resultat.ok) return setErreur(resultat.erreur);
        toast.success("Compte mis à jour.");
      } else {
        const resultat = await ajouterComptesInspiration({ marqueId, donnees: { ...communs, liens } });
        if (!resultat.ok) return setErreur(resultat.erreur);
        toast.success(resultat.nombre > 1 ? `${resultat.nombre} comptes ajoutés.` : "Compte ajouté.");
      }
      router.refresh();
      onFermer();
    });
  }

  return (
    <Dialog open onOpenChange={(ouvert) => !ouvert && !enCours && onFermer()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={enregistrer} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="font-display text-lg leading-snug font-extrabold">
              {compte ? `Modifier ${compte.identifiant}` : "Ajouter des comptes d'inspiration"}
            </DialogTitle>
            <DialogDescription>
              {compte ? "Le réseau est reconnu d'après le lien." : `Instagram, TikTok ou YouTube. ${reste > 1 ? `Il reste ${reste} places.` : "Il reste une place."}`}
            </DialogDescription>
          </DialogHeader>

          <div>
            <label htmlFor={`${id}-liens`} className={CLASSE_LIBELLE}>
              {compte ? "Lien du compte" : "Liens des comptes, un par ligne"}
            </label>
            {compte ? (
              <input
                id={`${id}-liens`}
                type="text"
                inputMode="url"
                required
                value={liens}
                onChange={(e) => setLiens(e.target.value)}
                autoComplete="off"
                className={CLASSE_CHAMP}
              />
            ) : (
              <textarea
                id={`${id}-liens`}
                required
                rows={4}
                value={liens}
                onChange={(e) => setLiens(e.target.value)}
                placeholder={"https://www.tiktok.com/@compte\nhttps://www.instagram.com/compte"}
                autoCapitalize="none"
                spellCheck={false}
                className={CLASSE_ZONE_TEXTE}
              />
            )}
          </div>

          <div>
            <label htmlFor={`${id}-plait`} className={CLASSE_LIBELLE}>
              Ce qui te plaît
            </label>
            <textarea
              id={`${id}-plait`}
              rows={3}
              maxLength={CE_QUI_PLAIT_MAX}
              value={plait}
              onChange={(e) => setPlait(e.target.value)}
              placeholder="Le son moteur brut, les accroches, le rythme du montage…"
              aria-describedby={`${id}-plait-aide`}
              className={CLASSE_ZONE_TEXTE}
            />
            <p id={`${id}-plait-aide`} className={CLASSE_AIDE}>
              {compte ? "Dis-le avec tes mots : ce texte guide les robots." : "Avec plusieurs liens, ce texte est mis sur chacun. Tu peux ensuite les modifier un par un."}
            </p>
          </div>

          <InterrupteurExplique
            id={`${id}-priorite`}
            libelle="Prioritaire"
            explication="Les robots regardent ces comptes en premier."
            actif={haute}
            onChange={setHaute}
            disabled={enCours}
          />

          {compte && (
            <fieldset className="min-w-0">
              <legend className={CLASSE_LIBELLE}>Vidéos que tu as aimées (facultatif)</legend>
              <div className="space-y-3">
                {videos.map((video, rang) => (
                  <div key={rang} className="flex items-start gap-2">
                    <div className="min-w-0 flex-1 space-y-2">
                      <input
                        type="text"
                        inputMode="url"
                        value={video.lien}
                        onChange={(e) => changerVideo(rang, { lien: e.target.value })}
                        placeholder="Lien de la vidéo"
                        aria-label={`Lien de la vidéo ${rang + 1}`}
                        autoComplete="off"
                        className={CLASSE_CHAMP}
                      />
                      <input
                        type="text"
                        value={video.note}
                        maxLength={NOTE_MAX}
                        onChange={(e) => changerVideo(rang, { note: e.target.value })}
                        placeholder="Petite note"
                        aria-label={`Note de la vidéo ${rang + 1}`}
                        className={CLASSE_CHAMP}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-lg"
                      aria-label={`Retirer la vidéo ${rang + 1}`}
                      onClick={() => setVideos((liste) => liste.filter((_, i) => i !== rang))}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                ))}
                {videos.length < VIDEOS_MAX && (
                  <Button type="button" variant="outline" onClick={() => setVideos((liste) => [...liste, { lien: "", note: "" }])}>
                    <Plus aria-hidden="true" />
                    Ajouter une vidéo
                  </Button>
                )}
              </div>
            </fieldset>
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
            <Button type="submit" size="lg" disabled={enCours || !liens.trim()}>
              {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
              {enCours ? "Un instant…" : compte ? "Enregistrer" : "Ajouter"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
