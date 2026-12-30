import { Archive, ExternalLink, Plus } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import {
  ajouterJours,
  bornesRequete,
  estJourValide,
  jourDe,
  jourLocalDe,
  joursVisibles,
  LIMITE_PERIODE,
} from "@planner/components/calendrier/calcul";
import { SemaineHoraire } from "@planner/components/calendrier/semaine-horaire";
import { ContratDuClient } from "@/components/production/contrat-du-client";
import { LigneGoogleAds } from "@planner/components/clients/ligne-google-ads";
import { lireOnglet } from "@planner/components/clients/onglets";
import { OngletsFiche } from "@planner/components/clients/onglets-fiche";
import { SectionAcces } from "@planner/components/clients/section-acces";
import { DemarrerAgent } from "@planner/components/clients/demarrer-agent";
import { SectionAgent } from "@planner/components/clients/section-agent";
import { SectionMatiere } from "@planner/components/clients/section-matiere";
import { SectionTendances } from "@planner/components/clients/section-tendances";
import { SectionCanaux } from "@planner/components/clients/section-canaux";
import { SectionEngagement, type CompteEngagement } from "@planner/components/clients/section-engagement";
import { SectionFicheMarque } from "@planner/components/clients/section-fiche-marque";
import { SectionInspiration } from "@planner/components/clients/section-inspiration";
import { ResumeClient } from "@planner/components/clients/resume-client";
import { SectionFicheGoogle } from "@planner/components/clients/section-fiche-google";
import { SectionPlanSite } from "@planner/components/clients/section-plan-site";
import { SectionReferencement } from "@planner/components/clients/section-referencement";
import { SectionReglages } from "@planner/components/clients/section-reglages";
import { SectionStatistiques } from "@planner/components/clients/section-statistiques";
import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { Encart } from "@planner/components/commun/encart";
import { EntetePage } from "@planner/components/commun/entete-page";
import { LienRetour } from "@planner/components/commun/lien-retour";
import { PageShell } from "@planner/components/commun/page-shell";
import { buttonVariants } from "@planner/components/ui/button";
import { comptesSuivis, listerActivitesParColonne } from "@planner/lib/activites";
import { avecReponsesProposees } from "@planner/lib/activites/reponses-avis";
import { etatAgent, type EtatAgent } from "@planner/lib/agent";
import { estPerimee } from "@planner/lib/agent/regles";
import { clientsRattachables, matiereAvecUsage, type MatiereVue } from "@planner/lib/matiere";
import { estMarqueAgence } from "@planner/lib/matiere/regles";
import { etatTendances } from "@planner/lib/tendances";
import type { Tendances } from "@planner/lib/tendances/regles";
import { RESEAUX_ENGAGEMENT, RESEAUX_SOCIAUX, resteATraiter, type ActiviteVue, type CompteSuivi } from "@planner/lib/activites/regles";
import { listerContacts, listerEquipeDeLaMarque, type CompteEquipe, type ContactVue } from "@planner/lib/comptes";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { fichesGoogleDuClient, type FicheGoogleVue } from "@planner/lib/fiches-google/profil";
import { choixFiches } from "@planner/lib/fiches-google/chrome";
import { estFuseauValide, utcVersLocal } from "@planner/lib/dates";
import { ErreurMetier } from "@planner/lib/erreurs";
import { chargerFichesGoogle } from "@planner/lib/fiches-google/lecture";
import { comptesRelies, etatAds } from "@planner/lib/google-ads/connexion";
import { chargerAds, type StatistiquesAds } from "@planner/lib/google-ads/lecture";
import { COOKIE_RETOUR_YOUTUBE, lireRetourYoutube } from "@planner/lib/google/cookies";
import { formatDate, pluriel } from "@planner/lib/format";
import { lireFicheMarque } from "@planner/lib/fiche-marque";
import { planAvecEtats, type PlanVue } from "@planner/lib/plan-site";
import { referencementDuClient, type ReferencementVue } from "@planner/lib/referencement";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import type { FicheMarque } from "@planner/lib/fiche-marque/regles";
import { listerInspiration } from "@planner/lib/inspiration";
import type { CompteInspiration } from "@planner/lib/inspiration/regles";
import { ficheClient, listerLiensPartage, type LienPartageVue } from "@planner/lib/marques";
import { adresseCourte } from "@planner/lib/marques/regles";
import type { FenetreFiche } from "@planner/lib/marques/vues";
import { COOKIE_RETOUR_META, lireRetourMeta } from "@planner/lib/meta/cookies";
import { momentsDesCanaux, type MomentsCompte } from "@planner/lib/moments";
import { estAdmin } from "@planner/lib/permissions";
import { etatPoste, listerSessions } from "@planner/lib/poste";
import { listerMarques, listerPublications } from "@planner/lib/publications/requetes";
import type { PublicationVue } from "@planner/lib/publications/vues";
import { exigerEquipe } from "@planner/lib/session";
import { resumeClient } from "@planner/lib/resume-client/regles";
import { chargerResultats, type Resultats } from "@planner/lib/resultats/lecture";
import { lireCriteresStats } from "@planner/lib/statistiques/criteres";
import { chargerStatistiques, type Statistiques } from "@planner/lib/statistiques/lecture";

