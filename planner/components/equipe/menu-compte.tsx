"use client";

import {
  Ellipsis,
  KeyRound,
  Loader2,
  LockOpen,
  MailPlus,
  Pencil,
  UserCheck,
  UserX,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import {
  activerOuDesactiver,
  debloquer,
  envoyerUnLien,
} from "@/app/(app)/planner/equipe/actions";
import { Confirmation } from "@planner/components/equipe/confirmation";
import {
  DialogueMembre,
  type MarqueAChoisir,
  type MembreAModifier,
} from "@planner/components/equipe/dialogue-membre";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@planner/components/ui/dropdown-menu";
import type { EtatCompte } from "@planner/lib/comptes/regles";
import type { ResultatAction } from "@planner/lib/erreurs";

export interface CompteDuMenu {
  id: string;
  nom: string;
  email: string;
  role: "ADMIN" | "COLLABORATEUR" | "CLIENT";
  actif: boolean;
  bloque: boolean;
  etat: EtatCompte;
  toutesLesMarques: boolean;
  marques: { id: string; nom: string }[];
}

const ENTREE = "min-h-10 cursor-pointer gap-2.5 rounded-[10px] px-2.5 text-sm font-medium";

/**
 * Menu des gestes possibles sur un compte (équipe ou contact client) :
 * modifier, renvoyer l'invitation ou un lien de mot de passe, débloquer,
 * désactiver ou réactiver. Désactiver demande une confirmation.
 */
export function MenuCompte({
  compte,
  estMoi = false,
  marques = [],
}: {
  compte: CompteDuMenu;
  estMoi?: boolean;
  /** Clients proposés dans la fenêtre « Modifier » (comptes de l'équipe). */
  marques?: MarqueAChoisir[];
}) {
  const router = useRouter();
  const [enCours, lancer] = useTransition();
  const [modification, setModification] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const [erreurConfirmation, setErreurConfirmation] = useState<string | null>(null);

  const equipe = compte.role !== "CLIENT";
  const invitationEnAttente =
    compte.etat === "invitation" ||
    compte.etat === "invitation_expiree" ||
    compte.etat === "invitation_non_partie";

  function executer(action: () => Promise<ResultatAction>, reussite: string) {
    lancer(async () => {
      const resultat = await action();
      if (resultat.ok) toast.success(reussite);
      else toast.error(resultat.erreur);
      router.refresh();
    });
  }

  function desactiver() {
    setErreurConfirmation(null);
    lancer(async () => {
      const resultat = await activerOuDesactiver({ userId: compte.id, actif: false });
      if (!resultat.ok) {
        setErreurConfirmation(resultat.erreur);
        return;
      }
      toast.success(`${compte.nom} ne peut plus se connecter.`);
      setConfirmation(false);
      router.refresh();
    });
  }

  const libelleLien = equipe
    ? invitationEnAttente
      ? "Renvoyer l'invitation"
      : "Envoyer un lien de mot de passe"
    : invitationEnAttente
      ? "Renvoyer l'invitation"
      : "Envoyer un lien d'accès";
  const reussiteLien = equipe
    ? invitationEnAttente
      ? `Invitation renvoyée à ${compte.email}.`
      : `Lien envoyé à ${compte.email} pour choisir un nouveau mot de passe.`
    : `Lien d'accès envoyé à ${compte.email}.`;

  const membre: MembreAModifier | null =
    compte.role === "CLIENT"
      ? null
      : {
          id: compte.id,
          nom: compte.nom,
          email: compte.email,
          role: compte.role,
          toutesLesMarques: compte.toutesLesMarques,
          marqueIds: compte.marques.map((m) => m.id),
        };
  // Un client déjà attribué mais archivé reste proposé, pour pouvoir le retirer.
  const marquesProposees = [
    ...marques,
    ...compte.marques.filter((m) => !marques.some((autre) => autre.id === m.id)),
  ];

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={enCours}
          aria-label={enCours ? `Action en cours pour ${compte.nom}` : `Actions pour ${compte.nom}`}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-[12px] border border-border-strong bg-card text-foreground transition-colors outline-none hover:bg-navy-50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 aria-expanded:bg-navy-50"
        >
          {enCours ? (
            <Loader2 aria-hidden="true" className="size-[18px] animate-spin" />
          ) : (
            <Ellipsis aria-hidden="true" className="size-[18px]" />
          )}
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)] rounded-[14px] p-1.5">
          {membre && (
            <DropdownMenuItem className={ENTREE} onClick={() => setModification(true)}>
              <Pencil aria-hidden="true" />
              Modifier
            </DropdownMenuItem>
          )}

          {compte.actif && (
            <DropdownMenuItem
              className={ENTREE}
              onClick={() => executer(() => envoyerUnLien({ userId: compte.id }), reussiteLien)}
            >
              {equipe && !invitationEnAttente ? (
                <KeyRound aria-hidden="true" />
              ) : (
                <MailPlus aria-hidden="true" />
              )}
              {libelleLien}
            </DropdownMenuItem>
          )}

          {compte.bloque && (
            <DropdownMenuItem
              className={ENTREE}
              onClick={() =>
                executer(
                  () => debloquer({ userId: compte.id }),
                  `${compte.nom} peut de nouveau se connecter.`,
                )
              }
            >
              <LockOpen aria-hidden="true" />
              Débloquer
            </DropdownMenuItem>
          )}

          {!compte.actif && (
            <DropdownMenuItem
              className={ENTREE}
              onClick={() =>
                executer(
                  () => activerOuDesactiver({ userId: compte.id, actif: true }),
                  `${compte.nom} peut de nouveau se connecter.`,
                )
              }
            >
              <UserCheck aria-hidden="true" />
              Réactiver
            </DropdownMenuItem>
          )}

          {compte.actif && !estMoi && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                className={ENTREE}
                onClick={() => {
                  setErreurConfirmation(null);
                  setConfirmation(true);
                }}
              >
                <UserX aria-hidden="true" />
                Désactiver
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {membre && modification && (
        <DialogueMembre
          ouvert
          onFermer={() => setModification(false)}
          marques={marquesProposees}
          membre={membre}
          estMoi={estMoi}
        />
      )}

      <Confirmation
        ouvert={confirmation}
        onFermer={() => setConfirmation(false)}
        onConfirmer={desactiver}
        titre={`Désactiver ${compte.nom} ?`}
        libelleConfirmer="Désactiver le compte"
        libelleEnCours="Désactivation…"
        enCours={enCours}
        erreur={erreurConfirmation}
      >
        {equipe ? (
          <>
            <p>
              {`La session de ${compte.nom} se ferme tout de suite, et son compte n'ouvre plus le Planner.`}
            </p>
            <p>
              Rien n&apos;est effacé : ses publications, ses commentaires et l&apos;historique
              restent en place. Tu pourras réactiver le compte à tout moment.
            </p>
          </>
        ) : (
          <>
            <p>
              {`${compte.nom} ne pourra plus ouvrir son espace ni valider de publications${
                compte.marques.length > 0
                  ? `, pour ${compte.marques.map((m) => m.nom).join(", ")}`
                  : ""
              }. Les liens déjà reçus ne fonctionneront plus.`}
            </p>
            <p>
              Rien n&apos;est effacé : ses validations et ses commentaires restent en place. Tu
              pourras réactiver le compte à tout moment.
            </p>
          </>
        )}
      </Confirmation>
    </>
  );
}
