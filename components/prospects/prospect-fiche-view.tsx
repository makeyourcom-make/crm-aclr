/**
 * Vue de la fiche entreprise (présentation validée par Arthur le 24.12.2026).
 *
 * De haut en bas : la ligne « coup d'œil », l'entreprise et ses coordonnées,
 * contrats / notes / infos, production (avec tâches et projets), espace client,
 * puis ce qui s'allonge avec les années : factures et historique.
 * Un client signé n'est jamais présenté comme un prospect (lib/fiche-resume).
 * Aucune requête ici : les données viennent de la page. Server-safe.
 */
import {
  Building2,
  CalendarCheck,
  FileText,
  History,
  Info,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  Search,
  SquareKanban,
  StickyNote,
  UserRound,
  Users,
  Zap,
} from "lucide-react";
import Link from "next/link";

import type { ClientInvoiceStatut, ClientInvoiceType } from "@prisma/client";

import { Meter, ProgressRing, SectionCard, formatInt } from "@/components/arena";
import { QuickLogActivity } from "@/components/activities/quick-log-activity";
import { ContractStatutBadge } from "@/components/contrats/contract-statut-badge";
import { SendEmailDialog } from "@/components/emails/send-email-dialog";
import { PersonnesEspaceClient, SocietesDuClient, VoirEspaceClient } from "@/components/portal/admin-portal-access";
import { CreerProduction } from "@/components/production/creer-production";
import { ComptesProduction } from "@/components/production/fiche-production";
import { BackToProspects } from "@/components/prospects/back-to-prospects";
import { CallButton } from "@/components/prospects/call-button";
import { FacturesFiche } from "@/components/prospects/fiche/factures-fiche";
import { HistoriqueFiche } from "@/components/prospects/fiche/historique-fiche";
import { ResteAFaire } from "@/components/prospects/fiche/reste-a-faire";
import { GdprTools } from "@/components/prospects/gdpr-tools";
import { InlineEditField } from "@/components/prospects/inline-edit-field";
import {
  OPEN_DEAL_STAGES,
  companyInitials,
  computeLeadHeat,
  ficheCompleteness,
  nextBestAction,
  type LeadHeat,
} from "@/components/prospects/lead-heat";
import { MarkOpenedOnMount } from "@/components/prospects/mark-opened-on-mount";
import { MergeDialog } from "@/components/prospects/merge-dialog";
import { PlanRdvDialog } from "@/components/prospects/plan-rdv-dialog";
import { ProspectStatusStepper } from "@/components/prospects/prospect-status-stepper";
import { ProspectStatutBadge } from "@/components/prospects/prospect-statut-badge";
import { ProspectStatutSelect } from "@/components/prospects/prospect-statut-select";
import { ProspectTagsEditor } from "@/components/prospects/prospect-tags-editor";
import { lignesHistorique } from "@/components/prospects/prospect-timeline";
import { STATUT_META, STEPPER_STEPS } from "@/components/prospects/statut-meta";
import { fmtDate, zurichDayKey } from "@/components/prospects/zurich-format";
import { buttonVariants } from "@/components/ui/button";
import { getNextRenewalDate } from "@/lib/contract-renewal";
import type { DemandeVue } from "@/lib/demandes";
import { getDossierStatutLabel } from "@/lib/dossiers";
import {
  actionClient,
  estAEncaisser,
  estAncienContrat,
  estClient,
  estEnRetard,
  installationAFaire,
  nomContact,
  resumeClient,
  resumeProspect,
  type CaseResume,
  type ContratResume,
  type FactureResume,
  type Point,
} from "@/lib/fiche-resume";
import { formatCHFCompact, formatMoney } from "@/lib/format";
import {
  getDealStageLabel,
  getProspectSecteurLabel,
  getProspectSourceLabel,
} from "@/lib/labels";
import type { Tone } from "@/lib/gamification/rules";
import type { PersonneEspace } from "@/lib/portal-personnes";
import type { CompteProduction } from "@/lib/production/fiche";
import type { TacheFiche } from "@/lib/queries/fiche-taches";
import type { ProspectFicheData } from "@/lib/queries/prospects-pages";
import { cn } from "@/lib/utils";

const INV_STATUT_LABEL: Record<ClientInvoiceStatut, string> = {
  BROUILLON: "Brouillon",
  ENVOYEE: "Envoyée",
  PAYEE: "Payée",
  EN_RETARD: "En retard",
  ANNULEE: "Annulée",
};
const INV_STATUT_COLOR: Record<ClientInvoiceStatut, string> = {
  BROUILLON: "bg-navy-50 text-navy-500",
  ENVOYEE: "bg-info-50 text-info-700",
  PAYEE: "bg-win-50 text-win-700",
  EN_RETARD: "bg-alert-50 text-alert-700",
  ANNULEE: "bg-navy-50 text-muted-foreground line-through",
};
const INV_TYPE_LABEL: Record<ClientInvoiceType, string> = {
  ACOMPTE: "Acompte",
  SOLDE: "Solde",
  MENSUALITE: "Mensualité",
  ANNUELLE: "Annuelle",
  PONCTUELLE: "Ponctuelle",
};

/** Encart « prochaine meilleure action » : fond clair + texte foncé de la teinte. */
const NBA_TONE: Record<Tone, { box: string; text: string }> = {
  coral: { box: "bg-coral-50", text: "text-coral-600" },
  navy: { box: "bg-navy-50", text: "text-navy-500" },
  green: { box: "bg-win-50", text: "text-win-700" },
  gold: { box: "bg-gold-50", text: "text-gold-700" },
  blue: { box: "bg-info-50", text: "text-info-700" },
  violet: { box: "bg-lvl-50", text: "text-lvl-700" },
  teal: { box: "bg-mail-50", text: "text-mail-700" },
  red: { box: "bg-alert-50", text: "text-alert-700" },
};

