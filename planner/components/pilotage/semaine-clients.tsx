/**
 * Les clients en cours sur l'accueil (contrat, section 42). Deux lectures des
 * mêmes lignes : l'état de chaque client pour le dirigeant, la semaine à
 * remplir pour la community manager. Composants serveur.
 */
import { Bot, Building2, CalendarDays, CircleCheck, CircleX, MessageSquareWarning, PlugZap, Plus, CalendarOff, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { CarteSection } from "@planner/components/commun/carte-section";
import { PastillesReseaux } from "@planner/components/commun/pastille-reseau";
import { formatNombre, pluriel } from "@planner/lib/format";
import { LIEN_CLIENTS, LIEN_NOUVELLE_PUBLICATION, lienClient, lienPublications } from "@planner/lib/pilotage/liens";
import { aLArret, type JourClient, type LigneClient, type SemaineClients } from "@planner/lib/pilotage/semaine-clients";
import { dateDeCle } from "@planner/lib/statistiques/calcul";
import { cn } from "@planner/lib/utils";

const LIEN = "rounded-[10px] outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100";
const ENTETE = "px-2 py-2 text-left text-xs font-bold text-muted-foreground";

const jourCourt = new Intl.DateTimeFormat("fr-CH", { weekday: "short", day: "numeric", timeZone: "UTC" });
const jourMois = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "UTC" });
const jourLong = new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

function Client({ marque }: { marque: LigneClient["marque"] }) {
  return (
    <Link href={lienClient(marque.id)} className={cn(LIEN, "flex min-h-11 min-w-0 items-center gap-2.5 text-sm font-extrabold text-foreground")}>
      <AvatarMarque marque={marque} taille={32} />
      <span className="min-w-0 break-words">{marque.nom}</span>
    </Link>
  );
}

function Autres({ autres }: { autres: number }) {
  if (autres === 0) return null;
  return (
    <p className="text-xs font-semibold text-muted-foreground">
      {autres > 1 ? `${formatNombre(autres)} autres clients n'ont` : "1 autre client n'a"} pas de publication connue sur 30 jours.{" "}
      <Link href={LIEN_CLIENTS} className={cn(LIEN, "font-bold text-info-700")}>
        Voir tous les clients
      </Link>
    </p>
  );
}

// ───────────────────────── Dirigeant ─────────────────────────

function etats(l: LigneClient): { texte: string; href: string; icone: LucideIcon; classe: string }[] {
  const liste = [];
  if (l.echecs > 0) {
    liste.push({ texte: pluriel(l.echecs, "échec"), href: lienPublications({ etats: ["echec", "partielle"], marqueId: l.marque.id }), icone: CircleX, classe: "bg-alert-50 text-alert-700" });
  }
  if (l.retours > 0) {
    liste.push({ texte: pluriel(l.retours, "retour client", "retours client"), href: "#retours-clients", icone: MessageSquareWarning, classe: "bg-gold-50 text-gold-700" });
  }
  if (l.agentArrete) {
    liste.push({ texte: "L'agent ne publie plus seul", href: `${lienClient(l.marque.id)}?onglet=propositions`, icone: Bot, classe: "bg-gold-50 text-gold-700" });
  }
  if (aLArret(l)) {
    liste.push({ texte: "Aucune parution vue en 7 jours", href: lienClient(l.marque.id), icone: CalendarOff, classe: "bg-gold-50 text-gold-700" });
  }
  if (l.aReconnecter > 0) {
    liste.push({ texte: `${pluriel(l.aReconnecter, "compte")} à reconnecter`, href: `${lienClient(l.marque.id)}?onglet=canaux`, icone: PlugZap, classe: "bg-gold-50 text-gold-700" });
  }
  return liste;
}

