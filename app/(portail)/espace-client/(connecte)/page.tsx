import { CalendarClock, ChartColumn, CircleCheck, Hourglass, ListChecks, MessageCircleQuestion } from "lucide-react";
import { Suspense } from "react";

import { BlocEnLecture, LienBloc, LignesAccueil } from "@/components/portal/accueil";
import { ChiffresCles } from "@/components/portal/statistiques-marque";
import { chargerEspaces, type EspacePlanner } from "@/lib/planner-espace";
import { aRepondre, aValider, aVenir } from "@/lib/portal-accueil";
import { planningsBlog, type PlanningBlog } from "@/lib/portal-blog";
import { compteDeLaPersonne } from "@/lib/portal-comptes";
import type { PerimetreClient } from "@/lib/portal-groupe-regles";
import { requirePortalClient } from "@/lib/portal-session";
import { chargerStatsDuGroupe, chargerStatsDuMois, marquesDuClient } from "@/lib/portal-statistiques";
import { libelleMois, moisParDefaut, periodeDuMois } from "@/lib/portal-stats";
import { CarteSection } from "@planner/components/commun/carte-section";
import { CeQuiAEteFait } from "@planner/components/statistiques/ce-qui-a-ete-fait";
import { cleDuJour } from "@planner/lib/statistiques/calcul";

/** Au-delà, la page de la rubrique prend le relais. */
const LIGNES = 3;
const FAIT = 4;

/**
 * Espace client - « Accueil », la première page après la connexion : ce que le
 * client doit valider, ce qui vient, ses chiffres du mois et le travail fait.
 * Chaque bloc arrive à son rythme et mène à sa rubrique.
 */
export default async function PortalAccueil() {
  const client = await requirePortalClient();
  const espace = chargerEspaces(client.regardees, null);
  const plannings = planningsBlog(client.regardees).catch((erreur: unknown) => {
    console.error("[espace client : accueil, blog]", erreur);
    return [] as PlanningBlog[];
  });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold">{client.nom ? `Bonjour ${client.nom}` : "Bienvenue"}</h1>
          <p className="text-sm text-muted-foreground">L&apos;essentiel de votre communication, en un coup d&apos;œil.</p>
        </div>
        <LienBloc href="/espace-client/demandes">Demander une modification</LienBloc>
      </div>

      <Suspense fallback={<BlocEnLecture>Lecture de vos publications…</BlocEnLecture>}>
        <Publications espace={espace} plannings={plannings} personne={client.nom} />
      </Suspense>
      <Suspense fallback={<BlocEnLecture>Lecture de vos chiffres…</BlocEnLecture>}>
        <Mois entreprises={client.pourStatistiques} />
      </Suspense>
    </div>
  );
}

