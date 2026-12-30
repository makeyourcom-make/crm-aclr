/**
 * Blocs du tableau de bord de l'équipe. Composants serveur : ils reçoivent les
 * lignes déjà lues par `chargerTableauDeBord` (lib/pilotage) et ne font que
 * les afficher. Chaque ligne mène à la publication ou au client concerné.
 */
import {
  AlarmClock,
  CalendarClock,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  CircleX,
  Hand,
  Hourglass,
  MessageSquareWarning,
  PlugZap,
  Send,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { BadgeStatut } from "@planner/components/commun/badge-statut";
import { CarteSection } from "@planner/components/commun/carte-section";
import { PastilleReseau, PastillesReseaux } from "@planner/components/commun/pastille-reseau";
import type { Teinte } from "@planner/components/commun/teintes";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { formatHeure, formatRelatif, pluriel } from "@planner/lib/format";
import {
  LIEN_CALENDRIER,
  lienClient,
  lienPublication,
  lienPublications,
} from "@planner/lib/pilotage/liens";
import { separerExemples } from "@planner/lib/exemples/regles";
import { cleJour, mentionFuseau, quandCourt, titreJour } from "@planner/lib/pilotage/textes";
import type {
  GroupeCanaux,
  JourAgenda,
  LigneAttente,
  LigneEchec,
  LigneManuelle,
  LignePublication,
  LigneRetard,
  ListeCoupee,
  TableauDeBord,
} from "@planner/lib/pilotage/types";
import type { EtatCombine } from "@planner/lib/publications/etat";
import type { LigneRetour } from "@planner/lib/retours-client";
import { cn } from "@planner/lib/utils";

const CLASSE_LIGNE =
  "group -mx-2 flex min-h-12 items-start gap-3 rounded-[12px] px-2 py-2.5 outline-none transition-colors hover:bg-navy-50 focus-visible:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100";

const CLASSE_LIEN_BLOC =
  "inline-flex min-h-10 items-center gap-1 rounded-[10px] px-2 text-[13px] font-bold text-info-700 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100";

/** Une durée « il y a… » n'a de sens que pour un instant passé. */
function estPasse(instant: string | null, maintenant: Date): instant is string {
  if (!instant) return false;
  const t = new Date(instant).getTime();
  return Number.isFinite(t) && t <= maintenant.getTime();
}

// ───────────────────────── Tuiles ─────────────────────────

/**
 * Les chiffres du jour ; chaque tuile ouvre la liste des publications, filtrée.
 * Les tuiles de validation ne paraissent que si quelque chose y attend : la
 * plupart des clients ne valident pas (contrat, section 40).
 */
export function TuilesResume({ tableau }: { tableau: TableauDeBord }) {
  const c = tableau.compteurs;
  const tuiles: {
    libelle: string;
    valeur: number;
    detail: string;
    teinte: Teinte;
    icone: LucideIcon;
    etats: EtatCombine[];
    toujours?: boolean;
  }[] = [
    {
      libelle: "En retard",
      valeur: c.validationsEnRetard,
      detail:
        tableau.nbBientotEnRetard > 0
          ? `sans validation, et ${tableau.nbBientotEnRetard} à moins de 24 heures`
          : "heure passée sans validation",
      teinte: "rouge",
      icone: AlarmClock,
      etats: ["validation_en_retard"],
    },
    {
      libelle: "Échecs",
      valeur: c.echecs,
      detail: "en échec ou publiées en partie",
      teinte: "rouge",
      icone: CircleX,
      etats: ["echec", "partielle"],
      toujours: true,
    },
    {
      libelle: "À corriger",
      valeur: c.modifsDemandees,
      detail: "modification demandée par le client",
      teinte: "violet",
      icone: MessageSquareWarning,
      etats: ["modifs_demandees"],
    },
    {
      libelle: "À envoyer",
      valeur: c.aEnvoyer,
      detail: "en validation, au client",
      teinte: "or",
      icone: Send,
      etats: ["a_envoyer"],
    },
    {
      libelle: "En attente",
      valeur: c.enAttente,
      detail: "le client n'a pas encore répondu",
      teinte: "bleu",
      icone: Hourglass,
      etats: ["en_attente"],
    },
    {
      libelle: "Prêtes à partir",
      valeur: c.semaineAVenir,
      detail: "dans les 7 prochains jours",
      teinte: "vert",
      icone: CalendarClock,
      etats: ["approuvee", "programmee"],
      toujours: true,
    },
  ];
  const visibles = tuiles.filter((t) => t.toujours || t.valeur > 0);
  return (
    <ul aria-label="Résumé" className="grid grid-cols-2 gap-3 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {visibles.map((tuile) => (
        <li key={tuile.libelle} className="flex min-w-0">
          <TuileStat
            libelle={tuile.libelle}
            valeur={tuile.valeur}
            detail={tuile.detail}
            teinte={tuile.teinte}
            icone={tuile.icone}
            href={lienPublications({ etats: tuile.etats })}
            className="w-full"
          />
        </li>
      ))}
    </ul>
  );
}

