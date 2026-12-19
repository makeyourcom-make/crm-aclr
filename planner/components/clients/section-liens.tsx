"use client";

/**
 * Onglet « Lien de validation sans compte » : créer un lien (nom, droit,
 * durée), le recopier, le révoquer, voir sa dernière ouverture.
 */
import type { DroitClient } from "@myc/planner-prisma";
import { Ban, Check, Copy, Link2, Loader2, Plus } from "lucide-react";
import { useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { creerLien, revoquerLien } from "@/app/(app)/planner/clients/actions";
import { ChoixExplique } from "@planner/components/clients/champs";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE,
} from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { formatDate, formatDateHeure } from "@planner/lib/format";
import { DESCRIPTIONS_DROIT } from "@planner/lib/labels";
import { DUREES_LIEN, LIBELLES_DROIT_COURT, LIBELLES_ETAT_LIEN } from "@planner/lib/marques/regles";
import { LIBELLE_LIEN_MAX } from "@planner/lib/marques/schemas";
import type { LienPartageVue } from "@planner/lib/marques/vues";
import { cn } from "@planner/lib/utils";

const DROITS: readonly DroitClient[] = ["VALIDATION", "LECTURE"];

/** Copie un texte ; faux si le navigateur le refuse. */
async function copier(texte: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texte);
    return true;
  } catch {
    return false;
  }
}

interface SectionLiensProps {
  marqueId: string;
  nomClient: string;
  archive: boolean;
  liens: LienPartageVue[];
  /** Message à afficher si la liste n'a pas pu être lue. */
  erreurLecture: string | null;
}