const DEAL_TILE: Record<string, string> = {
  DECOUVERTE: "bg-lvl-50 text-lvl-700",
  PROPOSITION: "bg-lvl-50 text-lvl-700",
  NEGOCIATION: "bg-gold-50 text-gold-700",
  SIGNE: "bg-win-50 text-win-700",
  PERDU: "bg-navy-50 text-muted-foreground",
};

/** Tuile d'action (Email / RDV / Deal) : 64 px, icône + libellé. */
const ACTION_TILE =
  "flex min-h-16 w-full flex-col items-center justify-center gap-1 rounded-[12px] border border-border-strong bg-card px-1.5 py-2 text-center text-[13px] leading-tight font-bold text-foreground transition-colors hover:bg-navy-50";

export interface FicheEspaceClient {
  personnes: PersonneEspace[];
  /** Les comptes de la Production que cet espace peut montrer. */
  marques: { id: string; nom: string }[];
  autres: { id: string; nom: string }[];
  contact: { nom: string; email: string };
}

export function ProspectFicheView({
  data,
  user,
  nowMs,
  production,
  demandes,
  taches,
  espace,
}: {
  data: ProspectFicheData;
  user: { id: string; role: string };
  nowMs: number;
  /** null : la production ne répond pas, ou la personne n'y a pas accès. */
  production: CompteProduction[] | null;
  /** Demandes du client en cours qui ne sont pas déjà dans `taches`. */
  demandes: DemandeVue[];
  taches: TacheFiche[];
  /** Admin uniquement. */
  espace: FicheEspaceClient | null;
}) {
  const { prospect, activities, emailTemplates, allTags, emailSignatures, contracts, clientInvoices, dossiers, deals } = data;
  const isAdmin = user.role === "ADMIN";
  const canEdit = isAdmin || prospect.assigneAId === user.id;

  // ---- Client ou prospect : la fiche ne montre pas la même chose ----------
  const client = estClient(prospect.statut, contracts);
  const contratEnCours = contracts.some((c) => c.statut === "ACTIF" || c.statut === "SUSPENDU");

  // Un deal converti en contrat (le contrat porte son dealId) n'est plus affiché
  // à part : on ne garde que le contrat signé, pour ne pas le voir en double.
  const contractDealIds = new Set(contracts.map((c) => c.dealId).filter((x): x is string => !!x));
  const dealsAffiches = deals.filter((d) => !contractDealIds.has(d.id));
  const contratsVivants = contracts.filter((c) => !estAncienContrat(c.statut));
  const contratsAnciens = contracts.filter((c) => estAncienContrat(c.statut));

  const contratsResume: ContratResume[] = contracts.map((c) => ({
    numero: c.numero,
    statut: c.statut,
    montantMensuel: Number(c.montantMensuel),
    valeurAn1: Number(c.valeurAn1),
    devise: c.devise,
    dateDebut: c.dateDebut,
    renouvellement: getNextRenewalDate(c, new Date(nowMs)),
  }));
  const facturesResume: FactureResume[] = clientInvoices.map((f) => ({
    numero: f.numero,
    statut: f.statut,
    total: Number(f.total),
    devise: f.devise,
    dateEcheance: f.dateEcheance,
  }));
  const echanges = activities.map((a) => ({ type: a.type, statut: a.statut, date: a.date, qui: a.user?.name ?? null }));

  // ---- Prospect : chaleur et prochaine action (données réelles) -----------
  const openDeal = dealsAffiches.find((d) => (OPEN_DEAL_STAGES as readonly string[]).includes(d.stage)) ?? null;
  const hasOpenDeal = deals.some((d) => (OPEN_DEAL_STAGES as readonly string[]).includes(d.stage));
  const heat = computeLeadHeat(
    { statut: prospect.statut, derniereActionLe: prospect.derniereActionLe, dateRdvLe: prospect.dateRdvLe, hasOpenDeal },
    nowMs,
  );
  const nextPlanned =
    activities.filter((a) => a.statut === "PLANIFIE").sort((a, b) => a.date.getTime() - b.date.getTime())[0] ?? null;
  const completeness = ficheCompleteness(prospect);
  const etape = STEPPER_STEPS.indexOf(prospect.statut);

  const ficheClient = {
    contrats: contratsResume,
    factures: facturesResume,
    echanges,
    taches: [
      ...taches,
      ...demandes.map((d) => ({ titre: extrait(d), date: d.tacheDate?.slice(0, 10) ?? null, retard: false, fait: false, demande: true })),
    ],
    // Relier un compte et inviter un client sont des gestes de l'admin.
    installation: espace
      ? installationAFaire(contratsResume, { production: production === null || production.length > 0, espace: espace.personnes.length > 0 }, nowMs)
      : { production: false, espace: false },
  };
  const cases = client
    ? resumeClient(ficheClient, nowMs)
    : resumeProspect(
        {
          contrats: contratsResume,
          factures: facturesResume,
          echanges,
          etape: {
            libelle: STATUT_META[prospect.statut].label,
            detail: etape >= 0 ? `Étape ${etape + 1} sur ${STEPPER_STEPS.length}` : heat.label,
          },
          offre: openDeal && {
            titre: openDeal.titre,
            montant: formatCHFCompact(Number(openDeal.montantPrevu)),
            probabilite: openDeal.probabilite,
          },
          fiche: { pct: completeness.pct, manque: completeness.hint },
        },
        nowMs,
      );

  const nba = client
    ? actionClient(ficheClient, prospect.contactPrenom, nowMs)
    : (({ text, tone }) => ({ texte: text, ton: tone }))(
        nextBestAction(
          {
            statut: prospect.statut,
            derniereActionLe: prospect.derniereActionLe,
            dernierAppelLe: prospect.dernierAppelLe,
            dateRdvLe: prospect.dateRdvLe,
            contratDebutLe: prospect.contratDebutLe,
            hasOpenDeal,
            hasPhone: !!(prospect.telephone || prospect.telephoneMobile),
            hasEmail: !!prospect.email,
            nextPlanned,
          },
          nowMs,
        ),
      );
  const nbaTone = NBA_TONE[nba.ton];

  // ---- Blocs présents ------------------------------------------------------
  const idsEnCours = new Set(taches.map((t) => t.id));
  const projetsFinis = dossiers.filter((d) => d.statut === "TERMINE" && !idsEnCours.has(d.id));
  const aProduction = client || (production?.length ?? 0) > 0;
  const montrerTaches = aProduction || taches.length > 0 || demandes.length > 0 || projetsFinis.length > 0;
  const montrerFactures = client || clientInvoices.length > 0;
  const montrerEspace =
    !!espace && (client || contracts.length > 0 || espace.personnes.length > 0 || espace.autres.length > 0);

  const contactName = nomContact(prospect.contactPrenom, prospect.contactNom);
  const primaryPhone = prospect.telephoneMobile || prospect.telephone;
  const lieu = [prospect.ville, prospect.canton].filter(Boolean).join(", ");
  const adresseComplete = [prospect.adresse, [prospect.codePostal, prospect.ville].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  const searchName = contactName || prospect.raisonSociale;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
      <MarkOpenedOnMount prospectId={prospect.id} />
      <div className="mb-3">
        <BackToProspects />
      </div>

      <div className="@container/fiche">
        <div className="flex flex-col gap-4 @2xl/fiche:gap-5">
          {/* ===== En haut : l'entreprise, le coup d'œil, les coordonnées ===== */}
          <div className="grid gap-4 @2xl/fiche:gap-5 @4xl/fiche:grid-cols-[minmax(0,390px)_minmax(0,1fr)]">
            <section
              id="identite"
              aria-labelledby="fiche-titre"
              className="flex scroll-mt-20 flex-col gap-4 rounded-[20px] border border-border bg-card p-4 shadow-arena sm:p-5"
            >
              <div className="flex items-start gap-3.5">
                <span
                  aria-hidden="true"
                  className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-info-50 font-display text-lg font-extrabold text-info-700"
                >
                  {companyInitials(prospect.raisonSociale)}
                </span>
                <div className="min-w-0 flex-1">
                  <h1
                    id="fiche-titre"
                    className="font-display text-[22px] leading-tight font-extrabold tracking-[-0.02em] break-words sm:text-2xl"
                  >
                    {prospect.raisonSociale}
                  </h1>
                  {(lieu || prospect.secteur) && (
                    <p className="mt-1 text-[13px] font-semibold text-muted-foreground">
                      {[lieu, prospect.secteur && getProspectSecteurLabel(prospect.secteur)]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  {(contactName || prospect.contactFonction) && (
                    <p className="mt-0.5 text-[13px] font-bold text-foreground">
                      {[contactName, prospect.contactFonction].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {contratEnCours ? (
                      <span className="inline-flex h-6 items-center rounded-full bg-win-50 px-2.5 text-xs font-extrabold text-win-700">
                        Client signé
                      </span>
                    ) : (
                      <ProspectStatutBadge statut={prospect.statut} />
                    )}
                    {!client && <HeatPill heat={heat} />}
                  </div>
                </div>
                {!client && (
                  <ProgressRing
                    value={heat.score}
                    max={100}
                    size={64}
                    stroke={7}
                    tone={heat.tone}
                    label={`Score du lead : ${heat.score} sur 100, ${heat.label.toLowerCase()}`}
                  >
                    <span className="score-number text-lg">{heat.score}</span>
                    <span className="mt-0.5 text-[8px] font-bold tracking-[0.08em] text-muted-foreground">
                      SCORE
                    </span>
                  </ProgressRing>
                )}
              </div>

              {/* Tags : éditables par l'admin ou le commercial propriétaire */}
              <ProspectTagsEditor
                prospectId={prospect.id}
                currentTags={prospect.tags.map((t) => ({
                  id: t.tag.id,
                  nom: t.tag.nom,
                  couleur: t.tag.couleur,
                }))}
                allTags={allTags}
                canEdit={canEdit}
              />

              {primaryPhone ? (
                <CallButton
                  prospectId={prospect.id}
                  prospectRaisonSociale={prospect.raisonSociale}
                  numero={primaryPhone}
                  variant="cta"
                  label={prospect.contactPrenom ? `Appeler ${prospect.contactPrenom}` : "Appeler"}
                />
              ) : (
                <a
                  href="#coordonnees"
                  className="flex min-h-[52px] items-center justify-center rounded-[12px] border border-dashed border-gold-500 bg-gold-50 px-4 text-center text-sm font-bold text-gold-700"
                >
                  Pas de numéro sur la fiche : ajoute-le pour pouvoir appeler
                </a>
              )}

              <div className="grid grid-cols-3 gap-2">
                {prospect.email ? (
                  <div className="min-w-0 [&>button]:flex [&>button]:h-auto [&>button]:min-h-16 [&>button]:w-full [&>button]:flex-col [&>button]:justify-center [&>button]:gap-1 [&>button]:rounded-[12px] [&>button]:border-border-strong [&>button]:bg-card [&>button]:px-1.5 [&>button]:py-2 [&>button]:text-center [&>button]:text-[13px] [&>button]:leading-tight [&>button]:font-bold [&>button]:text-foreground [&>button]:hover:bg-navy-50 [&>button_svg]:size-[18px] [&>button_svg]:text-mail-700">
                    <SendEmailDialog
                      prospectId={prospect.id}
                      prospectEmail={prospect.email}
                      prospectName={prospect.raisonSociale}
                      templates={emailTemplates}
                      signatures={emailSignatures}
                      triggerVariant="outline"
                    />
                  </div>
                ) : (
                  <a
                    href="#coordonnees"
                    className={cn(ACTION_TILE, "border-dashed border-gold-500 bg-gold-50 text-gold-700 hover:bg-gold-50")}
                  >
                    <FileText aria-hidden="true" className="size-[18px]" />
                    Ajouter l&apos;email
                  </a>
                )}
                <PlanRdvDialog
                  prospectId={prospect.id}
                  prospectRaisonSociale={prospect.raisonSociale}
                  statut={prospect.statut}
                  adresseDefaut={adresseComplete || null}
                  triggerClassName={ACTION_TILE}
                />
                <Link
                  href={`/pipeline/nouveau?prospectId=${prospect.id}`}
                  className={ACTION_TILE}
                >
                  <SquareKanban aria-hidden="true" className="size-[18px] text-lvl-700" />
                  Créer un deal
                </Link>
              </div>

              {!client && <ProspectStatusStepper prospectId={prospect.id} statut={prospect.statut} />}

              <div className={cn("flex items-start gap-3 rounded-[14px] px-3.5 py-3", nbaTone.box)}>
                <span
                  aria-hidden="true"
                  className={cn("flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-card", nbaTone.text)}
                >
                  <Zap className="size-[18px] fill-current" />
                </span>
                <div className="min-w-0">
                  <p className={cn("text-xs font-bold", nbaTone.text)}>À faire maintenant</p>
                  <p className="mt-0.5 text-sm leading-snug font-bold break-words text-foreground">{nba.texte}</p>
                </div>
              </div>

              <div className="mt-auto flex flex-wrap items-center gap-2">
                <Link href={`/prospects/${prospect.id}/modifier`} className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
                  <Pencil aria-hidden="true" />
                  Modifier la fiche
                </Link>
                {canEdit && (
                  <MergeDialog cibleId={prospect.id} cibleRaisonSociale={prospect.raisonSociale} isAdmin={isAdmin} />
                )}
              </div>
            </section>

            <CoupDOeil cases={cases} />

            <SectionCard
              id="coordonnees"
              title="Contact et coordonnées"
              icon={UserRound}
              tone="blue"
              className="scroll-mt-20"
              contentClassName="flex flex-1 flex-col gap-5"
              action={<LienModifier prospectId={prospect.id} />}
            >
              <div className="@container">
                <dl className="grid grid-cols-1 gap-x-5 gap-y-4 text-sm @xs:grid-cols-2 @xl:grid-cols-3">
                  <ContactField label="Prénom" as="dl">
                    <InlineEditField
                      prospectId={prospect.id}
                      field="contactPrenom"
                      label="prénom du contact"
                      value={prospect.contactPrenom}
                      placeholder="Ajouter"
                    />
                  </ContactField>
                  <ContactField label="Nom" as="dl">
                    <InlineEditField
                      prospectId={prospect.id}
                      field="contactNom"
                      label="nom du contact"
                      value={prospect.contactNom}
                      placeholder="Ajouter"
                    />
                  </ContactField>
                  <ContactField label="Fonction" as="dl">
                    <InlineEditField
                      prospectId={prospect.id}
                      field="contactFonction"
                      label="fonction du contact"
                      value={prospect.contactFonction}
                      placeholder="Ajouter"
                    />
                  </ContactField>
                  <ContactField label="Mobile" as="dl">
                    <InlineEditField
                      prospectId={prospect.id}
                      field="telephoneMobile"
                      label="mobile"
                      value={prospect.telephoneMobile}
                      placeholder="+41 ..."
                      displayNode={
                        prospect.telephoneMobile ? (
                          <CallButton
                            prospectId={prospect.id}
                            prospectRaisonSociale={prospect.raisonSociale}
                            numero={prospect.telephoneMobile}
                            variant="inline"
                          />
                        ) : undefined
                      }
                    />
                  </ContactField>
                  <ContactField label="Téléphone fixe" as="dl">
                    <InlineEditField
                      prospectId={prospect.id}
                      field="telephone"
                      label="téléphone fixe"
                      value={prospect.telephone}
                      placeholder="+41 ..."
                      displayNode={
                        prospect.telephone ? (
                          <CallButton
                            prospectId={prospect.id}
                            prospectRaisonSociale={prospect.raisonSociale}
                            numero={prospect.telephone}
                            variant="inline"
                          />
                        ) : undefined
                      }
                    />
                  </ContactField>
                  <ContactField label="Site web" as="dl">
                    <InlineEditField
                      prospectId={prospect.id}
                      field="siteWeb"
                      label="site web"
                      value={prospect.siteWeb}
                      placeholder="Pas de site : argument Site internet - SEO"
                      openHref={prospect.siteWeb}
                      openIcon="Globe"
                    />
                  </ContactField>
                  <ContactField label="E-mail" as="dl">
                    <InlineEditField
                      prospectId={prospect.id}
                      field="email"
                      label="email"
                      value={prospect.email}
                      placeholder="Ajouter l'email (pour envoyer offre et proposition)"
                      openHref={prospect.email ? `mailto:${prospect.email}` : null}
                      openIcon="Mail"
                    />
                  </ContactField>
                  <ContactField label="E-mail de facturation" as="dl">
                    <InlineEditField
                      prospectId={prospect.id}
                      field="emailFacturation"
                      label="email de facturation"
                      value={prospect.emailFacturation}
                      placeholder={
                        prospect.email
                          ? `Par défaut : ${prospect.email}`
                          : "factures@entreprise.ch"
                      }
                      openHref={
                        prospect.emailFacturation
                          ? `mailto:${prospect.emailFacturation}`
                          : null
                      }
                      openIcon="Mail"
                    />
                  </ContactField>
                  <ContactField label="LinkedIn" as="dl">
                    <InlineEditField
                      prospectId={prospect.id}
                      field="linkedIn"
                      label="LinkedIn"
                      value={prospect.linkedIn}
                      placeholder="URL LinkedIn"
                      openHref={prospect.linkedIn}
                      openIcon="ExternalLink"
                    />
                  </ContactField>
                  <ContactField label="Adresse" as="dl" className="col-span-full @xl:col-span-2">
                    <div className="flex flex-col gap-1">
                      <InlineEditField
                        prospectId={prospect.id}
                        field="adresse"
                        label="adresse"
                        value={prospect.adresse}
                        placeholder="Rue et n°"
                      />
                      <div className="grid grid-cols-[minmax(0,110px)_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
                        <InlineEditField
                          prospectId={prospect.id}
                          field="codePostal"
                          label="NPA"
                          value={prospect.codePostal}
                          placeholder="NPA"
                        />
                        <InlineEditField
                          prospectId={prospect.id}
                          field="ville"
                          label="ville"
                          value={prospect.ville}
                          placeholder="Ville"
                        />
                      </div>
                      {(prospect.canton || prospect.pays) && (
                        <span className="text-xs font-semibold text-muted-foreground">
                          {[prospect.canton, prospect.pays].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </div>
                  </ContactField>
                  <ContactField label="Effectif" as="dl">
                    <InlineEditField
                      prospectId={prospect.id}
                      field="effectif"
                      label="effectif"
                      value={prospect.effectif != null ? String(prospect.effectif) : null}
                      type="number"
                      placeholder="Ajouter"
                    />
                  </ContactField>
                </dl>
              </div>

              <div className="mt-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border pt-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">Chercher sur</span>
                  <ExternalSearch href={`https://www.google.com/search?q=${encodeURIComponent(prospect.raisonSociale)}`} label="Google" />
                  <ExternalSearch href={`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(searchName)}`} label="LinkedIn" />
                  <ExternalSearch href={`https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(prospect.raisonSociale)}`} label="Instagram" />
                </div>
                <div className="min-w-[220px] flex-1 @2xl/fiche:max-w-[280px]">
                  <Meter
                    value={completeness.filled}
                    max={completeness.total}
                    tone={completeness.pct === 100 ? "green" : "gold"}
                    size="md"
                    label={`Fiche complète à ${completeness.pct} %`}
                    valueLabel={completeness.hint ? <span className="font-bold text-gold-700">{completeness.hint}</span> : undefined}
                  />
                </div>
              </div>
            </SectionCard>
          </div>

          {/* ===== Contrats, notes, infos, production, espace client ===== */}
          <div className="grid gap-4 @2xl/fiche:grid-cols-2 @2xl/fiche:gap-5 @4xl/fiche:grid-cols-3">
            <SectionCard
              id="contrats"
              title={client && dealsAffiches.length === 0 ? "Contrats" : "Deals et contrats"}
              icon={FileText}
              tone="violet"
              className="scroll-mt-20"
              action={
                <Link href={`/contrats/nouveau?prospectId=${prospect.id}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                  <Plus aria-hidden="true" />
                  Nouveau
                  <span className="sr-only"> contrat</span>
                </Link>
              }
            >
              <div className="flex flex-col gap-2.5">
                {dealsAffiches.length === 0 && contratsVivants.length === 0 && (
                  <p className="text-[13px] font-semibold text-muted-foreground">
                    {client ? "Aucun contrat en cours." : "Pas encore de deal ni de contrat."}
                  </p>
                )}
                {dealsAffiches.map((d) => (
                  <Link
                    key={d.id}
                    href={`/pipeline/${d.id}/modifier`}
                    className="flex items-center gap-3 rounded-[14px] border border-border p-3 transition-colors hover:border-border-strong hover:bg-navy-50/60"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-[12px]",
                        DEAL_TILE[d.stage] ?? DEAL_TILE.DECOUVERTE,
                      )}
                    >
                      <SquareKanban className="size-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-extrabold">{d.titre}</span>
                      <span className="block text-xs font-semibold text-muted-foreground">
                        Deal · {getDealStageLabel(d.stage)} · {d.probabilite} %
                        {d.closeAttenduLe ? ` · closing ${fmtDate(d.closeAttenduLe)}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-display text-[15px] font-extrabold tabular-nums">
                        {formatCHFCompact(Number(d.montantPrevu))}
                      </span>
                      <span className="block text-[11px] font-semibold text-muted-foreground">
                        valeur an 1
                      </span>
                    </span>
                  </Link>
                ))}
                {contratsVivants.map((c) => (
                  <LigneContrat key={c.id} c={c} />
                ))}
                {contratsAnciens.length > 0 && (
                  <Replie titre={contratsAnciens.length > 1 ? `Voir les ${contratsAnciens.length} anciens contrats` : "Voir l'ancien contrat"}>
                    {contratsAnciens.map((c) => (
                      <LigneContrat key={c.id} c={c} />
                    ))}
                  </Replie>
                )}
              </div>
            </SectionCard>

            <SectionCard
              id="notes"
              title="Notes générales"
              icon={StickyNote}
              tone="gold"
              className="scroll-mt-20"
              action={<LienModifier prospectId={prospect.id} label={prospect.notesGenerales ? "Modifier" : "Écrire"} />}
            >
              {prospect.notesGenerales ? (
                <p className="max-h-64 overflow-y-auto text-sm leading-relaxed break-words whitespace-pre-line">{prospect.notesGenerales}</p>
              ) : (
                <p className="text-[13px] font-semibold text-muted-foreground">
                  Rien de noté. Ce qu&apos;il faut savoir sur {client ? "ce client" : "cette entreprise"} s&apos;écrit ici.
                </p>
              )}
            </SectionCard>

            <SectionCard
              id="infos"
              title="Infos de la fiche"
              icon={Info}
              tone="navy"
              className="scroll-mt-20 @2xl/fiche:col-span-2 @4xl/fiche:col-span-1"
            >
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <MetaRow label="Assignée à" value={prospect.assigneA?.name ?? "Personne"} />
                <MetaRow label="Source" value={prospect.source ? getProspectSourceLabel(prospect.source) : "Non renseignée"} />
                <MetaRow label="Créée le" value={fmtDate(prospect.createdAt)} />
                <MetaRow label="Modifiée le" value={fmtDate(prospect.updatedAt)} />
                {prospect.dernierAppelLe && (
                  <MetaRow
                    label={prospect.dernierAppelLe.getTime() > nowMs ? "Rappel prévu" : "Dernier appel"}
                    value={fmtDate(prospect.dernierAppelLe)}
                  />
                )}
                {prospect.noga && <MetaRow label="Code NOGA" value={prospect.noga} />}
                {client && (
                  <div className="col-span-2 min-w-0">
                    <dt className="text-xs font-semibold text-muted-foreground">Statut commercial</dt>
                    <dd className="mt-1">
                      <ProspectStatutSelect prospectId={prospect.id} statut={prospect.statut} />
                    </dd>
                  </div>
                )}
              </dl>
            </SectionCard>

            {montrerTaches && (
              <SectionCard
                id="production"
                title={aProduction ? "Production" : "Projets et tâches"}
                icon={CalendarCheck}
                tone="teal"
                className="scroll-mt-20 @2xl/fiche:col-span-full"
                action={
                  isAdmin && contratEnCours && production?.length === 0 ? (
                    <CreerProduction prospectId={prospect.id} />
                  ) : undefined
                }
              >
                <div className={cn("grid gap-6", aProduction && production && "@3xl/fiche:grid-cols-2 @3xl/fiche:gap-0")}>
                  {aProduction && production && (
                    <div className="flex min-w-0 flex-col gap-3 @3xl/fiche:pr-6">
                      <h3 className="text-sm font-extrabold">Ce qui part tout seul</h3>
                      {production.length > 0 ? (
                        <ComptesProduction comptes={production} />
                      ) : (
                        <p className="text-[13px] font-semibold text-muted-foreground">
                          Aucun réseau, fiche Google ou site relié. Une fois relié, les publications de ce client
                          s&apos;affichent ici.
                        </p>
                      )}
                    </div>
                  )}
                  <div
                    className={cn(
                      "flex min-w-0 flex-col gap-3",
                      aProduction &&
                        production &&
                        "border-t border-border pt-5 @3xl/fiche:border-t-0 @3xl/fiche:border-l @3xl/fiche:pt-0 @3xl/fiche:pl-6",
                    )}
                  >
                    <h3 className="text-sm font-extrabold">Ce qui reste à faire</h3>
                    {demandes.length > 0 && (
                      <ul className="flex flex-col gap-1.5 text-sm">
                        {demandes.map((d) => (
                          <li key={d.id} className="flex items-start justify-between gap-3">
                            <Link href="/demandes" className="min-w-0 font-semibold break-words hover:underline">
                              {extrait(d)}
                            </Link>
                            <span className="shrink-0 rounded-full bg-gold-50 px-2 py-0.5 text-[11px] font-bold text-gold-700">
                              Demande du client · {d.statutLibelle.toLowerCase()}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <ResteAFaire prospectId={prospect.id} taches={taches} aujourdhui={zurichDayKey(nowMs)} montrerQui={isAdmin} />
                    {projetsFinis.length > 0 && (
                      <Replie titre={projetsFinis.length > 1 ? `Voir les ${projetsFinis.length} projets terminés` : "Voir le projet terminé"}>
                        <ul className="flex flex-col gap-2">
                          {projetsFinis.map((d) => (
                            <li
                              key={d.id}
                              className={cn(
                                "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[14px] border border-border p-3",
                                // L'historique passe en retrait visuel : il est là pour être
                                // consulté, pas pour attirer l'œil comme le travail en cours.
                                d.archive && "bg-ground opacity-80",
                              )}
                            >
                              <span className="min-w-0 flex-1 truncate text-[13px] font-extrabold">
                                {d.titre}
                              </span>
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[11px] font-bold",
                                  d.statut === "TERMINE"
                                    ? "bg-win-50 text-win-700"
                                    : d.statut === "EN_COURS"
                                      ? "bg-gold-50 text-gold-700"
                                      : "bg-navy-50 text-navy-500",
                                )}
                              >
                                {getDossierStatutLabel(d.statut)}
                              </span>
                              {d.archive && (
                                <span className="rounded-full bg-navy-100 px-2 py-0.5 text-[11px] font-bold text-navy-500">
                                  Archivée
                                </span>
                              )}
                              {d.nbDocuments > 0 && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                                  <Paperclip aria-hidden="true" className="size-3" />
                                  <span className="sr-only">Documents : </span>
                                  {d.nbDocuments}
                                </span>
                              )}
                              {d.nbUpdates > 0 && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                                  <MessageSquare aria-hidden="true" className="size-3" />
                                  <span className="sr-only">Mises à jour : </span>
                                  {d.nbUpdates}
                                </span>
                              )}
                              <span className="text-xs font-semibold text-muted-foreground">
                                {d.assigneA.name.split(" ")[0]}
                              </span>
                              <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                                {d.termineLe
                                  ? `Terminée le ${fmtDate(d.termineLe)}`
                                  : d.echeance
                                    ? `Échéance ${fmtDate(d.echeance)}`
                                    : ""}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </Replie>
                    )}
                  </div>
                </div>
              </SectionCard>
            )}

            {montrerEspace && espace && (
              <>
                <SectionCard
                  id="espace"
                  title="Espace client"
                  icon={Users}
                  tone="green"
                  className="scroll-mt-20 @2xl/fiche:col-span-2"
                  action={<VoirEspaceClient prospectId={prospect.id} />}
                >
                  <PersonnesEspaceClient prospectId={prospect.id} personnes={espace.personnes} marques={espace.marques} contact={espace.contact} />
                </SectionCard>
                <SectionCard
                  id="societes"
                  title="Autres sociétés du même client"
                  icon={Building2}
                  tone="navy"
                  className="scroll-mt-20 @2xl/fiche:col-span-2 @4xl/fiche:col-span-1"
                >
                  <SocietesDuClient prospectId={prospect.id} autres={espace.autres} />
                </SectionCard>
              </>
            )}

            {!client && !montrerFactures && !aProduction && (
              <p className="rounded-[16px] border border-dashed border-border-strong px-4 py-3 text-[13px] font-semibold text-muted-foreground @2xl/fiche:col-span-full">
                {isAdmin ? "Production, espace client et factures" : "Production et factures"} apparaissent ici dès la signature.
              </p>
            )}
          </div>

          {/* ===== Factures puis historique : ce qui s'allonge avec les années ===== */}
          {montrerFactures && (
            <SectionCard
              id="factures"
              title="Factures"
              icon={Receipt}
              tone="navy"
              className="scroll-mt-20"
              action={
                clientInvoices.length > 0 ? (
                  <span className="text-[13px] font-semibold text-muted-foreground">{formatInt(clientInvoices.length)} au total</span>
                ) : undefined
              }
            >
              {clientInvoices.length === 0 ? (
                <p className="text-[13px] font-semibold text-muted-foreground">Aucune facture pour l&apos;instant.</p>
              ) : (
                <FacturesFiche
                  factures={clientInvoices.map((f) => {
                    const retard = estEnRetard(f, nowMs);
                    const statut = retard ? "EN_RETARD" : f.statut;
                    return {
                      id: f.id,
                      numero: f.numero,
                      annee: Number(zurichDayKey(f.dateEmission).slice(0, 4)),
                      libelleStatut: INV_STATUT_LABEL[statut],
                      couleurStatut: INV_STATUT_COLOR[statut],
                      detail: `${INV_TYPE_LABEL[f.type]} · émise le ${fmtDate(f.dateEmission)} · échéance ${fmtDate(f.dateEcheance)}`,
                      montant: formatMoney(Number(f.total), f.devise),
                      aEncaisser: estAEncaisser(f.statut),
                    };
                  })}
                />
              )}
            </SectionCard>
          )}

          <SectionCard
            id="historique"
            title="Historique"
            icon={History}
            tone="coral"
            className="scroll-mt-20"
            action={
              <div className="[&>button]:h-9 [&>button]:rounded-[10px] [&>button]:border-transparent [&>button]:bg-navy-700 [&>button]:px-3 [&>button]:text-xs [&>button]:font-bold [&>button]:text-white [&>button]:hover:bg-navy-600">
                <QuickLogActivity prospectId={prospect.id} prospectRaisonSociale={prospect.raisonSociale} />
              </div>
            }
          >
            {activities.length === 0 ? (
              <p className="text-[13px] font-semibold text-muted-foreground">
                {client
                  ? "Aucun échange noté pour l'instant."
                  : "Aucun échange pour l'instant : passe le premier appel et vise le rendez-vous."}
              </p>
            ) : (
              <>
                <HistoriqueFiche echanges={lignesHistorique(activities, nowMs, isAdmin)} />
                {prospect._count.activities > activities.length && (
                  <p className="mt-4 text-xs font-semibold text-muted-foreground">
                    Les {formatInt(activities.length)} échanges les plus récents sur {formatInt(prospect._count.activities)}.
                  </p>
                )}
              </>
            )}
          </SectionCard>

          {/* Outils LPD/RGPD : admin uniquement */}
          {isAdmin && <GdprTools prospectId={prospect.id} raisonSociale={prospect.raisonSociale} />}
        </div>
      </div>
    </div>
  );
}

/** « Mon site internet : changer les horaires... » */
function extrait(d: DemandeVue): string {
  return `${d.typeLibelle} : ${d.message.replace(/\s+/g, " ").trim().slice(0, 90)}`;
}

const POINT: Record<Point, string> = {
  vert: "bg-win-500",
  rouge: "bg-alert-500",
  orange: "bg-gold-500",
  violet: "bg-lvl-500",
};

/** La ligne qui dit tout : chaque case mène au bloc concerné. */
function CoupDOeil({ cases }: { cases: CaseResume[] }) {
  return (
    <nav
      aria-label="En un coup d'œil"
      className="grid grid-cols-2 gap-px overflow-hidden rounded-[20px] border border-border bg-border shadow-arena @2xl/fiche:grid-cols-6 @4xl/fiche:order-first @4xl/fiche:col-span-2 @4xl/fiche:grid-cols-5"
    >
      {cases.map((c, i) => (
        <a
          key={c.libelle}
          href={`#${c.ancre}`}
          className={cn(
            "flex min-w-0 flex-col gap-0.5 bg-card px-4 py-3 hover:bg-navy-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-info-500 @4xl/fiche:col-span-1",
            i < 3 ? "@2xl/fiche:col-span-2" : "@2xl/fiche:col-span-3",
            i === cases.length - 1 && "col-span-2",
          )}
        >
          <span className="text-xs font-semibold text-muted-foreground">{c.libelle}</span>
          <span className="flex min-w-0 items-center gap-2 font-display text-[17px] leading-snug font-extrabold tracking-[-0.02em] tabular-nums @2xl/fiche:text-lg">
            {c.point && <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", POINT[c.point])} />}
            <span className="min-w-0 break-words">{c.valeur}</span>
          </span>
          <span className="text-[13px] font-semibold break-words text-muted-foreground">{c.detail}</span>
        </a>
      ))}
    </nav>
  );
}

function LienModifier({ prospectId, label = "Modifier" }: { prospectId: string; label?: string }) {
  return (
    <Link href={`/prospects/${prospectId}/modifier`} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
      {label}
    </Link>
  );
}

/** Ce qui est ancien, à un clic. */
function Replie({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="cursor-pointer list-none text-[13px] font-bold text-info-700 hover:underline [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">{titre}</span>
        <span className="hidden group-open:inline">Réduire</span>
      </summary>
      <div className="mt-2.5 flex flex-col gap-2.5">{children}</div>
    </details>
  );
}

function LigneContrat({ c }: { c: ProspectFicheData["contracts"][number] }) {
  const renouv = getNextRenewalDate({
    dateDebut: c.dateDebut,
    dureeMois: c.dureeMois,
    statut: c.statut,
    reconductible: c.reconductible,
    reconductionAuto: c.reconductionAuto,
  });
  return (
    <Link
      key={c.id}
      href={`/contrats/${c.id}`}
      className="flex items-center gap-3 rounded-[14px] border border-border p-3 transition-colors hover:border-border-strong hover:bg-navy-50/60"
    >
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-navy-100 text-navy-700"
      >
        <FileText className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-extrabold">{c.numero}</span>
          <ContractStatutBadge statut={c.statut} />
        </span>
        <span className="mt-0.5 block text-xs font-semibold text-muted-foreground">
          Début {fmtDate(c.dateDebut)} · {c.dureeMois} mois
          {renouv && (
            <span className="text-gold-700">
              {" "}
              · renouvellement {fmtDate(renouv)}
            </span>
          )}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-display text-[15px] font-extrabold tabular-nums">
          {formatMoney(Number(c.valeurAn1), c.devise)}
        </span>
        {Number(c.montantMensuel) > 0 && (
          <span className="block text-[11px] font-semibold text-muted-foreground tabular-nums">
            {formatMoney(Number(c.montantMensuel), c.devise)} / mois
          </span>
        )}
      </span>
    </Link>
  );
                }

function HeatPill({ heat }: { heat: LeadHeat }) {
  if (heat.kind === "client") return null;
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full bg-ground px-2.5 text-xs font-extrabold",
        heat.textClass,
      )}
    >
      <FlameIcon hex={heat.hex} filled={heat.level >= 4} />
      {heat.label}
    </span>
  );
}

function FlameIcon({ hex, filled }: { hex: string; filled: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill={filled ? hex : "none"}
      stroke={hex}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
    </svg>
  );
}

function ContactField({
  label,
  children,
  className,
  as = "div",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
  /** `dl` : rendu en <dt>/<dd> (dans une liste de définitions). */
  as?: "div" | "dl";
}) {
  if (as === "dl") {
    return (
      <div className={cn("min-w-0", className)}>
        <dt className="text-xs font-semibold text-muted-foreground">
          {label}
        </dt>
        <dd className="mt-0.5 min-w-0">{children}</dd>
      </div>
    );
  }
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-xs font-semibold text-muted-foreground">
        {label}
      </p>
      <div className="mt-0.5 min-w-0">{children}</div>
    </div>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-0.5 font-bold break-words">{value}</dd>
    </div>
  );
}

function ExternalSearch({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border-strong bg-card px-3 text-xs font-bold text-foreground hover:bg-navy-50"
    >
      <Search aria-hidden="true" className="size-3" />
      {label}
      <span className="sr-only"> (nouvel onglet)</span>
    </a>
  );
}