async function Publications({ espace, plannings, personne }: { espace: Promise<EspacePlanner>; plannings: Promise<PlanningBlog[]>; personne: string | null }) {
  const [lu, blog, maintenant] = await Promise.all([espace, plannings, new Date()]);
  if (lu.etat !== "ok") {
    return (
      <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
        Vos publications ne peuvent pas être affichées pour le moment. Réessayez dans quelques minutes.
      </p>
    );
  }
  const marques = lu.marques.filter((m) => !m.accesCoupe);
  if (marques.length === 0) {
    return (
      <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
        Nous mettons votre espace en place. Vos publications, vos chiffres et notre travail apparaîtront ici.
      </p>
    );
  }
  const attente = aValider(marques, blog);
  const questions = aRepondre(marques);
  // Son compte et celui de l'entreprise : deux listes, jamais mélangées.
  const mien = compteDeLaPersonne(marques, personne);
  const du = (ids: string[]) => aVenir(marques.filter((m) => ids.includes(m.id)), blog.filter((b) => ids.includes(b.marqueId)), maintenant);
  const programmes = mien
    ? [
        { titre: "À venir sur votre compte", marqueId: mien.id, suite: du([mien.id]) },
        ...marques.filter((m) => m !== mien).map((m) => ({ titre: `À venir pour l'entreprise, ${m.nom}`, marqueId: m.id, suite: du([m.id]) })),
      ]
    : [{ titre: "À venir", marqueId: null, suite: aVenir(marques, blog, maintenant) }];
  return (
    <>
      {questions.length > 0 && (
        <CarteSection
          titre="Votre réponse est attendue"
          icone={MessageCircleQuestion}
          teinte="bleu"
          description="Il nous manque une précision pour terminer votre correction"
          classeContenu="flex flex-col gap-4"
        >
          <LignesAccueil lignes={questions} />
        </CarteSection>
      )}

      {attente.length === 0 ? questions.length === 0 && (
        <p className="flex items-center gap-2.5 rounded-[14px] bg-win-50 px-4 py-3 text-sm font-semibold text-win-700">
          <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
          {marques.some((m) => m.validationRequise) ? "Rien à valider : tout est à jour." : "Rien à faire de votre côté : tout est à jour."}
        </p>
      ) : (
        <CarteSection
          titre="À valider"
          icone={Hourglass}
          teinte="coral"
          description={attente.length > 1 ? `${attente.length} contenus attendent votre avis` : "Un contenu attend votre avis"}
          classeContenu="flex flex-col gap-4"
        >
          <LignesAccueil lignes={attente.slice(0, LIGNES)} />
          <LienBloc href="/espace-client/publications?onglet=a-valider" principal>
            {attente.length > LIGNES ? `Voir les ${attente.length} contenus à valider` : "Voir et valider"}
          </LienBloc>
        </CarteSection>
      )}

      {programmes.map(({ titre, marqueId, suite }) => (
        <CarteSection key={titre} titre={titre} icone={CalendarClock} teinte="bleu" classeContenu="flex flex-col gap-4">
          {suite.length === 0 ? (
            <p className="text-sm text-muted-foreground">Rien de programmé pour le moment.</p>
          ) : (
            <>
              <LignesAccueil lignes={suite.slice(0, LIGNES)} />
              {suite.length > LIGNES && (
                <LienBloc
                  href={
                    suite.every((l) => l.detail.endsWith("Article de blog"))
                      ? "/espace-client/blog"
                      : `/espace-client/publications?onglet=programmees${marqueId ? `&marque=${marqueId}` : ""}`
                  }
                >
                  Voir tout le programme
                </LienBloc>
              )}
            </>
          )}
        </CarteSection>
      ))}
    </>
  );
}

async function Mois({ entreprises }: { entreprises: PerimetreClient[] }) {
  const maintenant = new Date();
  const aujourdhui = cleDuJour(maintenant);
  const mois = moisParDefaut(aujourdhui);
  const stats = await marquesDuClient(entreprises)
    .then((marques) =>
      marques.length === 0
        ? null
        : marques.length === 1
          ? chargerStatsDuMois(marques[0].id, mois, aujourdhui, maintenant)
          : chargerStatsDuGroupe(marques, mois, aujourdhui, maintenant),
    )
    .catch((erreur: unknown) => {
      console.error("[espace client : accueil, chiffres]", erreur);
      return null;
    });
  if (!stats) return null;
  const nom = libelleMois(mois);
  const { enCours } = periodeDuMois(mois, aujourdhui);
  const chiffres = stats.comptes.length > 0 || stats.totaux.clics !== null;
  return (
    <>
      {chiffres && (
        <CarteSection
          titre="Vos chiffres"
          icone={ChartColumn}
          teinte="violet"
          description={<span className="inline-block first-letter:uppercase">{`${nom}${enCours ? " (mois en cours)" : ""}`}</span>}
          classeContenu="flex flex-col gap-4"
        >
          <ChiffresCles totaux={stats.totaux} avecComptes={stats.comptes.length > 0} />
          <LienBloc href="/espace-client/statistiques">Voir toutes mes statistiques</LienBloc>
        </CarteSection>
      )}
      {stats.fait.length > 0 ? (
        <div className="flex flex-col gap-3">
          <CeQuiAEteFait lignes={stats.fait.slice(0, FAIT)} periode={nom} />
          {stats.fait.length > FAIT && <LienBloc href="/espace-client/statistiques#fait">{`Voir les ${stats.fait.length} actions du mois`}</LienBloc>}
        </div>
      ) : (
        <CarteSection titre="Ce qui a été fait" icone={ListChecks} teinte="vert">
          <p className="text-sm text-muted-foreground">Notre travail du mois s&apos;affichera ici au fur et à mesure.</p>
        </CarteSection>
      )}
    </>
  );
}