export function SectionLiens({ marqueId, nomClient, archive, liens, erreurLecture }: SectionLiensProps) {
  const [creationOuverte, setCreationOuverte] = useState(false);
  const [aRevoquer, setARevoquer] = useState<LienPartageVue | null>(null);

  const actifs = liens.filter((l) => l.etat === "actif");
  const anciens = liens.filter((l) => l.etat !== "actif");

  const boutonCreer = (
    <Button type="button" size="lg" disabled={archive} onClick={() => setCreationOuverte(true)}>
      <Plus aria-hidden="true" />
      Créer un lien
    </Button>
  );

  return (
    <div className="space-y-5">
      <CarteSection
        titre="Lien de validation sans compte"
        icone={Link2}
        teinte="turquoise"
        description="Pour quelqu'un qui doit relire ou valider sans créer de compte."
        action={actifs.length > 0 && !archive && !erreurLecture ? boutonCreer : undefined}
      >
        {erreurLecture ? (
          <Encart teinte="or" alerte titre="Les liens ne peuvent pas être affichés pour l'instant">
            {erreurLecture}
          </Encart>
        ) : (
          <div className="space-y-4">
            {archive && (
              <Encart teinte="or">
                Ce client est archivé : ses liens ne fonctionnent pas. Restaure-le dans ses réglages
                pour les rétablir ou en créer un.
              </Encart>
            )}

            {actifs.length === 0 ? (
              !archive && (
                <EtatVide
                  icone={Link2}
                  teinte="turquoise"
                  titre="Aucun lien actif"
                  description="Crée un lien et envoie-le à la personne qui doit relire : elle ouvre les publications à valider d'un clic, sans compte ni mot de passe."
                  action={boutonCreer}
                />
              )
            ) : (
              <>
                <ul className="space-y-3">
                  {actifs.map((lien) => (
                    <LienActif key={lien.id} lien={lien} onRevoquer={() => setARevoquer(lien)} />
                  ))}
                </ul>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Toute personne qui a un lien peut l&apos;utiliser : envoie-le seulement à qui doit
                  relire, et révoque-le dès qu&apos;il ne sert plus.
                </p>
              </>
            )}

            {anciens.length > 0 && (
              <details className="rounded-[14px] border border-border px-3.5 py-1">
                <summary className="flex min-h-10 cursor-pointer items-center text-sm font-bold text-foreground">
                  Anciens liens ({anciens.length})
                </summary>
                <ul className="divide-y divide-border pb-1">
                  {anciens.map((lien) => (
                    <li key={lien.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-2.5 text-[13px]">
                      <span className="font-bold text-foreground">{lien.libelle}</span>
                      <span className="text-muted-foreground">
                        {LIBELLES_ETAT_LIEN[lien.etat]}
                        {lien.etat === "revoque" && lien.revoqueLe
                          ? ` le ${formatDate(lien.revoqueLe)}`
                          : lien.expireLe
                            ? ` le ${formatDate(lien.expireLe)}`
                            : ""}
                        {" · "}
                        {lien.dernierAccesLe
                          ? `ouvert pour la dernière fois le ${formatDate(lien.dernierAccesLe)}`
                          : "jamais ouvert"}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </CarteSection>

      {creationOuverte && (
        <DialogueCreationLien
          marqueId={marqueId}
          nomClient={nomClient}
          onFermer={() => setCreationOuverte(false)}
        />
      )}

      <DialogueConfirmation
        ouvert={aRevoquer !== null}
        onOuvertChange={(ouvert) => {
          if (!ouvert) setARevoquer(null);
        }}
        titre={aRevoquer ? `Révoquer le lien « ${aRevoquer.libelle} » ?` : "Révoquer ce lien ?"}
        libelleConfirmer="Révoquer le lien"
        libelleEnCours="Révocation…"
        destructif
        onConfirmer={async () => {
          if (!aRevoquer) return null;
          const resultat = await revoquerLien({ marqueId, lienId: aRevoquer.id });
          if (!resultat.ok) return resultat.erreur;
          toast.success("Lien révoqué : il ne fonctionne plus.");
          return null;
        }}
      >
        <p>
          Le lien cessera de fonctionner tout de suite : la personne qui l&apos;a reçu ne pourra
          plus rien ouvrir. C&apos;est définitif, mais tu peux créer un nouveau lien à tout moment.
        </p>
      </DialogueConfirmation>
    </div>
  );
}

function LienActif({ lien, onRevoquer }: { lien: LienPartageVue; onRevoquer(): void }) {
  const id = useId();
  const [copie, setCopie] = useState(false);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function copierAdresse() {
    if (!lien.adresse) return;
    if (await copier(lien.adresse)) {
      setCopie(true);
      if (minuterie.current) clearTimeout(minuterie.current);
      minuterie.current = setTimeout(() => setCopie(false), 2500);
      toast.success("Lien copié.");
    } else {
      toast.error("Le lien n'a pas pu être copié. Sélectionne-le dans le champ et copie-le à la main.");
    }
  }

  return (
    <li className="rounded-[14px] border border-border p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="min-w-0 text-[15px] leading-snug font-extrabold break-words text-foreground">
          {lien.libelle}
        </p>
        <span
          className={cn(
            "inline-flex h-5 items-center rounded-full px-2 text-[11px] font-bold",
            lien.droit === "VALIDATION" ? "bg-win-50 text-win-700" : "bg-navy-100 text-navy-700",
          )}
        >
          {LIBELLES_DROIT_COURT[lien.droit]}
        </span>
      </div>
      <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
        {lien.expireLe ? `Valable jusqu'au ${formatDate(lien.expireLe)}` : "Sans date de fin"}
        {" · "}
        {lien.dernierAccesLe
          ? `Dernière ouverture le ${formatDateHeure(lien.dernierAccesLe)}`
          : "Pas encore ouvert"}
        {" · "}
        Créé le {formatDate(lien.creeLe)}
        {lien.creeParNom ? ` par ${lien.creeParNom}` : ""}
      </p>

      {lien.adresse ? (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label htmlFor={`${id}-adresse`} className="sr-only">
            Adresse du lien « {lien.libelle} »
          </label>
          <input
            id={`${id}-adresse`}
            type="text"
            readOnly
            value={lien.adresse}
            onFocus={(e) => e.currentTarget.select()}
            className={cn(CLASSE_CHAMP, "min-w-0 flex-1 font-mono text-[13px] md:text-[13px]")}
          />
          <div className="flex gap-2">
            <Button type="button" size="lg" className="flex-1 sm:flex-none" onClick={copierAdresse}>
              {copie ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copie ? "Copié" : "Copier le lien"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="flex-1 sm:flex-none"
              onClick={onRevoquer}
            >
              <Ban aria-hidden="true" />
              Révoquer
              <span className="sr-only"> le lien « {lien.libelle} »</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] leading-relaxed text-foreground">
            Ce lien fonctionne encore, mais son adresse ne peut plus être affichée. Révoque-le et
            crée-en un nouveau pour le transmettre.
          </p>
          <Button type="button" variant="outline" size="lg" onClick={onRevoquer}>
            <Ban aria-hidden="true" />
            Révoquer
            <span className="sr-only"> le lien « {lien.libelle} »</span>
          </Button>
        </div>
      )}
    </li>
  );
}

function DialogueCreationLien({
  marqueId,
  nomClient,
  onFermer,
}: {
  marqueId: string;
  nomClient: string;
  onFermer(): void;
}) {
  const id = useId();
  const [libelle, setLibelle] = useState("");
  const [droit, setDroit] = useState<DroitClient>("VALIDATION");
  const [duree, setDuree] = useState<string>(String(DUREES_LIEN[0].jours ?? ""));
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function envoyer(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (libelle.trim() === "") {
      setErreur("Donne un nom à ce lien, par exemple le nom de la personne qui le recevra.");
      return;
    }
    setErreur(null);
    demarrer(async () => {
      const resultat = await creerLien({
        marqueId,
        donnees: { libelle, droit, expireDansJours: duree === "" ? null : Number(duree) },
      });
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        return;
      }
      const copie = resultat.adresse ? await copier(resultat.adresse) : false;
      toast.success(
        copie
          ? "Lien créé et copié : il ne reste qu'à le coller dans ton message."
          : "Lien créé. Copie-le pour le transmettre.",
      );
      onFermer();
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(ouvrir) => {
        if (!ouvrir && !enCours) onFermer();
      }}
    >
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <form className="grid gap-4" onSubmit={envoyer} noValidate>
          <DialogHeader>
            <DialogTitle className="font-display text-lg leading-tight font-extrabold">
              Créer un lien de validation
            </DialogTitle>
            <DialogDescription>
              Le lien ouvre uniquement les publications de {nomClient} envoyées en validation.
            </DialogDescription>
          </DialogHeader>

          <div>
            <label htmlFor={`${id}-libelle`} className={CLASSE_LIBELLE}>
              Pour qui est ce lien ?
            </label>
            <input
              id={`${id}-libelle`}
              type="text"
              value={libelle}
              onChange={(e) => setLibelle(e.target.value)}
              maxLength={LIBELLE_LIEN_MAX}
              autoComplete="off"
              autoFocus
              required
              disabled={enCours}
              aria-describedby={`${id}-libelle-aide`}
              className={CLASSE_CHAMP}
              placeholder="Camille Dupont"
            />
            <p id={`${id}-libelle-aide`} className={CLASSE_AIDE}>
              Ce nom t&apos;aide à retrouver le lien ; il signe aussi les validations faites avec.
            </p>
          </div>

          <ChoixExplique<DroitClient>
            nom={`${id}-droit`}
            legende="Ce que le lien permet"
            valeur={droit}
            onChange={setDroit}
            disabled={enCours}
            options={DROITS.map((valeur) => ({
              valeur,
              titre: LIBELLES_DROIT_COURT[valeur],
              detail: DESCRIPTIONS_DROIT[valeur],
            }))}
          />

          <div>
            <label htmlFor={`${id}-duree`} className={CLASSE_LIBELLE}>
              Durée de validité
            </label>
            <select
              id={`${id}-duree`}
              value={duree}
              disabled={enCours}
              onChange={(e) => setDuree(e.target.value)}
              className={CLASSE_LISTE}
            >
              {DUREES_LIEN.map((option) => (
                <option key={option.libelle} value={option.jours ?? ""}>
                  {option.libelle}
                </option>
              ))}
            </select>
          </div>

          {erreur && (
            <Encart teinte="rouge" alerte>
              {erreur}
            </Encart>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={onFermer}>
              Annuler
            </Button>
            <Button type="submit" size="lg" disabled={enCours}>
              {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
              {enCours ? "Création…" : "Créer le lien"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
