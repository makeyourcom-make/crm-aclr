/**
 * Règles de la fiche entreprise : ce qui s'affiche dans la ligne « coup d'œil »
 * et dans « À faire maintenant » d'un client. Fonctions pures, sans requête.
 */
import type { ActivityStatut, ActivityType, ClientInvoiceStatut, ContractStatut, ProspectStatut } from "@prisma/client";

import { calendarDaysAgo, fmtDate, fmtDayMonth, fmtTime, relativeDayLabel } from "../components/prospects/zurich-format";
import { formatMoney } from "./format";

/** Une facture, un contrat, un échange : juste ce que ces règles lisent. */
export interface FactureResume {
  numero: string;
  statut: ClientInvoiceStatut;
  total: number;
  devise: string;
  dateEcheance: Date;
}
export interface ContratResume {
  numero: string;
  statut: ContractStatut;
  montantMensuel: number;
  valeurAn1: number;
  devise: string;
  dateDebut: Date;
  /** Prochain renouvellement (null : reconduction automatique ou sans suite). */
  renouvellement: Date | null;
}
export interface EchangeResume {
  type: ActivityType;
  statut: ActivityStatut;
  date: Date;
  qui: string | null;
}
export interface TacheResume {
  titre: string;
  /** AAAA-MM-JJ, null : sans date. */
  date: string | null;
  retard: boolean;
  fait: boolean;
  demande: boolean;
}

export type Point = "vert" | "rouge" | "orange" | "violet";
export interface CaseResume {
  libelle: string;
  valeur: string;
  detail: string;
  /** Bloc de la fiche vers lequel mène la case. */
  ancre: string;
  point?: Point;
}

const TYPES: Record<ActivityType, string> = {
  APPEL_SORTANT: "Appel",
  APPEL_ENTRANT: "Appel reçu",
  EMAIL_ENVOYE: "E-mail envoyé",
  EMAIL_RECU: "E-mail reçu",
  RDV_PHYSIQUE: "Rendez-vous",
  RDV_VISIO: "Rendez-vous en visio",
  RDV_TELEPHONIQUE: "Rendez-vous téléphonique",
  SMS: "SMS",
  LINKEDIN: "LinkedIn",
  NOTE: "Note",
};

const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** Un contrat en cours fait de l'entreprise un client, même si son statut n'a pas suivi. */
export function estClient(statut: ProspectStatut, contrats: { statut: ContractStatut }[]): boolean {
  return statut === "SIGNE" || contrats.some((c) => c.statut === "ACTIF" || c.statut === "SUSPENDU");
}

/** Contrat terminé : rangé derrière « anciens contrats ». */
export function estAncienContrat(statut: ContractStatut): boolean {
  return statut === "EXPIRE" || statut === "RESILIE";
}

/** Le nom du contact, sans répéter le prénom quand il est aussi dans le champ « Nom ». */
export function nomContact(prenom: string | null, nom: string | null): string {
  const p = (prenom ?? "").trim();
  const n = (nom ?? "").trim();
  if (p && `${n.toLowerCase()} `.startsWith(`${p.toLowerCase()} `)) return n;
  return [p, n].filter(Boolean).join(" ");
}

export function estAEncaisser(statut: ClientInvoiceStatut): boolean {
  return statut === "ENVOYEE" || statut === "EN_RETARD";
}

/** En retard dès le lendemain de l'échéance (le passage automatique se fait la nuit). */
export function estEnRetard(f: Pick<FactureResume, "statut" | "dateEcheance">, nowMs: number): boolean {
  return f.statut === "EN_RETARD" || (f.statut === "ENVOYEE" && (calendarDaysAgo(f.dateEcheance, nowMs) ?? 0) > 0);
}

/** Total par monnaie : « CHF 529.90 » ou « CHF 500.00 + EUR 20.00 ». */
export function totalParDevise(lignes: { montant: number; devise: string }[]): string {
  const totaux = new Map<string, number>();
  for (const l of lignes) totaux.set(l.devise, (totaux.get(l.devise) ?? 0) + l.montant);
  return [...totaux].map(([devise, n]) => formatMoney(n, devise)).join(" + ");
}

