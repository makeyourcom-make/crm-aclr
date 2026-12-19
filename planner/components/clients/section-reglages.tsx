"use client";

/**
 * Onglet « Réglages » de la fiche d'un client : nom, groupe, fuseau, couleur,
 * site, validation par le client, notes ; puis archiver ou restaurer, et
 * supprimer quand c'est permis.
 */
import { Archive, ArchiveRestore, Check, Loader2, Settings2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  archiverClient,
  enregistrerClient,
  restaurerClient,
  supprimerClient,
} from "@/app/(app)/planner/clients/actions";
import { InterrupteurExplique, ListeFuseaux } from "@planner/components/clients/champs";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE,
  CLASSE_ZONE_TEXTE,
} from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { couleurSure, texteLisibleSur } from "@planner/lib/couleurs";
import { pluriel } from "@planner/lib/format";
import { nomCouleur, PALETTE_MARQUES } from "@planner/lib/marques/regles";
import { ADRESSE_MAX, GROUPE_MAX, NOM_CLIENT_MAX, NOTES_MAX } from "@planner/lib/marques/schemas";
import type { MarqueVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

interface SectionReglagesProps {
  marque: MarqueVue;
  groupes: readonly string[];
  nbCanaux: number;
  nbContacts: number;
  nbProgrammees: number;
  /** Vrai si le client n'a ni publication ni média. */
  supprimable: boolean;
}

export function SectionReglages({
  marque,
  groupes,
  nbCanaux,
  nbContacts,
  nbProgrammees,
  supprimable,
}: SectionReglagesProps) {
  const id = useId();
  const router = useRouter();
  const couleurActuelle = couleurSure(marque.couleur);

  const [nom, setNom] = useState(marque.nom);
  const [groupe, setGroupe] = useState(marque.groupe ?? "");
  const [fuseau, setFuseau] = useState(marque.fuseau);
  const [couleur, setCouleur] = useState(couleurActuelle);
  const [siteWeb, setSiteWeb] = useState(marque.siteWeb ?? "");
  const [validationRequise, setValidationRequise] = useState(marque.validationRequise);
  const [validationTacite, setValidationTacite] = useState<string>(
    marque.validationTaciteHeures === null ? "" : String(marque.validationTaciteHeures),
  );
  const [notes, setNotes] = useState(marque.notes ?? "");
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [enCours, demarrer] = useTransition();

  const [confirmation, setConfirmation] = useState<"archiver" | "supprimer" | null>(null);
  const [restauration, demarrerRestauration] = useTransition();

  const palette: readonly string[] = PALETTE_MARQUES;
  const couleurs = palette.includes(couleurActuelle) ? palette : [couleurActuelle, ...palette];

  function enregistrer(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (nom.trim() === "") {
      setMessage({ ok: false, texte: "Donne un nom à ce client." });
      return;
    }
    setMessage(null);
    demarrer(async () => {
      const resultat = await enregistrerClient({
        id: marque.id,
        donnees: {
          nom,
          groupe: groupe || null,
          fuseau,
          couleur,
          siteWeb: siteWeb || null,
          validationRequise,
          validationTaciteHeures: validationTacite === "" ? null : Number(validationTacite),
          notes: notes || null,
        },
      });
      setMessage(
        resultat.ok
          ? { ok: true, texte: "Réglages enregistrés." }
          : { ok: false, texte: resultat.erreur },
      );
    });
  }

  function restaurer() {
    demarrerRestauration(async () => {
      const resultat = await restaurerClient({ id: marque.id });
      if (resultat.ok) toast.success(`${marque.nom} est de nouveau dans la liste des clients.`);
      else toast.error(resultat.erreur);
    });
  }

  return (
    <div className="space-y-5">
      <CarteSection titre="Réglages" icone={Settings2} teinte="navy">
        <form className="grid gap-5" onSubmit={enregistrer} noValidate>
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label htmlFor={`${id}-nom`} className={CLASSE_LIBELLE}>
                Nom du client
              </label>
              <input
                id={`${id}-nom`}
                type="text"
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                maxLength={NOM_CLIENT_MAX}
                autoComplete="off"
                required
                disabled={enCours}
                className={CLASSE_CHAMP}
              />
            </div>

            <div>
              <label htmlFor={`${id}-groupe`} className={CLASSE_LIBELLE}>
                Groupe <span className="font-medium text-muted-foreground">(facultatif)</span>
              </label>
              <input
                id={`${id}-groupe`}
                type="text"
                value={groupe}
                onChange={(e) => setGroupe(e.target.value)}
                maxLength={GROUPE_MAX}
                autoComplete="off"
                list={`${id}-groupes`}
                disabled={enCours}
                aria-describedby={`${id}-groupe-aide`}
                className={CLASSE_CHAMP}
              />
              <datalist id={`${id}-groupes`}>
                {groupes.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              <p id={`${id}-groupe-aide`} className={CLASSE_AIDE}>
                Les clients d&apos;un même groupe sont rangés ensemble dans la liste.
              </p>
            </div>

            <div>
              <label htmlFor={`${id}-fuseau`} className={CLASSE_LIBELLE}>
                Fuseau horaire
              </label>
              <ListeFuseaux id={`${id}-fuseau`} valeur={fuseau} onChange={setFuseau} disabled={enCours} />
              <p className={CLASSE_AIDE}>
                Les heures de publication se saisissent dans ce fuseau. Un changement vaut pour les
                prochaines publications.
              </p>
            </div>

            <div>
              <label htmlFor={`${id}-site`} className={CLASSE_LIBELLE}>
                Site web <span className="font-medium text-muted-foreground">(facultatif)</span>
              </label>
              <input
                id={`${id}-site`}
                type="url"
                inputMode="url"
                value={siteWeb}
                onChange={(e) => setSiteWeb(e.target.value)}
                maxLength={ADRESSE_MAX}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={enCours}
                className={CLASSE_CHAMP}
                placeholder="https://"
              />
            </div>
          </div>

          <fieldset disabled={enCours} className="min-w-0">
            <legend className={CLASSE_LIBELLE}>Couleur dans le calendrier</legend>
            <div className="flex flex-wrap gap-1">
              {couleurs.map((c) => {
                const choisie = c === couleur;
                return (
                  <label
                    key={c}
                    title={nomCouleur(c)}
                    className="relative inline-flex size-11 cursor-pointer items-center justify-center rounded-full has-focus-visible:ring-4 has-focus-visible:ring-navy-100"
                  >
                    <input
                      type="radio"
                      name={`${id}-couleur`}
                      value={c}
                      checked={choisie}
                      onChange={() => setCouleur(c)}
                      className="peer sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex size-8 items-center justify-center rounded-full ring-offset-2 ring-offset-card transition-shadow",
                        choisie && "ring-2 ring-navy-700",
                      )}
                      style={{ backgroundColor: c, color: texteLisibleSur(c) }}
                    >
                      {choisie && <Check className="size-4" strokeWidth={3} />}
                    </span>
                    <span className="sr-only">{nomCouleur(c)}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <InterrupteurExplique
            id={`${id}-validation`}
            libelle="Validation par le client requise"
            explication="Rien ne part tant que le client n'a pas approuvé. Un changement vaut pour les prochaines publications ; celles qui existent gardent leur réglage."
            actif={validationRequise}
            onChange={setValidationRequise}
            disabled={enCours}
          />

          {validationRequise && (
            <div>
              <label htmlFor={`${id}-tacite`} className={CLASSE_LIBELLE}>
                Si le client ne répond pas
              </label>
              <select
                id={`${id}-tacite`}
                value={validationTacite}
                onChange={(e) => setValidationTacite(e.target.value)}
                disabled={enCours}
                aria-describedby={`${id}-tacite-aide`}
                className={CLASSE_LISTE}
              >
                <option value="">Rien ne part sans son accord</option>
                <option value="24">Publier automatiquement 24 h avant la date</option>
                <option value="48">Publier automatiquement 48 h avant la date</option>
                <option value="72">Publier automatiquement 72 h avant la date</option>
              </select>
              <p id={`${id}-tacite-aide`} className={CLASSE_AIDE}>
                L&apos;accord automatique n&apos;arrive jamais moins de 24 h après l&apos;envoi en validation, et jamais si le client a demandé une modification.
              </p>
            </div>
          )}

          <div>
            <label htmlFor={`${id}-notes`} className={CLASSE_LIBELLE}>
              Notes internes <span className="font-medium text-muted-foreground">(facultatif)</span>
            </label>
            <textarea
              id={`${id}-notes`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={NOTES_MAX}
              rows={4}
              disabled={enCours}
              aria-describedby={`${id}-notes-aide`}
              className={CLASSE_ZONE_TEXTE}
            />
            <p id={`${id}-notes-aide`} className={CLASSE_AIDE}>
              Ton, mots à éviter, jours de publication… Visibles de l&apos;équipe seulement, jamais
              du client.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button type="submit" size="lg" disabled={enCours}>
              {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
              {enCours ? "Enregistrement…" : "Enregistrer les réglages"}
            </Button>
            <div aria-live="polite" className="min-w-0 flex-1">
              {message && (
                <p
                  role={message.ok ? "status" : "alert"}
                  className={cn(
                    "text-[13px] leading-relaxed font-bold",
                    message.ok ? "text-win-700" : "text-alert-700",
                  )}
                >
                  {message.texte}
                </p>
              )}
            </div>
          </div>
        </form>
      </CarteSection>

      <CarteSection
        titre={marque.archive ? "Client archivé" : "Arrêter de travailler avec ce client"}
        icone={marque.archive ? ArchiveRestore : Archive}
        teinte="or"
      >
        <div className="space-y-5">
          {marque.archive ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                Ce client n&apos;apparaît plus dans la liste, le calendrier ni l&apos;éditeur, et ses
                contacts ne le voient plus. Rien n&apos;a été supprimé.
              </p>
              <Button type="button" size="lg" disabled={restauration} onClick={restaurer}>
                {restauration ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <ArchiveRestore aria-hidden="true" />
                )}
                {restauration ? "Restauration…" : "Restaurer ce client"}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-xl space-y-1.5 text-sm leading-relaxed text-muted-foreground">
                <p>
                  Archiver retire le client de la liste, du calendrier et de l&apos;éditeur, sans
                  rien supprimer. Tu peux le restaurer à tout moment.
                </p>
                {nbProgrammees > 0 && (
                  <p className="font-bold text-gold-700">
                    {pluriel(
                      nbProgrammees,
                      "publication est encore programmée",
                      "publications sont encore programmées",
                    )}{" "}
                    : annule-les ou remets-les en brouillon avant d&apos;archiver.{" "}
                    <Link
                      href={`/planner/calendrier?marque=${marque.id}`}
                      className="underline underline-offset-4"
                    >
                      Voir son calendrier
                    </Link>
                  </p>
                )}
              </div>
              {nbProgrammees === 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() => setConfirmation("archiver")}
                >
                  <Archive aria-hidden="true" />
                  Archiver ce client
                </Button>
              )}
            </div>
          )}

          <div className="flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
            {supprimable ? (
              <>
                <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                  Ce client n&apos;a encore aucune publication ni aucun média : il peut être
                  supprimé pour de bon, par exemple s&apos;il a été créé par erreur.
                </p>
                <Button
                  type="button"
                  variant="destructive"
                  size="lg"
                  onClick={() => setConfirmation("supprimer")}
                >
                  <Trash2 aria-hidden="true" />
                  Supprimer ce client
                </Button>
              </>
            ) : (
              <Encart teinte="navy" className="w-full">
                Ce client a des publications ou des médias : il ne peut pas être supprimé, pour
                garder leur historique. {marque.archive ? "Il reste archivé." : "Pour ne plus le voir, archive-le."}
              </Encart>
            )}
          </div>
        </div>
      </CarteSection>

      <DialogueConfirmation
        ouvert={confirmation === "archiver"}
        onOuvertChange={(ouvert) => {
          if (!ouvert) setConfirmation(null);
        }}
        titre={`Archiver ${marque.nom} ?`}
        libelleConfirmer="Archiver ce client"
        libelleEnCours="Archivage…"
        onConfirmer={async () => {
          const resultat = await archiverClient({ id: marque.id });
          if (!resultat.ok) return resultat.erreur;
          toast.success(`${marque.nom} est archivé.`);
          return null;
        }}
      >
        <p>
          Il disparaîtra de la liste des clients, du calendrier et de l&apos;éditeur. Ses contacts
          ne le verront plus et ses liens de validation cesseront de fonctionner.
        </p>
        <p>Rien n&apos;est supprimé : tu pourras le restaurer depuis ses réglages.</p>
      </DialogueConfirmation>

      <DialogueConfirmation
        ouvert={confirmation === "supprimer"}
        onOuvertChange={(ouvert) => {
          if (!ouvert) setConfirmation(null);
        }}
        titre={`Supprimer ${marque.nom} ?`}
        libelleConfirmer="Supprimer définitivement"
        libelleEnCours="Suppression…"
        destructif
        onConfirmer={async () => {
          const resultat = await supprimerClient({ id: marque.id });
          if (!resultat.ok) return resultat.erreur;
          toast.success(`${marque.nom} est supprimé.`);
          router.push("/planner/clients");
          return null;
        }}
      >
        <p>
          Seront effacés pour de bon : la fiche du client
          {nbCanaux > 0 ? `, ${pluriel(nbCanaux, "canal", "canaux")}` : ""}
          {nbContacts > 0
            ? `, l'accès de ${pluriel(nbContacts, "contact")}`
            : ""}
          , ses liens de validation et son historique.
        </p>
        <p>Cette action ne peut pas être annulée.</p>
      </DialogueConfirmation>
    </div>
  );
}
