"use client";

/**
 * Formulaires des réglages qui changent le mode de publication et le mode
 * d'envoi des e-mails. Le passage en mode réel demande une case cochée : c'est
 * un geste réfléchi, pas un clic de travers.
 */
import { CircleCheck, Loader2, TriangleAlert } from "lucide-react";
import { useActionState, useId, useState } from "react";

import { Encart } from "@planner/components/commun/encart";
import { Button } from "@planner/components/ui/button";
import type { ModeEmailActif } from "@planner/lib/config";
import type { ModePublication } from "@planner/lib/mode";
import { cn } from "@planner/lib/utils";

import { enregistrerModeEmail, enregistrerModePublication, type EtatChangementMode } from "./actions";

const ETAT_INITIAL: EtatChangementMode = null;

const CLASSE_CHOIX =
  "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[12px] border px-3.5 py-2 text-sm font-bold outline-none transition-colors has-focus-visible:ring-4 has-focus-visible:ring-navy-100";

function Retour({ etat, enCours }: { etat: EtatChangementMode; enCours: boolean }) {
  return (
    <div aria-live="polite">
      {!enCours && etat?.ok === true && (
        <Encart teinte="vert" icone={CircleCheck}>
          <p>{etat.message}</p>
        </Encart>
      )}
      {!enCours && etat?.ok === false && (
        <Encart teinte="rouge" icone={TriangleAlert} alerte>
          <p>{etat.erreur}</p>
        </Encart>
      )}
    </div>
  );
}

function Origine({ origine }: { origine: "ecran" | "fichier" }) {
  return (
    <p className="text-xs font-medium text-muted-foreground">
      {origine === "ecran"
        ? "Ce réglage a été choisi ici, à l'écran."
        : "Ce réglage vient du fichier de configuration du serveur ; un choix fait ici le remplace."}
    </p>
  );
}

const MODES: { mode: ModePublication; nom: string }[] = [
  { mode: "simulation", nom: "Simulation" },
  { mode: "brouillon", nom: "Essai à blanc" },
  { mode: "reel", nom: "Réel" },
];