// ───────────────────────── Lignes ─────────────────────────

function LigneLien({
  href,
  ligne,
  quand,
  info,
  teinteInfo = "neutre",
  children,
}: {
  href: string;
  ligne: Pick<LignePublication, "nom" | "marque"> & { reseaux?: LignePublication["reseaux"] };
  /** Date déjà mise en forme dans le fuseau de la marque. */
  quand: string;
  /** Troisième ligne : ce qui explique la présence de la publication dans ce bloc. */
  info?: ReactNode;
  teinteInfo?: "neutre" | "rouge" | "or";
  children?: ReactNode;
}) {
  return (
    <li>
      <Link href={href} className={CLASSE_LIGNE}>
        <AvatarMarque marque={ligne.marque} taille={36} className="mt-0.5" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm leading-snug font-extrabold text-foreground">
            {ligne.nom}
          </span>
          <span className="text-xs leading-snug font-semibold break-words text-muted-foreground">
            {ligne.marque.nom} · {quand}
          </span>
          {info && (
            <span
              className={cn(
                "text-xs leading-snug font-bold",
                teinteInfo === "rouge" && "text-alert-700",
                teinteInfo === "or" && "text-gold-700",
                teinteInfo === "neutre" && "text-muted-foreground",
              )}
            >
              {info}
            </span>
          )}
          {children}
        </span>
        {ligne.reseaux && ligne.reseaux.length > 0 && (
          <PastillesReseaux
            reseaux={ligne.reseaux}
            taille="sm"
            max={4}
            className="mt-1 hidden shrink-0 sm:flex"
          />
        )}
        <ChevronRight
          aria-hidden="true"
          className="mt-2.5 size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
        />
      </Link>
    </li>
  );
}

function Liste({ children, libelle }: { children: ReactNode; libelle: string }) {
  return (
    <ul aria-label={libelle} className="flex flex-col divide-y divide-border/70">
      {children}
    </ul>
  );
}