export const metadata: Metadata = { title: "Fiche client" };
/** Mettre une amélioration en ligne sur un site Netlify : une copie contrôlée, puis la vraie mise en ligne (section 83). */
export const maxDuration = 300;

const LECTURE_IMPOSSIBLE = "Recharge la page dans un instant. Si le message revient, préviens l'administrateur.";

/** Lit une liste annexe sans faire tomber toute la fiche si elle échoue. */
async function lireSansBloquer<T>(nom: string, lecture: () => Promise<T[]>): Promise<{ lignes: T[]; erreur: string | null }> {
  try {
    return { lignes: await lecture(), erreur: null };
  } catch (erreur) {
    if (erreur instanceof ErreurMetier) return { lignes: [], erreur: erreur.message };
    console.error(`[fiche client : ${nom}]`, erreur);
    return { lignes: [], erreur: LECTURE_IMPOSSIBLE };
  }
}

export default async function PageFicheClient({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    onglet?: string | string[];
    semaine?: string | string[];
  }>;
}) {
  const acteur = await exigerEquipe();
  const { id } = await params;
  const { onglet, semaine } = await searchParams;
  // Seuls les administrateurs voient « qui a accès » côté équipe (lecture réservée).
  const admin = estAdmin(acteur);

  // L'identifiant vient du navigateur : l'accès est revérifié par ficheClient.
  const fiche = await ficheClient(acteur, id);
  if (!fiche) notFound();
  const { marque, canaux } = fiche;

  // Calendrier du client : la semaine demandée (« ?semaine=2026-12-07 »), sinon la semaine en cours, dans son fuseau.
  const maintenant = new Date();
  const fuseau = estFuseauValide(marque.fuseau) ? marque.fuseau : FUSEAU_PAR_DEFAUT;
  const jourDemande = typeof semaine === "string" && estJourValide(semaine) ? semaine : jourDe(maintenant, fuseau);
  const jours = joursVisibles("semaine", jourDemande, fuseau);
  const bornes = bornesRequete(jours, fuseau);
  // Google Ads : sans l'annonce ni les recherches (l'écran complet les montre), et sans faire attendre la fiche.
  const ads: Promise<StatistiquesAds | null> = marque.archive
    ? Promise.resolve(null)
    : chargerAds(acteur, { ...lireCriteresStats({}), marqueId: marque.id }, maintenant, { detail: false }).catch((erreur: unknown) => {
        console.error("[fiche client : google ads]", erreur);
        return null;
      });
  const reseauxSociaux = canaux.filter((c) => c.actif && RESEAUX_SOCIAUX.includes(c.reseau));

  const [
    contacts,
    equipe,
    liens,
    marques,
    sessions,
    poste,
    temoins,
    activites,
    suivis,
    semainePubliee,
    moments,
    statistiques,
    etatGoogleAds,
    comptesAds,
    fichesGoogle,
    choixGoogle,
    inspiration,
    resultats,
    ficheMarque,
    etatsAgent,
    tendances,
    planSite,
    matiere,
    ficheGoogle,
    referencement,
  ] = await Promise.all([
    lireSansBloquer<ContactVue>("contacts", () => listerContacts(acteur, marque.id)),
    admin
      ? lireSansBloquer<CompteEquipe>("équipe", () => listerEquipeDeLaMarque(acteur, marque.id))
      : Promise.resolve({ lignes: [] as CompteEquipe[], erreur: null }),
    lireSansBloquer<LienPartageVue>("liens", () => listerLiensPartage(acteur, marque.id)),
    listerMarques(acteur, { avecArchives: true }),
    lireSansBloquer("fenêtres", () => listerSessions(acteur)),
    etatPoste(),
    cookies(),
    lireSansBloquer<ActiviteVue>("activités", () =>
      listerActivitesParColonne(acteur, {
        marqueId: marque.id,
        vue: "tout",
        limite: 300,
      }).then(avecReponsesProposees),
    ),
    lireSansBloquer<CompteSuivi>("suivi des activités", () => comptesSuivis(acteur, marque.id)),
    lireSansBloquer<PublicationVue>("calendrier", async () =>
      (
        await listerPublications(
          acteur,
          {
            marqueIds: [marque.id],
            du: bornes.du,
            au: bornes.au,
            ordre: "chronologique",
            parPage: LIMITE_PERIODE,
          },
          maintenant,
        )
      ).publications.filter((publication) => {
        const jour = jourLocalDe(publication);
        return jour !== null && jours.includes(jour);
      }),
    ),
    lireSansBloquer<MomentsCompte>("meilleurs moments", () =>
      momentsDesCanaux(
        reseauxSociaux.map((c) => ({
          id: c.id,
          reseau: c.reseau,
          libelle: c.libelle,
          fournisseur: c.fournisseur,
        })),
      ),
    ),
    lireSansBloquer<Statistiques>("statistiques", async () =>
      marque.archive ? [] : [await chargerStatistiques(acteur, { ...lireCriteresStats({}), marqueId: marque.id }, maintenant)],
    ),
    etatAds(),
    comptesRelies([marque.id]),
    marque.archive
      ? null
      : chargerFichesGoogle(acteur, { ...lireCriteresStats({}), marqueId: marque.id }, maintenant).catch((erreur: unknown) => {
          console.error("[fiche client : fiches google]", erreur);
          return null;
        }),
    canaux.some((c) => c.reseau === "GBP") ? choixFiches(acteur, marque.id) : null,
    lireSansBloquer<CompteInspiration>("inspiration", () => listerInspiration(acteur, marque.id)),
    lireSansBloquer<Resultats>("résultats", async () => {
      const lus = await chargerResultats(acteur, marque.id, 30, maintenant);
      return lus ? [lus] : [];
    }),
    lireSansBloquer<FicheMarque>("fiche de marque", async () => {
      const lue = await lireFicheMarque(acteur, marque.id);
      return lue ? [lue] : [];
    }),
    lireSansBloquer<EtatAgent>("agent", async () => {
      const lu = marque.archive ? null : await etatAgent(acteur, marque.id, maintenant);
      return lu ? [lu] : [];
    }),
    lireSansBloquer<Tendances>("tendances", async () => (marque.archive ? [] : [await etatTendances(acteur, marque.id)])),
    lireSansBloquer<PlanVue>("référencement et blog", async () => [await planAvecEtats(acteur, marque.id)]),
    // Section 65 : la « Matière du jour », seulement sur le compte de l'agence.
    lireSansBloquer<MatiereVue & { clients: { id: string; nom: string }[] }>("matière du jour", async () =>
      estMarqueAgence(marque.nom) && !marque.archive
        ? [{ ...(await matiereAvecUsage(acteur, marque.id, maintenant)), clients: await clientsRattachables(acteur) }]
        : [],
    ),
    lireSansBloquer<FicheGoogleVue>("fiche Google", async () => (canaux.some((c) => c.reseau === "GBP") ? fichesGoogleDuClient(acteur, marque.id) : [])),
    lireSansBloquer<ReferencementVue>("référencement mensuel", async () => (marque.archive ? [] : referencementDuClient(acteur, marque.id))),
  ]);
  // Fenêtres connectées des réseaux de ce client : elles servent au bouton « Synchroniser ».
  const reseauxDuClient = new Set(canaux.map((c) => c.reseau));
  const fenetres: FenetreFiche[] = sessions.lignes
    .filter((s) => reseauxDuClient.has(s.reseau))
    .map((s) => ({
      id: s.id,
      reseau: s.reseau,
      libelle: s.libelle,
      compte: s.compte,
      statut: s.statut,
      incident: s.incident,
      fenetreOuverte: s.fenetreOuverte,
      ordreEnAttente: s.ordreEnAttente,
      canalIds: s.canaux.map((c) => c.id),
    }));
  // Message laissé par l'écran d'accord de Meta ou de Google, quand la connexion est partie d'ici.
  const retourSynchro =
    lireRetourMeta(temoins.get(COOKIE_RETOUR_META)?.value) ?? lireRetourYoutube(temoins.get(COOKIE_RETOUR_YOUTUBE)?.value);
  const groupes = [...new Set(marques.map((m) => m.groupe).filter((g): g is string => Boolean(g)))].sort((a, b) =>
    a.localeCompare(b, "fr", { sensitivity: "base" }),
  );

  const canauxActifs = canaux.filter((c) => c.actif);
  // Google Ads compte comme un canal relié, même si l'on n'y publie pas (contrat, section 32).
  const compteAds = comptesAds.get(marque.id) ?? null;
  const nbRelies = canauxActifs.length + (compteAds ? 1 : 0);
  // Espace « Engagement » : les réseaux sociaux du client, avec leur réglage de suivi quand le passage est écrit.
  const suiviParCanal = new Map(suivis.lignes.map((s) => [s.canalId, s]));
  const comptesEngagement: CompteEngagement[] = canauxActifs
    .filter((c) => RESEAUX_ENGAGEMENT.includes(c.reseau))
    .map((c) => ({
      canalId: c.id,
      reseau: c.reseau,
      libelle: c.libelle,
      suivi: suiviParCanal.get(c.id) ?? null,
    }));
  const aTraiter = activites.lignes.filter(resteATraiter).length;
  const aReconnecter = canauxActifs.filter((c) => c.statutConnexion === "A_RECONNECTER").length;
  // Les onglets « Propositions » et « Tendances » existent pour tous les clients (demande d'Arthur, 18.12) ;
  // sans agent, « Propositions » montre de quoi le démarrer (contrat, sections 44 et 45).
  const agent = etatsAgent.lignes[0] ?? null;
  const aDecider = agent?.agent.propositions.filter((p) => p.statut === "a_decider" && !estPerimee(p, agent.maintenantLocal)).length ?? 0;
  const ongletDemande = lireOnglet(typeof onglet === "string" ? onglet : undefined);
  // Contrat, section 68 : ce qui tourne pour ce client, calculé à partir de ses vrais réglages.
  const aujourdhui = utcVersLocal(maintenant, marque.fuseau).slice(0, 10);
  const plan = planSite.erreur ? null : (planSite.lignes[0] ?? null);
  const siteSuivi = referencement.lignes.find((s) => s.actif) ?? referencement.lignes[0] ?? null;
  const resume = marque.archive
    ? null
    : resumeClient({
        maintenant,
        date: (iso) => formatDate(iso, marque.fuseau),
        agent: etatsAgent.erreur ? null : (agent?.agent ?? null),
        suivis: suivis.erreur
          ? null
          : suivis.lignes.map((s) => ({ pret: s.pret, actif: s.suivi.actif, passagesParJour: s.suivi.passagesParJour, reponsesProgrammees: s.suivi.reponses.length })),
        fichesGoogle: ficheGoogle.erreur
          ? null
          : ficheGoogle.lignes.map((f) => ({ reliee: f.reliee, luLe: f.luLe, revueLe: f.revueLe, aValider: f.modifs.filter((m) => m.statut === "a_valider").length })),
        plan: plan && {
          plan: plan.plan,
          sites: plan.sites.length,
          articlesPossibles: plan.sites.some((x) => x.actif && x.blogRegle && (!plan.plan?.blog?.canalId || x.id === plan.plan.blog.canalId)),
          prochainArticle: plan.lignes.filter((l) => l.etat !== "en_ligne" && l.date >= aujourdhui).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null,
        },
        travailSite: siteSuivi && {
          actif: siteSuivi.actif,
          relie: siteSuivi.relie,
          chez: siteSuivi.chez,
          revueLe: siteSuivi.revueLe,
          aValider: siteSuivi.modifs.filter((m) => m.statut === "a_valider").length,
          aFaire: siteSuivi.modifs.filter((m) => m.statut === "validee" || m.statut === "echec").length,
          seul: siteSuivi.mode === "auto",
        },
        resultats: resultats.erreur ? null : { suivis: resultats.lignes.length > 0, dernierBilan: resultats.lignes[0]?.bilans[0]?.jour ?? null },
        tendances: tendances.erreur || !tendances.lignes[0]
          ? null
          : { videos: tendances.lignes[0].videos.length, derniere: tendances.lignes[0].videos.map((v) => v.trouveeLe).sort().at(-1) ?? null },
        ficheMarque: ficheMarque.erreur ? null : { existe: ficheMarque.lignes.length > 0, relue: ficheMarque.lignes[0]?.relue ?? false },
      });
  const peutPublier = !marque.archive && canauxActifs.length > 0;

  return (
    <PageShell largeur="large">
      <EntetePage
        filAriane={<LienRetour href="/planner/clients">Clients</LienRetour>}
        titre={
          <span className="flex min-w-0 items-center gap-3">
            <AvatarMarque marque={marque} taille={44} />
            <span className="min-w-0 break-words">{marque.nom}</span>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {marque.archive && (
              <span className="inline-flex h-6 items-center gap-1 rounded-full bg-gold-50 px-2.5 text-xs font-bold text-gold-700">
                <Archive aria-hidden="true" className="size-3.5" />
                Archivé
              </span>
            )}
            {marque.groupe && <span>Groupe {marque.groupe}</span>}
            {marque.groupe && <span aria-hidden="true">·</span>}
            <span>{nbRelies === 0 ? "Aucun canal actif" : pluriel(nbRelies, "canal actif", "canaux actifs")}</span>
            {marque.siteWeb && (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={marque.siteWeb}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-w-0 items-center gap-1 font-bold text-info-700 underline-offset-4 hover:underline"
                >
                  <span className="truncate">{adresseCourte(marque.siteWeb)}</span>
                  <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                  <span className="sr-only">(nouvel onglet)</span>
                </a>
              </>
            )}
          </span>
        }
        actions={
          peutPublier && (
            <Link
              href={`/planner/publications/nouvelle?marque=${marque.id}`}
              aria-label="Nouvelle publication pour ce client"
              className={buttonVariants({ variant: "hero", size: "lg" })}
            >
              <Plus aria-hidden="true" />
              Nouvelle publication
            </Link>
          )
        }
      />

      {resume && <ResumeClient marqueId={marque.id} resume={resume} />}

      <ContratDuClient marqueId={marque.id} />

      {marque.archive && (
        <Encart teinte="or" icone={Archive} titre="Ce client est archivé" className="mb-5">
          Il n&apos;apparaît plus dans le calendrier ni dans l&apos;éditeur, et ses contacts ne le voient plus. Pour le rétablir, ouvre
          l&apos;onglet « Réglages » et choisis « Restaurer ce client ».
        </Encart>
      )}

      <OngletsFiche
        key={ongletDemande}
        initial={ongletDemande}
        onglets={[
          {
            id: "calendrier",
            libelle: "Calendrier",
            contenu: (
              <SemaineHoraire
                key={jours[0]}
                marque={{ id: marque.id, nom: marque.nom }}
                jours={jours}
                maintenantLocal={utcVersLocal(maintenant, fuseau)}
                publications={semainePubliee.lignes}
                moments={moments.lignes}
                baseSemaine={`/planner/clients/${marque.id}?semaine=`}
                jourPrecedent={ajouterJours(jours[0], -7)}
                jourSuivant={ajouterJours(jours[0], 7)}
                peutPublier={peutPublier}
                erreurLecture={semainePubliee.erreur}
              />
            ),
          },
          {
            id: "propositions" as const,
            libelle: "Propositions",
            compteur: agent ? aDecider : undefined,
            attention: aDecider > 0 ? pluriel(aDecider, "proposition à décider", "propositions à décider") : undefined,
            contenu: agent ? (
              <SectionAgent marqueId={marque.id} etat={agent} />
            ) : etatsAgent.erreur === null && !marque.archive ? (
              <DemarrerAgent marqueId={marque.id} ficheRelue={ficheMarque.lignes[0]?.relue === true} admin={admin} />
            ) : (
              <p className="text-sm text-muted-foreground">
                {marque.archive
                  ? "Ce client est archivé : il n'a pas d'agent."
                  : "L'agent de ce client n'a pas pu être lu. Recharge la page."}
              </p>
            ),
          },
          {
            id: "tendances" as const,
            libelle: "Tendances",
            contenu: (
              <SectionTendances
                marqueId={marque.id}
                tendances={tendances.lignes[0] ?? null}
                erreurLecture={tendances.erreur}
                sousHashtags={
                  estMarqueAgence(marque.nom) && !marque.archive ? (
                    <SectionMatiere
                      marqueId={marque.id}
                      lignes={matiere.lignes[0]?.lignes ?? []}
                      clients={matiere.lignes[0]?.clients ?? []}
                      aujourdhui={cleDuJour(maintenant)}
                      erreurLecture={matiere.erreur}
                    />
                  ) : null
                }
              />
            ),
          },
          {
            id: "statistiques",
            libelle: "Statistiques",
            libelleCourt: "Stats",
            contenu: (
              <SectionStatistiques
                marqueId={marque.id}
                marqueNom={marque.nom}
                stats={statistiques.lignes[0] ?? null}
                erreurLecture={statistiques.erreur}
                ads={ads}
                adsRelie={compteAds !== null}
                fiches={fichesGoogle}
                resultats={resultats.lignes[0] ?? null}
              />
            ),
          },
          {
            id: "marque",
            libelle: "Marque",
            attention: ficheMarque.lignes[0]?.relue === false ? "Fiche de marque à relire" : undefined,
            contenu: (
              <div className="flex flex-col gap-5">
                <SectionFicheMarque marqueId={marque.id} fiche={ficheMarque.lignes[0] ?? null} erreurLecture={ficheMarque.erreur} />
                <SectionPlanSite
                  marqueId={marque.id}
                  vue={planSite.lignes[0] ?? null}
                  aujourdhui={cleDuJour(maintenant)}
                  erreurLecture={planSite.erreur}
                />
                {(referencement.lignes.length > 0 || referencement.erreur) && <SectionReferencement marqueId={marque.id} sites={referencement.lignes} erreurLecture={referencement.erreur} />}
                {canaux.some((c) => c.reseau === "GBP") && <SectionFicheGoogle marqueId={marque.id} fiches={ficheGoogle.lignes} erreurLecture={ficheGoogle.erreur} />}
                <SectionInspiration marqueId={marque.id} comptes={inspiration.lignes} erreurLecture={inspiration.erreur} />
              </div>
            ),
          },
          {
            id: "canaux",
            libelle: "Canaux",
            compteur: nbRelies,
            attention: aReconnecter > 0 ? pluriel(aReconnecter, "canal à reconnecter", "canaux à reconnecter") : undefined,
            contenu: (
              <SectionCanaux
                marqueId={marque.id}
                marqueNom={marque.nom}
                canaux={canaux}
                fenetres={fenetres}
                posteEnLigne={poste.enLigne}
                retour={retourSynchro}
                avecAds={compteAds !== null}
                choixGoogle={choixGoogle}
                ligneAds={
                  <LigneGoogleAds marqueId={marque.id} marqueNom={marque.nom} etat={etatGoogleAds} compte={compteAds} admin={admin} />
                }
              />
            ),
          },
          {
            id: "engagement",
            libelle: "Engagement",
            compteur: activites.erreur || comptesEngagement.length === 0 ? undefined : aTraiter,
            contenu: (
              <SectionEngagement
                marqueNom={marque.nom}
                comptes={comptesEngagement}
                activites={activites.lignes}
                erreurLecture={activites.erreur ?? suivis.erreur}
              />
            ),
          },
          {
            id: "reglages",
            libelle: "Réglages",
            compteur: contacts.erreur || contacts.lignes.length === 0 ? undefined : contacts.lignes.length,
            contenu: (
              <div className="flex flex-col gap-5">
                <SectionAcces
                  marqueId={marque.id}
                  nomClient={marque.nom}
                  archive={marque.archive}
                  peutInviterEquipe={admin}
                  equipe={admin ? equipe.lignes : null}
                  equipeErreur={equipe.erreur}
                  contacts={contacts.lignes}
                  contactsErreur={contacts.erreur}
                  liens={liens.lignes}
                  liensErreur={liens.erreur}
                />
                <SectionReglages
                  marque={marque}
                  groupes={groupes}
                  nbCanaux={canaux.length}
                  nbContacts={contacts.lignes.length}
                  nbProgrammees={fiche.nbProgrammees}
                  supprimable={fiche.supprimable}
                />
              </div>
            ),
          },
        ]}
      />
    </PageShell>
  );
}