export function ChoixModePublication({
  actif,
  origine,
  programmees,
}: {
  actif: ModePublication;
  origine: "ecran" | "fichier";
  /** Publications programmées qui partiront en mode réel. */
  programmees: number;
}) {
  const id = useId();
  const [choisi, setChoisi] = useState<ModePublication>(actif);
  const [compris, setCompris] = useState(false);
  const [etat, action, enCours] = useActionState(enregistrerModePublication, ETAT_INITIAL);
  const versReel = choisi === "reel" && actif !== "reel";

  return (
    <form action={action} className="flex flex-col gap-3 rounded-[14px] border border-border bg-card px-4 py-4">
      <fieldset className="flex flex-col gap-2" disabled={enCours}>
        <legend className="mb-2 text-sm font-extrabold text-foreground">Changer de mode</legend>
        <div className="flex flex-col gap-2 sm:flex-row">
          {MODES.map(({ mode, nom }) => (
            <label
              key={mode}
              className={cn(
                CLASSE_CHOIX,
                "sm:flex-1",
                choisi === mode ? "border-navy-700 bg-navy-50 text-foreground" : "border-border text-muted-foreground",
              )}
            >
              <input
                type="radio"
                name="mode"
                value={mode}
                checked={choisi === mode}
                onChange={() => {
                  setChoisi(mode);
                  setCompris(false);
                }}
                className="size-4 accent-navy-700"
              />
              {nom}
              {mode === actif && <span className="ml-auto text-xs font-semibold">actif</span>}
            </label>
          ))}
        </div>
      </fieldset>

      {versReel && (
        <Encart teinte="or" icone={TriangleAlert} titre="En mode réel, les publications partent vraiment">
          <p>
            {programmees === 0
              ? "Aucune publication programmée ne passe par une fenêtre connectée pour l'instant : la prochaine que tu programmeras sur un tel canal partira sur les réseaux à son heure."
              : programmees === 1
                ? "1 publication programmée passe par une fenêtre connectée : elle partira sur les réseaux à son heure."
                : `${programmees} publications programmées passent par une fenêtre connectée : elles partiront sur les réseaux à leur heure.`}
          </p>
          <label htmlFor={`${id}-compris`} className="mt-2 flex min-h-11 cursor-pointer items-center gap-2.5 font-bold">
            <input
              id={`${id}-compris`}
              type="checkbox"
              name="compris"
              value="oui"
              checked={compris}
              onChange={(e) => setCompris(e.target.checked)}
              className="size-4 accent-navy-700"
            />
            J&apos;ai compris, je passe en mode réel.
          </label>
        </Encart>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <Button
          type="submit"
          size="lg"
          disabled={enCours || choisi === actif || (versReel && !compris)}
          className="w-full sm:w-auto"
        >
          {enCours && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}
          {enCours ? "Enregistrement…" : "Enregistrer le mode"}
        </Button>
        <Origine origine={origine} />
      </div>
      <Retour etat={etat} enCours={enCours} />
    </form>
  );
}

export function ChoixModeEmail({
  actif,
  origine,
  clePresente,
}: {
  actif: ModeEmailActif;
  origine: "ecran" | "fichier";
  /** La clé du service d'envoi est renseignée sur le serveur. */
  clePresente: boolean;
}) {
  const [choisi, setChoisi] = useState<ModeEmailActif>(actif);
  const [etat, action, enCours] = useActionState(enregistrerModeEmail, ETAT_INITIAL);
  const choix: { mode: ModeEmailActif; nom: string }[] = [
    { mode: "essai", nom: "Essai (rien ne part)" },
    { mode: "reel", nom: "Envoi réel" },
  ];

  return (
    <form action={action} className="flex flex-col gap-3 rounded-[14px] border border-border bg-card px-4 py-4">
      <fieldset className="flex flex-col gap-2" disabled={enCours}>
        <legend className="mb-2 text-sm font-extrabold text-foreground">Changer l&apos;envoi des e-mails</legend>
        <div className="flex flex-col gap-2 sm:flex-row">
          {choix.map(({ mode, nom }) => {
            const bloque = mode === "reel" && !clePresente;
            return (
              <label
                key={mode}
                className={cn(
                  CLASSE_CHOIX,
                  "sm:flex-1",
                  choisi === mode ? "border-navy-700 bg-navy-50 text-foreground" : "border-border text-muted-foreground",
                  bloque && "cursor-not-allowed opacity-60",
                )}
              >
                <input
                  type="radio"
                  name="mode"
                  value={mode}
                  checked={choisi === mode}
                  disabled={bloque}
                  onChange={() => setChoisi(mode)}
                  className="size-4 accent-navy-700"
                />
                {nom}
                {mode === actif && <span className="ml-auto text-xs font-semibold">actif</span>}
              </label>
            );
          })}
        </div>
      </fieldset>

      {!clePresente && (
        <Encart teinte="bleu" titre="L'envoi réel n'est pas encore possible">
          <p>
            Il manque la clé du service d&apos;envoi (Resend). Elle s&apos;écrit dans le fichier de
            configuration du serveur, à la ligne{" "}
            <code className="rounded-[6px] bg-card px-1.5 py-0.5 font-mono text-xs font-bold">RESEND_API_KEY</code>,
            par la personne qui administre le Planner, puis l&apos;application se relance. Le choix
            « Envoi réel » se débloque ensuite ici.
          </p>
        </Encart>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <Button type="submit" size="lg" disabled={enCours || choisi === actif} className="w-full sm:w-auto">
          {enCours && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}
          {enCours ? "Enregistrement…" : "Enregistrer"}
        </Button>
        <Origine origine={origine} />
      </div>
      <Retour etat={etat} enCours={enCours} />
    </form>
  );
}