function caseContrats(contrats: ContratResume[], nowMs: number): CaseResume {
  const actifs = contrats.filter((c) => c.statut === "ACTIF");
  const base = { libelle: actifs.length > 1 ? "Contrats" : "Contrat", ancre: "contrats" };
  if (actifs.length === 0) {
    const suspendu = contrats.some((c) => c.statut === "SUSPENDU");
    const attente = contrats.some((c) => !estAncienContrat(c.statut));
    return {
      ...base,
      valeur: suspendu ? "Suspendu" : "Aucun actif",
      detail: suspendu ? "À reprendre ou à clore" : attente ? "Un contrat à finaliser" : "Pas de contrat en cours",
      point: "orange",
    };
  }
  const mensuels = actifs.filter((c) => c.montantMensuel > 0);
  const valeur =
    mensuels.length > 0
      ? `${totalParDevise(mensuels.map((c) => ({ montant: c.montantMensuel, devise: c.devise })))} / mois`
      : totalParDevise(actifs.map((c) => ({ montant: c.valeurAn1, devise: c.devise })));
  const seul = actifs.length === 1 ? actifs[0] : null;
  const detail = !seul
    ? `${actifs.length} contrats actifs`
    : seul.dateDebut.getTime() > nowMs
      ? `Actif, démarre le ${fmtDate(seul.dateDebut)}`
      : `Actif depuis le ${fmtDate(seul.dateDebut)}`;
  return { ...base, valeur, detail, point: "vert" };
}

function caseFactures(factures: FactureResume[], nowMs: number): CaseResume {
  const base = { libelle: "Factures", ancre: "factures" };
  const retard = factures.filter((f) => estEnRetard(f, nowMs));
  const total = (l: FactureResume[]) => totalParDevise(l.map((f) => ({ montant: f.total, devise: f.devise })));
  if (retard.length > 0) {
    return {
      ...base,
      valeur: `${retard.length} en retard`,
      detail: `${total(retard)} depuis ${pluriel(joursDeRetard(retard, nowMs), "jour")}`,
      point: "rouge",
    };
  }
  const ouvertes = factures.filter((f) => estAEncaisser(f.statut));
  if (ouvertes.length > 0) return { ...base, valeur: `${ouvertes.length} à encaisser`, detail: total(ouvertes) };
  if (factures.some((f) => f.statut === "PAYEE")) return { ...base, valeur: "À jour", detail: "Tout est payé", point: "vert" };
  return { ...base, valeur: "Aucune", detail: "Rien à encaisser" };
}

function joursDeRetard(retard: FactureResume[], nowMs: number): number {
  return Math.max(...retard.map((f) => calendarDaysAgo(f.dateEcheance, nowMs) ?? 0));
}

/** La prochaine date qui compte : rendez-vous ou rappel, facture, début ou renouvellement de contrat. */
function caseProchaine(
  d: { contrats: ContratResume[]; factures: FactureResume[]; echanges: EchangeResume[] },
  nowMs: number,
): CaseResume {
  const dates: { date: Date; quoi: string; ancre: string; heure?: boolean }[] = [];
  for (const e of d.echanges) {
    if (e.statut === "PLANIFIE" && e.date.getTime() > nowMs) dates.push({ date: e.date, quoi: TYPES[e.type], ancre: "historique", heure: true });
  }
  for (const f of d.factures) {
    if (f.statut === "ENVOYEE" && !estEnRetard(f, nowMs)) dates.push({ date: f.dateEcheance, quoi: "Échéance de facture", ancre: "factures" });
  }
  for (const c of d.contrats) {
    if (c.statut !== "ACTIF") continue;
    if (c.dateDebut.getTime() > nowMs) dates.push({ date: c.dateDebut, quoi: "Début du contrat", ancre: "contrats" });
    if (c.renouvellement) dates.push({ date: c.renouvellement, quoi: "Renouvellement du contrat", ancre: "contrats" });
  }
  const p = dates.sort((a, b) => a.date.getTime() - b.date.getTime())[0];
  if (!p) return { libelle: "Prochaine date", valeur: "Aucune", detail: "Rien de prévu", ancre: "historique" };
  const jours = -(calendarDaysAgo(p.date, nowMs) ?? 0);
  return {
    libelle: "Prochaine date",
    valeur: fmtDate(p.date),
    detail: [p.quoi, p.heure && `à ${fmtTime(p.date)}`, jours <= 60 && relativeDayLabel(p.date, nowMs)].filter(Boolean).join(", "),
    ancre: p.ancre,
  };
}

