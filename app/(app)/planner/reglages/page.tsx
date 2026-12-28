import { Settings } from "lucide-react";
import type { Metadata } from "next";

import { EntetePage } from "@planner/components/commun/entete-page";
import { PageShell } from "@planner/components/commun/page-shell";
import { NavigationReglages } from "@planner/components/pilotage/navigation-reglages";
import { CarteJournalActivite } from "@planner/components/pilotage/section-activite";
import { CarteConnecteur } from "@planner/components/pilotage/section-connecteur";
import { CarteDonnees } from "@planner/components/pilotage/section-donnees";
import { CarteJournalEmails, CarteModeEmail } from "@planner/components/pilotage/section-emails";
import { CarteModePublication, CarteMoteurs } from "@planner/components/pilotage/section-publication";
import { CarteSysteme } from "@planner/components/pilotage/section-systeme";
import type { ModePublication } from "@planner/lib/mode";
import {
  lirePage,
  lireParametre,
  lireSection,
  type SectionReglages,
} from "@planner/lib/pilotage/liens";
import { lireEtatDesMoteurs } from "@planner/lib/pilotage/moteur";
import { etatSysteme } from "@planner/lib/pilotage/systeme";
import {
  chiffresDonnees,
  choixFiltresActivite,
  journalActivite,
  journalEmails,
} from "@planner/lib/pilotage/reglages";
import { urlApplication } from "@planner/lib/config";
import { etatCleConnecteur } from "@planner/lib/connecteur/cle";
import { etatReveil } from "@planner/lib/creation/reveil";
import { etatReglages } from "@planner/lib/reglages";
import type { ActeurConnecte } from "@planner/lib/session";
import { exigerAdmin } from "@planner/lib/session";

import { ApercuEmail } from "./apercu-email";
import { BoutonMoteur } from "./bouton-moteur";
import { ChoixModeEmail, ChoixModePublication } from "./choix-modes";
import { CleConnecteur } from "./cle-connecteur";
import { CodeCreation } from "./code-creation";

export const metadata: Metadata = { title: "Réglages" };

type Parametres = Record<string, string | string[] | undefined>;

const DESCRIPTIONS: Record<SectionReglages, string> = {
  publication: "Ce qui part vraiment sur les réseaux, et le moteur qui s'en charge.",
  emails: "Ce qui est envoyé aux clients et à l'équipe.",
  connecteur: "Laisser Claude préparer et programmer des publications dans le Planner, à ta place.",
  systeme: "Ce qui tourne sur l'ordinateur du Planner, et ce qui est à l'arrêt.",
  activite: "Qui a fait quoi dans l'outil.",
  donnees: "Ce que contient l'outil, en chiffres.",
};

const NOTE_BOUTON: Record<ModePublication, string> = {
  simulation:
    "Il traite tout de suite ce qui est dû, sans attendre la prochaine minute. En mode simulation, rien ne sort sur les réseaux.",
  brouillon:
    "Il traite tout de suite ce qui est dû, sans attendre la prochaine minute. En mode essai à blanc, tout est rempli dans la fenêtre du compte sans être publié.",
  reel: "Il traite tout de suite ce qui est dû, sans attendre la prochaine minute : les publications dont l'heure est arrivée partent pour de vrai.",
};

/**
 * Réglages, réservés à l'administrateur (un collaborateur est renvoyé au
 * tableau de bord). Six sections, choisies par `?section=` : publication
 * (mode et moteurs), e-mails, connecteur Claude, système, journal d'activité,
 * données. Chaque lecture de
 * lib/pilotage revérifie elle-même que l'acteur est l'administrateur.
 */
export default async function PageReglages({
  searchParams,
}: {
  searchParams: Promise<Parametres>;
}) {
  const acteur = await exigerAdmin();
  const parametres = await searchParams;
  const section = lireSection(parametres.section);

  return (
    <PageShell largeur="large">
      <EntetePage
        titre="Réglages"
        description={DESCRIPTIONS[section]}
        icone={Settings}
        teinte="or"
      />
      <NavigationReglages active={section} />
      <div className="flex flex-col gap-5">
        {section === "publication" && <SectionPublication acteur={acteur} />}
        {section === "emails" && <SectionEmails acteur={acteur} parametres={parametres} />}
        {section === "connecteur" && <SectionConnecteur acteur={acteur} />}
        {section === "systeme" && <SectionSysteme acteur={acteur} />}
        {section === "activite" && <SectionActivite acteur={acteur} parametres={parametres} />}
        {section === "donnees" && <SectionDonnees acteur={acteur} />}
      </div>
    </PageShell>
  );
}

async function SectionPublication({ acteur }: { acteur: ActeurConnecte }) {
  const [{ publication }, etat] = await Promise.all([etatReglages(acteur), lireEtatDesMoteurs(acteur)]);
  const mode = publication.mode;
  return (
    <>
      <CarteModePublication
        mode={mode}
        choix={
          <ChoixModePublication
            actif={mode}
            origine={publication.origine}
            programmees={publication.programmees}
          />
        }
      />
      <CarteMoteurs etat={etat} bouton={<BoutonMoteur note={NOTE_BOUTON[mode]} />} />
    </>
  );
}

async function SectionEmails({
  acteur,
  parametres,
}: {
  acteur: ActeurConnecte;
  parametres: Parametres;
}) {
  const { emails } = await etatReglages(acteur);
  const mode = emails.mode;
  const journal = await journalEmails(acteur, { page: lirePage(parametres.page) });
  return (
    <>
      <CarteModeEmail
        mode={mode}
        choix={
          <ChoixModeEmail actif={mode} origine={emails.origine} clePresente={emails.clePresente} />
        }
      />
      <CarteJournalEmails
        journal={journal}
        mode={mode}
        apercu={(email) => <ApercuEmail id={email.id} sujet={email.sujet || "(sans sujet)"} />}
      />
    </>
  );
}

async function SectionActivite({
  acteur,
  parametres,
}: {
  acteur: ActeurConnecte;
  parametres: Parametres;
}) {
  const filtres = {
    client: lireParametre(parametres.client, 80),
    personne: lireParametre(parametres.personne, 80),
    suite: lireParametre(parametres.suite, 120),
  };
  const [journal, choix] = await Promise.all([
    journalActivite(acteur, {
      marqueId: filtres.client,
      personne: filtres.personne,
      curseur: filtres.suite,
    }),
    choixFiltresActivite(acteur),
  ]);
  return <CarteJournalActivite journal={journal} choix={choix} filtres={filtres} />;
}

async function SectionConnecteur({ acteur }: { acteur: ActeurConnecte }) {
  const [etat, reveil] = await Promise.all([etatCleConnecteur(acteur), etatReveil(acteur)]);
  const adresse = `${urlApplication()}/api/mcp`;
  return (
    <>
      <CarteConnecteur
        active={etat.existe}
        cle={<CleConnecteur etat={etat} adresse={adresse} />}
      />
      {reveil.tache && <CodeCreation tache={reveil.tache} pret={reveil.pret} />}
    </>
  );
}

async function SectionSysteme({ acteur }: { acteur: ActeurConnecte }) {
  return <CarteSysteme etat={await etatSysteme(acteur)} />;
}

async function SectionDonnees({ acteur }: { acteur: ActeurConnecte }) {
  const chiffres = await chiffresDonnees(acteur);
  return <CarteDonnees chiffres={chiffres} />;
}