/** Accueil du dirigeant : où en est chaque client, les problèmes d'abord. */
export function EtatDesClients({ semaine }: { semaine: SemaineClients }) {
  return (
    <CarteSection id="clients-en-cours" titre="Où en est chaque client" icone={Building2} teinte="bleu" description="Ce qui demande un geste passe devant. Les jours publiés comptent aussi ce qui sort sans le Planner sur Facebook, Instagram et YouTube.">
      {semaine.lignes.length > 0 && (
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className={ENTETE}>Client</th>
                <th scope="col" className={ENTETE}>État</th>
                <th scope="col" className={cn(ENTETE, "text-right")}>Jours publiés sur 7</th>
                <th scope="col" className={cn(ENTETE, "text-right")}>Prévues dans le Planner</th>
                <th scope="col" className={cn(ENTETE, "text-right")}>{semaine.abonnesDepuis ? `Abonnés depuis le ${jourMois.format(dateDeCle(semaine.abonnesDepuis))}` : "Abonnés"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {semaine.lignes.map((l) => {
                const liste = etats(l);
                return (
                  <tr key={l.marque.id}>
                    <th scope="row" className="px-2 py-1.5 text-left font-normal"><Client marque={l.marque} /></th>
                    <td className="px-2 py-1.5">
                      <span className="flex flex-wrap gap-1.5">
                        {liste.map(({ texte, href, icone: Icone, classe }) => (
                          <Link key={texte} href={href} className={cn("inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold whitespace-nowrap outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100", classe)}>
                            <Icone aria-hidden="true" className="size-3.5" />
                            {texte}
                          </Link>
                        ))}
                        {liste.length === 0 && l.joursPublies === null && l.aVenir === 0 && (
                          <span className="inline-flex min-h-8 items-center text-xs font-bold text-muted-foreground">Pas de relevé récent</span>
                        )}
                        {liste.length === 0 && (l.joursPublies !== null || l.aVenir > 0) && (
                          <span className="inline-flex min-h-8 items-center gap-1.5 text-xs font-bold text-win-700">
                            <CircleCheck aria-hidden="true" className="size-3.5" />
                            Rien à signaler
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-right font-bold tabular-nums">{l.joursPublies === null ? <span title="Pas encore mesuré">—</span> : formatNombre(l.joursPublies)}</td>
                    <td className="px-2 py-1.5 text-right font-bold tabular-nums">{formatNombre(l.aVenir)}</td>
                    <td className="px-2 py-1.5 text-right font-bold tabular-nums">
                      {l.abonnes === null ? <span title="Pas encore mesuré">—</span> : `${l.abonnes > 0 ? "+" : ""}${formatNombre(l.abonnes)}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Autres autres={semaine.autres} />
    </CarteSection>
  );
}

// ───────────────────────── Community manager ─────────────────────────

function Case({ marque, jour }: { marque: LigneClient["marque"]; jour: JourClient }) {
  const quand = jourLong.format(dateDeCle(jour.jour));
  if (jour.publications === 0) {
    return (
      <Link
        href={`${LIEN_NOUVELLE_PUBLICATION}?${new URLSearchParams({ marque: marque.id, date: jour.jour })}`}
        aria-label={`${marque.nom}, ${quand} : rien de prévu, préparer une publication`}
        className="flex min-h-12 items-center justify-center rounded-[10px] border border-dashed border-border text-muted-foreground outline-none transition-colors hover:border-navy-100 hover:bg-navy-50 hover:text-foreground focus-visible:ring-4 focus-visible:ring-navy-100"
      >
        <Plus aria-hidden="true" className="size-4" />
      </Link>
    );
  }
  return (
    <Link
      href={`${lienClient(marque.id)}?onglet=calendrier&semaine=${jour.jour}`}
      aria-label={`${marque.nom}, ${quand} : ${pluriel(jour.publications, "publication")}${jour.echec ? ", dont un échec" : ""}`}
      className={cn(
        "flex min-h-12 flex-col items-center justify-center gap-1 rounded-[10px] px-1 py-1.5 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100",
        jour.echec ? "bg-alert-50 text-alert-700" : "bg-navy-50 text-foreground",
      )}
    >
      <span className="text-sm leading-none font-extrabold tabular-nums">{jour.publications}</span>
      <PastillesReseaux reseaux={jour.reseaux} taille="sm" max={2} />
    </Link>
  );
}

/** Accueil de la community manager : sa semaine, client par client, et les jours à remplir. */
export function SemaineARemplir({ semaine }: { semaine: SemaineClients }) {
  const vides = semaine.lignes.filter((l) => l.aVenir === 0).length;
  return (
    <CarteSection
      id="ma-semaine"
      titre="Ta semaine"
      icone={CalendarDays}
      teinte="bleu"
      description={
        vides > 0
          ? `${pluriel(vides, "client")} sans rien de prévu dans le Planner. Un clic sur un jour vide prépare une publication.`
          : "Un clic sur un jour vide prépare une publication."
      }
    >
      {semaine.lignes.length > 0 && (
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[760px] table-fixed border-separate border-spacing-x-1 border-spacing-y-1 text-sm">
            <thead>
              <tr>
                <th scope="col" className={cn(ENTETE, "w-[200px]")}>Client</th>
                {semaine.jours.map((jour, i) => (
                  <th key={jour} scope="col" className={cn(ENTETE, "text-center", i === 0 && "text-foreground")}>
                    {i === 0 ? "Aujourd'hui" : jourCourt.format(dateDeCle(jour))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {semaine.lignes.map((l) => (
                <tr key={l.marque.id}>
                  <th scope="row" className="px-2 text-left font-normal"><Client marque={l.marque} /></th>
                  {l.jours.map((jour) => (
                    <td key={jour.jour}><Case marque={l.marque} jour={jour} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Autres autres={semaine.autres} />
    </CarteSection>
  );
}