/** Dernier vrai échange : ni une note, ni un rendez-vous manqué, annulé ou à venir. */
function caseDernier(echanges: EchangeResume[], nowMs: number): CaseResume {
  const e = echanges
    .filter((x) => x.type !== "NOTE" && (x.statut === "FAIT" || x.statut === "EN_COURS") && x.date.getTime() <= nowMs)
    .sort((a, b) => b.date.getTime() - a.date.getTime())[0];
  const base = { libelle: "Dernier échange", ancre: "historique" };
  if (!e) return { ...base, valeur: "Aucun", detail: "Pas encore d'échange noté" };
  return {
    ...base,
    valeur: majuscule(relativeDayLabel(e.date, nowMs)),
    detail: [TYPES[e.type], e.qui?.split(" ")[0]].filter(Boolean).join(", "),
  };
}

export interface FicheClient {
  contrats: ContratResume[];
  factures: FactureResume[];
  echanges: EchangeResume[];
  taches: TacheResume[];
  /** Ce qu'il reste à mettre en place pour un nouveau client (« relie sa production »...). */
  installation: { production: boolean; espace: boolean };
}

const JOURS_INSTALLATION = 90;

/** Un nouveau client a sa production et son espace à ouvrir ; on ne le répète pas pour un ancien. */
export function installationAFaire(
  contrats: Pick<ContratResume, "statut" | "dateDebut">[],
  deja: { production: boolean; espace: boolean },
  nowMs: number,
): { production: boolean; espace: boolean } {
  const actifs = contrats.filter((c) => c.statut === "ACTIF");
  const nouveau = actifs.length > 0 && actifs.every((c) => nowMs - c.dateDebut.getTime() < JOURS_INSTALLATION * 86_400_000);
  return { production: nouveau && !deja.production, espace: nouveau && !deja.espace };
}

function caseAFaire(d: FicheClient): CaseResume {
  const ouvertes = d.taches.filter((t) => !t.fait);
  const pas = [d.installation.production && "production", d.installation.espace && "espace client"].filter(Boolean) as string[];
  const n = ouvertes.length + pas.length;
  const base = { libelle: "À faire", ancre: "production" };
  if (n === 0) return { ...base, valeur: "Rien", detail: "Tout est à jour", point: "vert" };
  const retard = ouvertes.filter((t) => t.retard).length;
  const demandes = ouvertes.filter((t) => t.demande).length;
  const prochaine = ouvertes.map((t) => t.date).filter((x): x is string => !!x).sort()[0];
  return {
    ...base,
    valeur: pluriel(n, "chose"),
    detail:
      retard > 0
        ? `Dont ${retard} en retard`
        : demandes > 0
          ? `Dont ${pluriel(demandes, "demande")} du client`
          : pas.length > 0
            ? majuscule(pas.join(" et "))
            : prochaine
              ? `Prochaine le ${fmtDayMonth(prochaine)}`
              : "Voir la liste",
    point: retard > 0 ? "rouge" : "orange",
  };
}

export function resumeClient(d: FicheClient, nowMs: number): CaseResume[] {
  return [caseContrats(d.contrats, nowMs), caseFactures(d.factures, nowMs), caseProchaine(d, nowMs), caseDernier(d.echanges, nowMs), caseAFaire(d)];
}

