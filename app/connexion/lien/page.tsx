import type { Metadata } from "next";

import { LogoProduit } from "@planner/components/brand/logo";
import { LienRetour } from "@planner/components/commun/lien-retour";
import { SchemaJeton } from "@planner/lib/auth/schemas";
import { apercuJeton } from "@planner/lib/comptes";

import { FormulaireLien } from "../formulaire-lien";
import { lireSuite } from "../retour";
import { ChoixMotDePasse, EntreeParLien } from "./entree";
import { LienRefuse } from "./lien-refuse";

export const metadata: Metadata = {
  title: "Lien de connexion",
  // Le jeton est dans l'adresse : elle ne doit pas fuiter vers d'autres sites.
  referrer: "no-referrer",
};

/**
 * Page d'arrivée d'un lien de connexion ou d'invitation.
 *
 *   /connexion/lien?jeton=…&suite=/espace/abc
 *
 * Afficher cette page ne consomme JAMAIS le lien (les messageries ouvrent les
 * liens pour les prévisualiser) : elle dit qui va se connecter et propose un
 * seul bouton. Le lien est consommé au clic, par le fournisseur NextAuth
 * « lien ».
 *
 *  - contact client : « Se connecter » ;
 *  - membre de l'équipe invité : choix du mot de passe, puis connexion ;
 *  - lien inconnu, déjà utilisé ou expiré : une phrase, et de quoi en
 *    redemander un ;
 *  - sans jeton dans l'adresse : demande d'un lien.
 */
export default async function PageLienConnexion({
  searchParams,
}: {
  searchParams: Promise<{ jeton?: string | string[]; suite?: string | string[] }>;
}) {
  const parametres = await searchParams;
  const suite = lireSuite(parametres.suite);
  const avecJeton = parametres.jeton !== undefined;
  const lu = SchemaJeton.safeParse({ jeton: parametres.jeton });
  const jeton = lu.success ? lu.data.jeton : null;
  const apercu = jeton ? await apercuJeton(jeton) : null;

  let contenu: React.ReactNode;
  if (!avecJeton) {
    contenu = (
      <div className="space-y-5">
        <div>
          <h1 className="font-display text-2xl leading-tight font-extrabold tracking-[-0.02em]">
            Recevoir un lien de connexion
          </h1>
          <p className="mt-2 text-sm leading-relaxed font-medium text-muted-foreground">
            Indiquez votre adresse : vous recevrez un lien pour ouvrir votre espace, sans mot de
            passe.
          </p>
        </div>
        <FormulaireLien suite={suite} />
      </div>
    );
  } else if (!jeton || !apercu) {
    contenu = <LienRefuse motif="inconnu" equipe={null} suite={suite} />;
  } else if (apercu.etat === "refuse") {
    contenu = <LienRefuse motif={apercu.motif} equipe={apercu.equipe} suite={suite} />;
  } else if (apercu.motDePasseAChoisir) {
    contenu = (
      <ChoixMotDePasse
        jeton={jeton}
        suite={suite}
        nom={apercu.nom}
        premiereActivation={apercu.premiereActivation}
      />
    );
  } else {
    contenu = (
      <EntreeParLien
        jeton={jeton}
        suite={suite}
        nom={apercu.nom}
        equipe={apercu.role !== "CLIENT"}
      />
    );
  }

  return (
    <main className="flex min-h-dvh flex-col items-center bg-ground px-4 py-8 text-foreground sm:py-12">
      <LogoProduit size={36} />
      <div className="mt-8 w-full max-w-md">
        <div className="rounded-[20px] border border-border bg-card p-6 shadow-arena sm:p-8">
          {contenu}
        </div>
        <div className="mt-4 flex justify-center">
          <LienRetour href="/connexion">Retour à la connexion</LienRetour>
        </div>
      </div>
    </main>
  );
}
