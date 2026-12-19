/**
 * Réglages, section « Données » : ce que contient l'outil, en chiffres.
 * Lecture seule. Composant serveur.
 */
import { Building2, Database, Images, Mail, Send, Share2, Users } from "lucide-react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { formatNombre, formatTaille, pluriel } from "@planner/lib/format";
import { LIBELLES_FOURNISSEUR, LIBELLES_STATUT_PUBLICATION } from "@planner/lib/labels";
import type { ChiffresDonnees } from "@planner/lib/pilotage/types";

function Repartition({
  titre,
  lignes,
  total,
  vide,
}: {
  titre: string;
  lignes: { libelle: string; nombre: number }[];
  total: number;
  vide: string;
}) {
  return (
    <section aria-label={titre} className="min-w-0">
      <h3 className="mb-2 text-sm font-extrabold text-foreground">{titre}</h3>
      {lignes.length === 0 ? (
        <p className="text-[13px] font-medium text-muted-foreground">{vide}</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {lignes.map((ligne) => {
            const part = total > 0 ? Math.round((ligne.nombre / total) * 100) : 0;
            return (
              <li key={ligne.libelle}>
                <div className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="min-w-0 font-bold break-words text-foreground">
                    {ligne.libelle}
                  </span>
                  <span className="shrink-0 font-extrabold text-foreground tabular-nums">
                    {formatNombre(ligne.nombre)}
                  </span>
                </div>
                <div aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-navy-100">
                  <div className="h-full rounded-full bg-navy-500" style={{ width: `${part}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function CarteDonnees({ chiffres }: { chiffres: ChiffresDonnees }) {
  const { clients, canaux, publications, medias, comptes, emails } = chiffres;
  return (
    <CarteSection
      id="donnees"
      titre="Données"
      icone={Database}
      teinte="turquoise"
      description="Ce que contient l'outil aujourd'hui. Ces chiffres se lisent, ils ne se modifient pas ici."
    >
      <ul aria-label="Chiffres" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <li className="flex min-w-0">
          <TuileStat
            className="w-full"
            libelle="Clients"
            valeur={clients.actifs}
            icone={Building2}
            teinte="bleu"
            detail={
              clients.archives > 0
                ? `et ${pluriel(clients.archives, "archivé", "archivés")}`
                : "aucun archivé"
            }
          />
        </li>
        <li className="flex min-w-0">
          <TuileStat
            className="w-full"
            libelle="Canaux"
            valeur={canaux.total}
            icone={Share2}
            teinte="violet"
            detail={
              canaux.aReconnecter > 0
                ? `dont ${canaux.aReconnecter} à reconnecter`
                : "aucun à reconnecter"
            }
          />
        </li>
        <li className="flex min-w-0">
          <TuileStat
            className="w-full"
            libelle="Publications"
            valeur={publications.total}
            icone={Send}
            teinte="coral"
            detail="tous états confondus"
          />
        </li>
        <li className="flex min-w-0">
          <TuileStat
            className="w-full"
            libelle="Médias"
            valeur={medias.total}
            icone={Images}
            teinte="turquoise"
            detail={medias.total > 0 ? `${formatTaille(medias.tailleOctets)} au total` : "aucun fichier"}
          />
        </li>
        <li className="flex min-w-0">
          <TuileStat
            className="w-full"
            libelle="Comptes actifs"
            valeur={comptes.equipe + comptes.contacts}
            icone={Users}
            teinte="navy"
            detail={`${comptes.equipe} dans l'équipe, ${pluriel(comptes.contacts, "contact client", "contacts clients")}`}
          />
        </li>
        <li className="flex min-w-0">
          <TuileStat
            className="w-full"
            libelle="E-mails au journal"
            valeur={emails}
            icone={Mail}
            teinte="or"
            detail="envoyés ou simulés"
          />
        </li>
      </ul>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Repartition
          titre="Canaux par moteur de publication"
          total={canaux.total}
          vide="Aucun canal pour l'instant."
          lignes={canaux.parMoteur.map((g) => ({
            libelle: LIBELLES_FOURNISSEUR[g.fournisseur],
            nombre: g.nombre,
          }))}
        />
        <Repartition
          titre="Publications par état d'envoi"
          total={publications.total}
          vide="Aucune publication pour l'instant."
          lignes={publications.parStatut.map((g) => ({
            libelle: LIBELLES_STATUT_PUBLICATION[g.statut],
            nombre: g.nombre,
          }))}
        />
      </div>
    </CarteSection>
  );
}