export interface FicheProspect {
  contrats: ContratResume[];
  factures: FactureResume[];
  echanges: EchangeResume[];
  etape: { libelle: string; detail: string };
  offre: { titre: string; montant: string; probabilite: number } | null;
  fiche: { pct: number; manque: string | null };
}

export function resumeProspect(d: FicheProspect, nowMs: number): CaseResume[] {
  return [
    { libelle: "Étape", valeur: d.etape.libelle, detail: d.etape.detail, ancre: "identite", point: "violet" },
    caseProchaine(d, nowMs),
    caseDernier(d.echanges, nowMs),
    d.offre
      ? { libelle: "Offre en cours", valeur: d.offre.montant, detail: `${d.offre.titre}, ${d.offre.probabilite} %`, ancre: "contrats" }
      : { libelle: "Offre en cours", valeur: "Aucune", detail: "Pas encore de deal", ancre: "contrats" },
    {
      libelle: "Fiche",
      valeur: `${d.fiche.pct} %`,
      detail: d.fiche.manque ?? "Fiche complète",
      ancre: "coordonnees",
      point: d.fiche.pct === 100 ? "vert" : "orange",
    },
  ];
}

/** « À faire maintenant » d'un client : une seule chose, la plus pressante. */
export function actionClient(d: FicheClient, prenom: string | null, nowMs: number): { texte: string; ton: "red" | "gold" | "blue" | "violet" | "green" } {
  const qui = prenom?.trim() || "le client";
  const retard = d.factures.filter((f) => estEnRetard(f, nowMs));
  if (retard.length > 0) {
    const montant = totalParDevise(retard.map((f) => ({ montant: f.total, devise: f.devise })));
    const jours = pluriel(joursDeRetard(retard, nowMs), "jour");
    return {
      texte: `${retard.length > 1 ? `${retard.length} factures sont` : "Une facture est"} en retard de ${jours} (${montant}) : appelle ${qui}.`,
      ton: "red",
    };
  }
  const prevu = d.echanges.filter((e) => e.statut === "PLANIFIE").sort((a, b) => a.date.getTime() - b.date.getTime())[0];
  if (prevu && prevu.date.getTime() < nowMs) {
    return { texte: `${TYPES[prevu.type]} du ${fmtDayMonth(prevu.date)} à valider : indique s'il a eu lieu.`, ton: "red" };
  }
  const ouvertes = d.taches.filter((t) => !t.fait);
  const demande = ouvertes.find((t) => t.demande);
  if (demande) return { texte: `Demande du client à traiter : ${demande.titre}`, ton: "gold" };
  const enRetard = ouvertes.filter((t) => t.retard);
  if (enRetard.length > 0) {
    return {
      texte: enRetard.length > 1 ? `${enRetard.length} tâches en retard. Commence par : ${enRetard[0].titre}` : `Tâche en retard : ${enRetard[0].titre}`,
      ton: "gold",
    };
  }
  if (prevu && -(calendarDaysAgo(prevu.date, nowMs) ?? 0) <= 14) {
    return { texte: `${TYPES[prevu.type]} le ${fmtDayMonth(prevu.date)} à ${fmtTime(prevu.date)} : prépare le point avec ${qui}.`, ton: "violet" };
  }
  const { production, espace } = d.installation;
  if (production || espace) {
    return {
      texte: `Nouveau client : ${[production && "relie sa production", espace && "ouvre-lui son espace client"].filter(Boolean).join(" et ")}.`,
      ton: "green",
    };
  }
  const suivante = ouvertes.filter((t) => t.date).sort((a, b) => a.date!.localeCompare(b.date!))[0] ?? ouvertes[0];
  if (suivante) return { texte: `Prochaine tâche${suivante.date ? `, le ${fmtDayMonth(suivante.date)}` : ""} : ${suivante.titre}`, ton: "blue" };
  return { texte: "Tout est à jour. Soigne la relation et prépare le renouvellement.", ton: "green" };
}