function LienToutVoir({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={CLASSE_LIEN_BLOC}>
      {children}
      <ChevronRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
}

function PiedListe({ liste, href }: { liste: ListeCoupee<unknown>; href: string }) {
  if (!liste.plus) return null;
  return (
    <p className="mt-2 border-t border-border/70 pt-2">
      <LienToutVoir href={href}>Il y en a d&apos;autres : tout voir</LienToutVoir>
    </p>
  );
}

// ───────────────────────── Validation en retard ─────────────────────────

export function BlocRetards({
  retards,
  maintenant,
}: {
  retards: ListeCoupee<LigneRetard>;
  maintenant: Date;
}) {
  if (retards.lignes.length === 0) return null;
  const nbRetard = retards.lignes.filter((l) => l.enRetard).length;
  return (
    <CarteSection
      id="validation-en-retard"
      titre="Validation en retard"
      icone={AlarmClock}
      teinte="rouge"
      description={
        nbRetard > 0
          ? "L'heure est passée sans accord du client : rien n'est parti. Relance le client, ou approuve toi-même si tu as son accord."
          : "Ces publications partent dans moins de 24 heures et le client n'a pas encore donné son accord."
      }
    >
      <Liste libelle="Validations en retard">
        {retards.lignes.map((ligne) => (
          <LigneLien
            key={ligne.id}
            href={lienPublication(ligne.id)}
            ligne={ligne}
            quand={`prévue ${quandCourt(ligne.dateProgrammee, ligne.fuseau, maintenant)}`}
            teinteInfo={ligne.enRetard ? "rouge" : "or"}
            info={
              ligne.enRetard
                ? "En retard : elle n'a pas été publiée"
                : "Bientôt l'heure : pas encore approuvée"
            }
          />
        ))}
      </Liste>
      <PiedListe liste={retards} href={lienPublications({ etats: ["validation_en_retard"] })} />
    </CarteSection>
  );
}

// ───────────────────────── Échecs ─────────────────────────

export function BlocEchecs({
  echecs,
  maintenant,
}: {
  echecs: ListeCoupee<LigneEchec>;
  maintenant: Date;
}) {
  if (echecs.lignes.length === 0) return null;
  return (
    <CarteSection
      id="echecs"
      titre="Échecs à traiter"
      icone={CircleX}
      teinte="rouge"
      description="Ouvre la publication pour relancer l'envoi, l'abandonner ou la copier pour la corriger."
    >
      <Liste libelle="Échecs à traiter">
        {echecs.lignes.map((ligne) => (
          <LigneLien
            key={ligne.id}
            href={lienPublication(ligne.id)}
            ligne={{ nom: ligne.nom, marque: ligne.marque }}
            quand={quandCourt(ligne.dateProgrammee, ligne.fuseau, maintenant)}
            info={
              ligne.nbPubliees > 0
                ? `Publiée sur ${pluriel(ligne.nbPubliees, "canal", "canaux")}, en échec sur ${pluriel(ligne.echecs.length, "autre", "autres")}`
                : undefined
            }
            teinteInfo="or"
          >
            <span className="mt-1.5 flex flex-col gap-1.5">
              {ligne.echecs.length === 0 && (
                <span className="text-[13px] leading-relaxed text-foreground">
                  Ouvre la publication pour voir ce qui a bloqué.
                </span>
              )}
              {ligne.echecs.map((echec) => (
                <span
                  key={echec.cibleId}
                  className="flex items-start gap-2 rounded-[10px] bg-alert-50 px-2.5 py-2 text-[13px] leading-relaxed text-foreground"
                >
                  <PastilleReseau reseau={echec.reseau} taille="sm" className="mt-0.5" />
                  <span className="min-w-0 break-words">
                    <span className="font-extrabold">{echec.canal}</span>
                    {" : "}
                    {echec.raison}
                  </span>
                </span>
              ))}
            </span>
          </LigneLien>
        ))}
      </Liste>
      <PiedListe liste={echecs} href={lienPublications({ etats: ["echec", "partielle"] })} />
    </CarteSection>
  );
}

// ───────────────────────── Retours des clients ─────────────────────────

const SUITES_RETOUR = {
  a_valider: "Correction proposée, à valider",
  a_la_main: "À corriger à la main",
  question: "Question au client, à envoyer",
  attend_client: "En attente de sa réponse",
} as const;

export function BlocRetours({ retours, maintenant }: { retours: LigneRetour[]; maintenant: Date }) {
  if (retours.length === 0) return null;
  return (
    <CarteSection
      id="retours-clients"
      titre="Retours clients"
      icone={MessageSquareWarning}
      teinte="violet"
      description="Ce que les clients demandent sur leurs publications, celles qui sortent bientôt d'abord."
    >
      <Liste libelle="Retours clients">
        {retours.map((r) => (
          <LigneLien
            key={r.publicationId}
            href={lienPublication(r.publicationId)}
            ligne={r}
            quand={r.dateProgrammee ? quandCourt(r.dateProgrammee, r.fuseau, maintenant) : "sans date"}
            info={r.proposition ? SUITES_RETOUR[r.proposition] : `Reçu ${formatRelatif(r.depuis)}`}
            teinteInfo={r.proposition === "a_valider" || r.proposition === "question" ? "or" : "neutre"}
          >
            <span className="line-clamp-2 text-[13px] leading-snug break-words text-foreground">
              {r.auteurNom} : {separerExemples(r.texte).texte}
            </span>
          </LigneLien>
        ))}
      </Liste>
    </CarteSection>
  );
}

// ───────────────────────── En validation ─────────────────────────

const BLOCS_ATTENTE = {
  modifs: {
    id: "modifications-demandees",
    titre: "Modifications demandées",
    icone: MessageSquareWarning,
    teinte: "violet",
    description: "Le client attend une correction. Corrige, puis renvoie en validation.",
    etat: "modifs_demandees",
    depuis: (duree: string) => `Demandée ${duree}`,
    sansDuree: "Modification demandée par le client",
  },
  aEnvoyer: {
    id: "a-envoyer-en-validation",
    titre: "À envoyer en validation",
    icone: Send,
    teinte: "or",
    description: "Programmées, mais le client ne les a pas encore reçues.",
    etat: "a_envoyer",
    depuis: (duree: string) => `Créée ${duree}`,
    sansDuree: "Pas encore envoyée au client",
  },
  enAttente: {
    id: "en-attente-du-client",
    titre: "En attente du client",
    icone: Hourglass,
    teinte: "bleu",
    description: "Envoyées au client, sans réponse pour l'instant.",
    etat: "en_attente",
    depuis: (duree: string) => `Envoyée au client ${duree}`,
    sansDuree: "Envoyée au client",
  },
} as const satisfies Record<
  string,
  {
    id: string;
    titre: string;
    icone: LucideIcon;
    teinte: Teinte;
    description: string;
    etat: EtatCombine;
    depuis: (duree: string) => string;
    sansDuree: string;
  }
>;

export function BlocAttente({
  genre,
  liste,
  maintenant,
}: {
  genre: keyof typeof BLOCS_ATTENTE;
  liste: ListeCoupee<LigneAttente>;
  maintenant: Date;
}) {
  if (liste.lignes.length === 0) return null;
  const bloc = BLOCS_ATTENTE[genre];
  return (
    <CarteSection
      id={bloc.id}
      titre={bloc.titre}
      icone={bloc.icone}
      teinte={bloc.teinte}
      description={bloc.description}
    >
      <Liste libelle={bloc.titre}>
        {liste.lignes.map((ligne) => (
          <LigneLien
            key={ligne.id}
            href={lienPublication(ligne.id)}
            ligne={ligne}
            quand={`prévue ${quandCourt(ligne.dateProgrammee, ligne.fuseau, maintenant)}`}
            info={
              estPasse(ligne.depuis, maintenant)
                ? bloc.depuis(formatRelatif(ligne.depuis))
                : bloc.sansDuree
            }
          />
        ))}
      </Liste>
      <PiedListe liste={liste} href={lienPublications({ etats: [bloc.etat] })} />
    </CarteSection>
  );
}

// ───────────────────────── À publier à la main ─────────────────────────

export function BlocManuelles({
  liste,
  maintenant,
}: {
  liste: ListeCoupee<LigneManuelle>;
  maintenant: Date;
}) {
  if (liste.lignes.length === 0) return null;
  return (
    <CarteSection
      id="a-publier-a-la-main"
      titre="À publier à la main"
      icone={Hand}
      teinte="turquoise"
      description="Ces canaux ne se publient pas tout seuls. Publie sur le réseau, puis marque l'envoi comme publié dans la publication."
    >
      <Liste libelle="À publier à la main">
        {liste.lignes.map((ligne) => (
          <LigneLien
            key={ligne.cibleId}
            href={lienPublication(ligne.publicationId)}
            ligne={{ nom: ligne.nom, marque: ligne.marque, reseaux: [ligne.reseau] }}
            quand={`prévue ${quandCourt(ligne.dateProgrammee, ligne.fuseau, maintenant)}`}
            info={
              estPasse(ligne.depuis, maintenant)
                ? `Sur ${ligne.canal} · rappel envoyé ${formatRelatif(ligne.depuis)}`
                : `Sur ${ligne.canal}`
            }
          />
        ))}
      </Liste>
      <PiedListe liste={liste} href={lienPublications({ etats: ["deposee", "en_cours"] })} />
    </CarteSection>
  );
}

// ───────────────────────── Agenda ─────────────────────────

export function BlocAgenda({
  jours,
  plus,
  maintenant,
}: {
  jours: JourAgenda[];
  plus: boolean;
  maintenant: Date;
}) {
  if (jours.length === 0) return null;
  const aujourdhui = cleJour(maintenant, FUSEAU_PAR_DEFAUT);
  return (
    <CarteSection
      id="prochains-jours"
      titre="Les 7 prochains jours"
      icone={CalendarDays}
      teinte="navy"
      description="Tout ce qui est programmé, tous clients confondus."
    >
      <div className="flex flex-col gap-4">
        {jours.map((jour) => (
          <section key={jour.jour} aria-label={titreJour(jour.jour, aujourdhui)}>
            <h3 className="mb-1 flex items-baseline justify-between gap-2 border-b border-border/70 pb-1.5 text-xs font-extrabold tracking-wide text-muted-foreground uppercase">
              <span>{titreJour(jour.jour, aujourdhui)}</span>
              <span className="shrink-0 font-bold whitespace-nowrap normal-case">
                {pluriel(jour.publications.length, "publication")}
              </span>
            </h3>
            <ul className="flex flex-col">
              {jour.publications.map((ligne) => (
                <li key={ligne.id}>
                  <Link
                    href={lienPublication(ligne.id)}
                    className="group -mx-2 flex min-h-11 items-center gap-2.5 rounded-[10px] px-2 py-1.5 outline-none transition-colors hover:bg-navy-50 focus-visible:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100"
                  >
                    <span className="w-11 shrink-0 text-[13px] font-extrabold text-foreground tabular-nums">
                      {formatHeure(ligne.dateProgrammee, ligne.fuseau)}
                    </span>
                    <AvatarMarque marque={ligne.marque} taille={24} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] leading-tight font-bold text-foreground">
                        {ligne.nom}
                      </span>
                      <span className="block truncate text-xs leading-tight font-semibold text-muted-foreground">
                        {ligne.marque.nom}
                        {mentionFuseau(ligne.fuseau)}
                      </span>
                    </span>
                    <BadgeStatut etat={ligne.etat} variante="icone" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-3 border-t border-border/70 pt-2">
        <LienToutVoir href={LIEN_CALENDRIER}>
          {plus ? "La semaine est chargée : voir la suite dans le calendrier" : "Ouvrir le calendrier"}
        </LienToutVoir>
      </p>
    </CarteSection>
  );
}

// ───────────────────────── Canaux à reconnecter ─────────────────────────

export function BlocCanaux({ groupes }: { groupes: GroupeCanaux[] }) {
  if (groupes.length === 0) return null;
  return (
    <CarteSection
      id="canaux-a-reconnecter"
      titre="Canaux à reconnecter"
      icone={PlugZap}
      teinte="or"
      description="Tant qu'un canal n'est pas reconnecté, ses publications risquent d'échouer."
    >
      <ul aria-label="Canaux à reconnecter" className="flex flex-col divide-y divide-border/70">
        {groupes.map((groupe) => (
          <li key={groupe.marque.id}>
            <Link href={lienClient(groupe.marque.id)} className={CLASSE_LIGNE}>
              <AvatarMarque marque={groupe.marque} taille={36} className="mt-0.5" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="truncate text-sm leading-snug font-extrabold text-foreground">
                  {groupe.marque.nom}
                </span>
                {groupe.canaux.map((canal) => (
                  <span key={canal.id} className="flex items-start gap-2 text-[13px] leading-snug">
                    <PastilleReseau reseau={canal.reseau} taille="sm" />
                    <span className="min-w-0 break-words">
                      <span className="font-bold text-foreground">{canal.libelle}</span>
                      {canal.raison && (
                        <span className="text-muted-foreground"> · {canal.raison}</span>
                      )}
                    </span>
                  </span>
                ))}
              </span>
              <ChevronRight
                aria-hidden="true"
                className="mt-2.5 size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
              />
            </Link>
          </li>
        ))}
      </ul>
    </CarteSection>
  );
}

// ───────────────────────── Rien d'urgent ─────────────────────────

export function RienDUrgent() {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-[16px] border border-border bg-card px-4 py-3.5 shadow-[0_1px_2px_rgba(14,25,54,0.04)]"
    >
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-win-50 text-win-700"
      >
        <CircleCheck className="size-[18px]" strokeWidth={2} />
      </span>
      <p className="text-sm leading-snug font-bold text-foreground">
        Rien d&apos;urgent : aucun retour client, aucune validation en retard, aucun échec, rien à publier à la main.
      </p>
    </div>
  );
}
