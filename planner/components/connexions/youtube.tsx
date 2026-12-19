"use client";

/**
 * Carte « YouTube : connexion officielle » de l'écran « Connexions » (contrat,
 * section 15). Google refuse la connexion dans une fenêtre pilotée : chaque
 * chaîne se connecte ici, par l'écran d'accord de Google.
 *
 * « Connecter » est un vrai lien (`https://planner.makeyourcom.ch/api/google/connexion`) : il quitte le
 * Planner pour l'écran de Google, puis revient sur cette page.
 */
import type { StatutConnexion } from "@myc/planner-prisma";
import { CircleCheck, Link2, RefreshCw, SquarePlay, TriangleAlert, Unlink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { formatRelatif } from "@planner/lib/format";
import type { RetourYoutube } from "@planner/lib/google/cookies";
import type { ModePublication } from "@planner/lib/mode";
import { cn } from "@planner/lib/utils";
import type { EtatConnexionsYoutube } from "@planner/lib/youtube/connexion";

import { deconnecterChaine } from "@/app/(app)/planner/connexions/actions";

const TEXTE_STATUT: Record<StatutConnexion, string> = {
  CONNECTE: "Connectée",
  A_RECONNECTER: "À reconnecter",
  NON_CONNECTE: "À la main",
};

const CLASSE_STATUT: Record<StatutConnexion, string> = {
  CONNECTE: "bg-win-50 text-win-700",
  A_RECONNECTER: "bg-gold-50 text-gold-700",
  NON_CONNECTE: "bg-navy-50 text-muted-foreground",
};

interface Props {
  etat: EtatConnexionsYoutube;
  retour: RetourYoutube | null;
  mode: ModePublication;
}

export function CarteYoutube({ etat, retour, mode }: Props) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();

  function deconnecter(canalId: string, libelle: string) {
    if (
      !window.confirm(
        `Déconnecter la chaîne du canal « ${libelle} » ? L'accord est retiré chez Google, et le canal repasse en publication à la main.`,
      )
    ) {
      return;
    }
    demarrer(async () => {
      const resultat = await deconnecterChaine({ canalId });
      if (resultat.ok) {
        toast.success("Chaîne déconnectée : le canal repasse en publication à la main.");
        router.refresh();
      } else {
        toast.error(resultat.erreur);
      }
    });
  }

  return (
    <CarteSection
      id="youtube"
      titre="YouTube : connexion officielle"
      icone={SquarePlay}
      teinte="coral"
      description="Google refuse la connexion dans une fenêtre pilotée. Chaque chaîne se connecte donc ici, une fois, par l'écran d'accord de Google : tu choisis le compte et la chaîne, le Planner ne voit jamais ton mot de passe."
    >
      {retour && (
        <Encart
          teinte={retour.ok ? "vert" : "or"}
          icone={retour.ok ? CircleCheck : TriangleAlert}
          titre={retour.ok ? "Chaîne connectée" : "La chaîne n'a pas été connectée"}
          className="mb-3"
          vivant
        >
          {retour.message}
        </Encart>
      )}

      {!etat.regle && (
        <Encart teinte="bleu" titre="Un réglage reste à faire, une seule fois" className="mb-3">
          <p>
            Le Planner n’a pas encore son identifiant Google. Les étapes sont dans le fichier{" "}
            <span className="font-mono text-[13px] font-bold">docs/CONNEXION-YOUTUBE.md</span> : créer un projet dans
            Google Cloud, activer « YouTube Data API v3 », créer un identifiant, puis saisir toi-même{" "}
            <span className="font-mono text-[13px] font-bold">GOOGLE_CLIENT_ID</span> et{" "}
            <span className="font-mono text-[13px] font-bold">GOOGLE_CLIENT_SECRET</span> dans{" "}
            <span className="font-mono text-[13px] font-bold">.env.local</span>.
          </p>
          <p className="mt-1.5">
            Adresse de retour à déclarer chez Google :{" "}
            <span className="font-mono text-[13px] font-bold break-all">{etat.adresseRetour}</span>
          </p>
        </Encart>
      )}

      {etat.regle && mode !== "reel" && (
        <p className={cn(CLASSE_AIDE, "mb-3 mt-0")}>
          {mode === "simulation"
            ? "Mode simulation : rien n'est envoyé à YouTube pour l'instant."
            : "Mode essai : les vidéos sont envoyées sur la chaîne en privé, personne ne les voit."}
        </p>
      )}

      {etat.canaux.length === 0 ? (
        <p className={CLASSE_AIDE}>
          Aucun canal YouTube pour l’instant. Ajoute-le dans la fiche du client, puis reviens ici pour le connecter.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {etat.canaux.map((canal) => (
            <li key={canal.id} className="rounded-[10px] bg-navy-50/60 px-3 py-2.5 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 break-words">
                    <span className="font-bold">{canal.libelle}</span>
                    <span className="text-muted-foreground"> · {canal.marqueNom}</span>
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${CLASSE_STATUT[canal.statut]}`}>
                    {TEXTE_STATUT[canal.statut]}
                  </span>
                  {canal.connecte && canal.aBlanc && (
                    <span className="rounded-full bg-info-50 px-2 py-0.5 text-[11px] font-bold text-info-700">
                      Essai en privé
                    </span>
                  )}
                </span>
                <span className="flex flex-wrap gap-2">
                  {(!canal.connecte || canal.statut === "A_RECONNECTER") &&
                    (etat.regle ? (
                      <a
                        href={`https://planner.makeyourcom.ch/api/google/connexion?canal=${encodeURIComponent(canal.id)}`}
                        className={cn(buttonVariants({ variant: canal.connecte ? "default" : "outline", size: "sm" }))}
                      >
                        <Link2 aria-hidden /> {canal.connecte ? "Reconnecter" : "Connecter"}
                      </a>
                    ) : (
                      <Button type="button" size="sm" variant="outline" disabled title="Le réglage Google reste à faire (voir ci-dessus).">
                        <Link2 aria-hidden /> Connecter
                      </Button>
                    ))}
                  {/* Redonner l'accord sans déconnecter : utile quand l'application Google change d'état (test, production). */}
                  {canal.connecte && canal.statut === "CONNECTE" && etat.regle && (
                    <a
                      href={`https://planner.makeyourcom.ch/api/google/connexion?canal=${encodeURIComponent(canal.id)}`}
                      className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}
                      title="Redonne l'accord sur l'écran de Google, sans rien changer aux réglages du canal."
                    >
                      <RefreshCw aria-hidden /> Renouveler l’accord
                    </a>
                  )}
                  {canal.connecte && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={enCours}
                      onClick={() => deconnecter(canal.id, canal.libelle)}
                    >
                      <Unlink aria-hidden /> Déconnecter
                    </Button>
                  )}
                </span>
              </div>
              {canal.connecte && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Chaîne « {canal.titreChaine} »{canal.connecteLe ? ` · connectée ${formatRelatif(canal.connecteLe)}` : ""}
                </p>
              )}
              {canal.statut === "A_RECONNECTER" && (
                <p className="mt-1 text-xs font-bold text-gold-700">
                  {canal.erreur ?? "L'accord Google n'est plus valable : reconnecte la chaîne."}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className={CLASSE_AIDE}>
        Un accord vaut pour une chaîne. Sur l’écran de Google, choisis bien la chaîne du canal : si ce n’est pas la
        bonne, rien n’est enregistré. Coche ensuite « Tout sélectionner ».
      </p>
      <p className={CLASSE_AIDE}>
        <span className="font-bold">La chaîne n’est pas dans la liste ?</span> Google y montre le nom des comptes. La
        chaîne principale d’un compte porte le nom de la personne : prends la première ligne, celle avec l’adresse
        e-mail (Media Car est sous « Arthur Chazelle »). Si tu es seulement « responsable » de la chaîne, reviens en
        arrière et choisis le compte Google qui la possède.
      </p>
    </CarteSection>
  );
}
