import type { Metadata } from "next";

import { LogoProduit } from "@planner/components/brand/logo";
import { NOM_AGENCE } from "@planner/lib/constants";

import { FormulaireConnexion } from "./formulaire";
import { FormulaireLien } from "./formulaire-lien";
import { lireRetour } from "./retour";

export const metadata: Metadata = { title: "Connexion" };

const ETAPES: { titre: string; detail: string }[] = [
  { titre: "Préparer", detail: "Texte, médias, réseaux et date" },
  { titre: "Faire valider", detail: "Le client approuve en un clic" },
  { titre: "Publier", detail: "Au bon moment, sur chaque réseau" },
  { titre: "Suivre", detail: "Ce qui est parti, ce qui bloque" },
];

/**
 * Connexion : panneau de marque navy et formulaire clair (gabarit du CRM).
 * L'équipe entre avec un mot de passe ; les clients reçoivent un lien.
 *
 * `?callbackUrl=` : page demandée avant la connexion. Elle est reprise par les
 * deux formulaires, à condition d'être une page de ce site.
 */
export default async function PageConnexion({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
}) {
  const { callbackUrl } = await searchParams;
  const suite = await lireRetour(callbackUrl);

  return (
    <main className="min-h-dvh bg-ground text-foreground lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* Panneau de marque */}
      <section
        aria-label={NOM_AGENCE}
        className="relative isolate flex flex-col overflow-hidden bg-gradient-navy px-5 pt-6 pb-8 text-white sm:px-10 sm:pt-8 sm:pb-10 lg:min-h-dvh lg:px-14 lg:py-12"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-48 -right-40 -z-10 size-[560px] rounded-full border-[72px] border-coral-400/10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-36 -left-24 -z-10 size-80 rounded-full border-[44px] border-lvl-500/15"
        />

        <LogoProduit tone="dark" size={44} />

        <div className="mt-7 flex flex-col gap-5 sm:mt-10 lg:my-auto lg:gap-7">
          <p className="font-display text-[30px] leading-[1.05] font-extrabold tracking-[-0.02em] sm:text-[44px] lg:text-[52px]">
            Préparer. Faire valider. <span className="text-coral-400">Publier au bon moment.</span>
          </p>

          <p className="max-w-xl text-[15px] leading-relaxed text-navy-200">
            Les publications de tous les clients de {NOM_AGENCE}, au même endroit.
          </p>

          <ul className="hidden grid-cols-2 gap-2.5 sm:grid lg:max-w-xl">
            {ETAPES.map((etape) => (
              <li
                key={etape.titre}
                className="flex flex-col gap-0.5 rounded-[14px] border border-white/12 bg-white/[0.06] px-3.5 py-3"
              >
                <span className="text-[13px] font-extrabold text-white">{etape.titre}</span>
                <span className="text-xs font-semibold text-navy-200">{etape.detail}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-8 hidden text-xs font-semibold text-navy-300 lg:block">{NOM_AGENCE}</p>
      </section>

      {/* Formulaire */}
      <section className="flex items-start justify-center px-4 py-8 sm:px-6 sm:py-12 lg:items-center">
        <div className="w-full max-w-md">
          <div className="rounded-[20px] border border-border bg-card p-6 shadow-arena sm:p-8">
            <h1 className="font-display text-[28px] leading-tight font-extrabold tracking-[-0.02em]">
              Connexion
            </h1>
            <p className="mt-1.5 text-sm font-medium text-muted-foreground">
              Accès de l&apos;équipe, avec l&apos;adresse e-mail et le mot de passe.
            </p>

            <div className="mt-6">
              <FormulaireConnexion suite={suite} />
            </div>

            <p className="mt-5 text-center text-xs font-medium text-muted-foreground">
              Code de double authentification ? <a href="/login" className="font-bold underline">Passe par ici</a>. Mot de passe oublié ? L&apos;administrateur peut envoyer un lien pour en choisir un
              nouveau.
            </p>
          </div>

          {/* Accès des clients : lien de connexion, sans mot de passe. */}
          <section
            aria-labelledby="titre-acces-client"
            className="mt-4 rounded-[20px] border border-border-strong bg-card p-6 sm:p-8"
          >
            <h2
              id="titre-acces-client"
              className="font-display text-xl leading-tight font-extrabold tracking-[-0.02em]"
            >
              Vous êtes client ?
            </h2>
            <p className="mt-1.5 text-sm font-medium text-muted-foreground">
              Recevez un lien de connexion par e-mail. Aucun mot de passe n&apos;est nécessaire.
            </p>
            <div className="mt-5">
              <FormulaireLien suite={suite} />
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}
