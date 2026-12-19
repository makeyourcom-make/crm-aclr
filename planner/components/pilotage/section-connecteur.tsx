/**
 * Réglages, section « Claude » : la clé qui laisse Claude entrer dans le
 * Planner, comment le brancher, et ce qu'il peut y faire. Composant serveur ;
 * la clé elle-même (création, copie, suppression) est le composant client
 * passé dans `cle`.
 */
import { ListChecks, Plug, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";

const ETAPES: { titre: string; detail: string }[] = [
  {
    titre: "Crée la clé ci-dessus et copie-la",
    detail: "Elle ne s'affiche qu'une fois. Si tu la perds, remplace-la : l'ancienne s'arrête.",
  },
  {
    titre: "Dans Claude, ouvre Réglages, puis Connecteurs, puis « Ajouter un connecteur personnalisé »",
    detail: "Nom : MYC Planner. Adresse : celle affichée ci-dessus.",
  },
  {
    titre: "Choisis la connexion par clé API",
    detail: "Envoi de la clé : « Authorization: Bearer ». Colle la clé, puis enregistre.",
  },
  {
    titre: "Dans chaque conversation ou projet de client, active « MYC Planner »",
    detail: "Désactive Metricool au même endroit, pour que Claude n'ait plus qu'une seule porte.",
  },
];

const PEUT: string[] = [
  "Voir tes clients, leurs comptes et ce que chaque réseau accepte (formats, limites, options).",
  "Lire le calendrier et le détail d'une publication.",
  "Lire les statistiques d'un client : comptes, site, fiche Google et Google Ads, avec la comparaison d'une période à l'autre.",
  "Ranger dans la médiathèque d'un client une image, une vidéo ou un PDF à partir d'un lien.",
  "Créer une publication complète : texte commun ou par compte, format, titre, options du réseau, premier commentaire, médias dans l'ordre, date.",
  "La programmer, la déplacer, la remettre en brouillon, l'annuler, la copier, l'envoyer en validation au client.",
];

const NE_PEUT_PAS: string[] = [
  "Supprimer une publication, un média, un client ou un compte.",
  "Toucher aux comptes de l'équipe, aux réglages ou aux connexions des réseaux.",
  "Passer outre les règles du Planner : un contrôle bloquant, une validation du client en attente ou un compte « à l'essai » s'appliquent à lui comme à toi.",
];

function Liste({ lignes }: { lignes: string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-foreground">
      {lignes.map((ligne) => (
        <li key={ligne}>{ligne}</li>
      ))}
    </ul>
  );
}

export function CarteConnecteur({ active, cle }: { active: boolean; cle: ReactNode }) {
  return (
    <>
      <CarteSection
        id="cle"
        titre="Connecteur Claude"
        icone={Plug}
        teinte={active ? "vert" : "navy"}
        description={
          active
            ? "Une clé est en place : Claude peut préparer et programmer des publications à ta place."
            : "Aucune clé pour l'instant : Claude n'a aucun accès au Planner."
        }
      >
        {cle}
      </CarteSection>

      <CarteSection
        id="brancher"
        titre="Le brancher dans Claude"
        icone={ListChecks}
        teinte="bleu"
        description="À faire une seule fois. Ensuite, le connecteur est disponible dans toutes tes conversations."
      >
        <ol className="flex flex-col gap-3">
          {ETAPES.map((etape, index) => (
            <li key={etape.titre} className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-navy-50 text-[13px] font-extrabold text-navy-700"
              >
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-foreground">{etape.titre}</p>
                <p className="text-[13px] leading-relaxed text-muted-foreground">{etape.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </CarteSection>

      <CarteSection
        id="droits"
        titre="Ce que Claude peut faire"
        icone={ShieldCheck}
        teinte="navy"
        description="Il agit avec ton compte : l'historique de chaque publication le signale par « (via Claude) »."
      >
        <div className="flex flex-col gap-4">
          <Liste lignes={PEUT} />
          <Encart teinte="bleu" titre="Ce qu'il ne peut pas faire">
            <Liste lignes={NE_PEUT_PAS} />
          </Encart>
        </div>
      </CarteSection>
    </>
  );
}
