"use client";

/**
 * Carte « Facebook et Instagram : connexion officielle » de l'écran « Connexions »
 * (contrat, section 17). Une page Facebook ou un compte Instagram professionnel peut
 * publier par le service officiel de Meta : rien à laisser allumé, pas de fenêtre pilotée.
 *
 * « Connecter » est un vrai lien (`https://planner.makeyourcom.ch/api/meta/connexion`) : il quitte le Planner
 * pour l'écran de Meta, puis revient sur cette page.
 */
import type { StatutConnexion } from "@myc/planner-prisma";
import { CircleCheck, Link2, RefreshCw, ThumbsUp, TriangleAlert, Unlink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { formatRelatif } from "@planner/lib/format";
import type { BilanToutRelier, EtatConnexionsMeta } from "@planner/lib/meta/connexion";
import type { RetourMeta } from "@planner/lib/meta/cookies";
import type { ModePublication } from "@planner/lib/mode";
import { cn } from "@planner/lib/utils";

import { deconnecterPage } from "@/app/(app)/planner/connexions/actions";

const TEXTE_STATUT: Record<StatutConnexion, string> = {
  CONNECTE: "Connecté",
  A_RECONNECTER: "À reconnecter",
  NON_CONNECTE: "Non connecté",
};

const CLASSE_STATUT: Record<StatutConnexion, string> = {
  CONNECTE: "bg-win-50 text-win-700",
  A_RECONNECTER: "bg-gold-50 text-gold-700",
  NON_CONNECTE: "bg-navy-50 text-muted-foreground",
};

interface Props {
  etat: EtatConnexionsMeta;
  retour: RetourMeta | null;
  mode: ModePublication;
}

const NOM_RESEAU = { FACEBOOK: "Facebook", INSTAGRAM: "Instagram" } as const;

/** Ce que le dernier « Tout relier » a fait, et surtout ce qu'il a laissé de côté et pourquoi. */
function DernierBilan({ bilan }: { bilan: BilanToutRelier }) {
  const faits = bilan.relies.length + bilan.renouveles.length;
  const sansCanal = [...bilan.pagesSansCanal, ...bilan.comptesSansCanal];
  return (
    <details className="mb-3 rounded-[10px] bg-navy-50/60 px-3 py-2.5 text-[13px]" open={bilan.nonRelies.length > 0}>
      <summary className="cursor-pointer font-bold">
        Dernier « Tout relier », {formatRelatif(bilan.faitLe)} : {faits} relié{faits > 1 ? "s" : ""}, {bilan.nonRelies.length} non relié
        {bilan.nonRelies.length > 1 ? "s" : ""}
      </summary>
      {bilan.nonRelies.length > 0 && (
        <>
          <p className="mt-2 font-bold">Non reliés</p>
          <ul className="mt-1 space-y-0.5 text-muted-foreground">
            {bilan.nonRelies.map((ligne, rang) => (
              <li key={rang} className="break-words">
                <span className="font-bold text-foreground">{ligne.libelle}</span> · {NOM_RESEAU[ligne.reseau]} · {ligne.marque} : {ligne.motif}
              </li>
            ))}
          </ul>
        </>
      )}
      {sansCanal.length > 0 && (
        <p className="mt-2 break-words text-muted-foreground">
          <span className="font-bold text-foreground">Ouverts par Meta, sans canal de ce nom :</span> {sansCanal.join(", ")}. Si l’un d’eux
          est le bon, donne ce nom au canal dans la fiche du client, puis relance « Tout relier ».
        </p>
      )}
      {bilan.relies.length > 0 && (
        <>
          <p className="mt-2 font-bold">Reliés, à l’essai</p>
          <ul className="mt-1 space-y-0.5 text-muted-foreground">
            {bilan.relies.map((ligne, rang) => (
              <li key={rang} className="break-words">
                <span className="font-bold text-foreground">{ligne.libelle}</span> · {NOM_RESEAU[ligne.reseau]} · {ligne.marque} : relié à «{" "}
                {ligne.compte} »
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

export function CarteMeta({ etat, retour, mode }: Props) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();

  function deconnecter(canalId: string, libelle: string) {
    if (!window.confirm(`Déconnecter le canal « ${libelle} » de Meta ? Il repasse en publication à la main.`)) return;
    demarrer(async () => {
      const resultat = await deconnecterPage({ canalId });
      if (resultat.ok) {
        toast.success("Compte déconnecté : le canal repasse en publication à la main.");
        router.refresh();
      } else {
        toast.error(resultat.erreur);
      }
    });
  }

  return (
    <CarteSection
      id="meta"
      titre="Facebook et Instagram : connexion officielle"
      icone={ThumbsUp}
      teinte="bleu"
      description="Une page Facebook, ou un compte Instagram professionnel relié à une page, peut publier par le service officiel de Meta, sans fenêtre et sans ordinateur allumé. Tu donnes ton accord une fois sur l'écran de Meta et tu y choisis tes pages ; le Planner ne voit jamais ton mot de passe."
    >
      {retour && (
        <Encart
          teinte={retour.ok ? "vert" : "or"}
          icone={retour.ok ? CircleCheck : TriangleAlert}
          titre={retour.titre ?? (retour.ok ? "Compte connecté" : "Le compte n'a pas été connecté")}
          className="mb-3"
          vivant
        >
          {retour.message}
        </Encart>
      )}

      {!etat.regle && (
        <Encart teinte="bleu" titre="Un réglage reste à faire, une seule fois" className="mb-3">
          <p>
            Le Planner n’a pas encore l’identifiant et le secret de son application Meta. Les étapes sont dans le
            fichier <span className="font-mono text-[13px] font-bold">docs/CONNEXION-META.md</span> : saisis toi-même{" "}
            <span className="font-mono text-[13px] font-bold">META_APP_ID</span> et{" "}
            <span className="font-mono text-[13px] font-bold">META_APP_SECRET</span> dans les réglages du serveur.
          </p>
          <p className="mt-1.5">
            Adresse de retour à déclarer dans l’application Meta :{" "}
            <span className="font-mono text-[13px] font-bold break-all">{etat.adresseRetour}</span>
          </p>
        </Encart>
      )}

      {etat.regle && mode !== "reel" && (
        <p className={cn(CLASSE_AIDE, "mb-3 mt-0")}>
          {mode === "simulation"
            ? "Mode simulation : rien n'est envoyé à Meta pour l'instant."
            : "Mode essai : l'accord et les médias sont vérifiés, rien n'est publié."}
        </p>
      )}

      {etat.regle && etat.aRelier > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-info-50 px-3 py-2.5 text-[13px]">
          <p className="min-w-0 flex-1">
            <span className="font-bold">
              {etat.aRelier > 1 ? `${etat.aRelier} canaux sont encore à la main.` : "1 canal est encore à la main."}
            </span>{" "}
            Un seul accord sur l’écran de Meta relie tous ceux dont la page ou le compte Instagram porte le même nom.
            Les autres ne sont pas touchés, et chaque canal relié commence « à l’essai ».
          </p>
          <a href="https://planner.makeyourcom.ch/api/meta/connexion?tous=1" className={cn(buttonVariants({ size: "sm" }))}>
            <Link2 aria-hidden /> Tout relier
          </a>
        </div>
      )}

      {etat.bilan && <DernierBilan bilan={etat.bilan} />}

      {etat.canaux.length === 0 ? (
        <p className={CLASSE_AIDE}>
          Aucune page Facebook ni compte Instagram pour l’instant. Ajoute le canal dans la fiche du client, puis
          reviens ici pour le connecter.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {etat.canaux.map((canal) => (
            <li key={canal.id} className="rounded-[10px] bg-navy-50/60 px-3 py-2.5 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 break-words">
                    <span className="font-bold">{canal.libelle}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {canal.reseau === "INSTAGRAM" ? "Instagram" : "Facebook"} · {canal.marqueNom}
                    </span>
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${CLASSE_STATUT[canal.statut]}`}>
                    {canal.connecte ? TEXTE_STATUT[canal.statut] : canal.parFenetre ? "Par une fenêtre" : "À la main"}
                  </span>
                  {canal.connecte && canal.aBlanc && (
                    <span className="rounded-full bg-info-50 px-2 py-0.5 text-[11px] font-bold text-info-700">
                      Essai sans publier
                    </span>
                  )}
                </span>
                <span className="flex flex-wrap gap-2">
                  {(!canal.connecte || canal.statut === "A_RECONNECTER") &&
                    (etat.regle ? (
                      <a
                        href={`https://planner.makeyourcom.ch/api/meta/connexion?canal=${encodeURIComponent(canal.id)}`}
                        className={cn(buttonVariants({ variant: canal.connecte ? "default" : "outline", size: "sm" }))}
                      >
                        <Link2 aria-hidden /> {canal.connecte ? "Reconnecter" : "Connecter"}
                      </a>
                    ) : (
                      <Button type="button" size="sm" variant="outline" disabled title="Le réglage Meta reste à faire (voir ci-dessus).">
                        <Link2 aria-hidden /> Connecter
                      </Button>
                    ))}
                  {canal.connecte && canal.statut === "CONNECTE" && etat.regle && (
                    <a
                      href={`https://planner.makeyourcom.ch/api/meta/connexion?canal=${encodeURIComponent(canal.id)}`}
                      className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}
                      title="Redonne l'accord sur l'écran de Meta, sans rien changer aux réglages du canal."
                    >
                      <RefreshCw aria-hidden /> Renouveler l’accord
                    </a>
                  )}
                  {canal.connecte && (
                    <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={() => deconnecter(canal.id, canal.libelle)}>
                      <Unlink aria-hidden /> Déconnecter
                    </Button>
                  )}
                </span>
              </div>
              {canal.connecte && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {canal.reseau === "INSTAGRAM" ? "Compte" : "Page"} « {canal.nomCompte} »
                  {canal.connecteLe ? ` · connexion ${formatRelatif(canal.connecteLe)}` : ""}
                  {canal.commentaires ? "" : " · premier commentaire à ajouter à la main"}
                </p>
              )}
              {!canal.connecte && canal.parFenetre && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Ce canal publie aujourd’hui par une fenêtre connectée. Le connecter ici le fera passer par Meta.
                </p>
              )}
              {canal.statut === "A_RECONNECTER" && (
                <p className="mt-1 text-xs font-bold text-gold-700">
                  {canal.erreur ?? "L'accord Meta n'est plus valable : reconnecte ce compte."}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className={CLASSE_AIDE}>
        Sur l’écran de Meta, coche le portefeuille, les pages et les comptes Instagram à relier. Le Planner relie un
        canal à la page de même nom, ou au compte Instagram de même nom d’utilisateur ; si rien ne correspond, rien
        n’est enregistré. Instagram demande un compte professionnel relié à une page, et des images en JPEG. La story
        Facebook reste à publier à la main.
      </p>
    </CarteSection>
  );
}
