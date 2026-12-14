import Link from "next/link";

import { PortalHeader } from "@/components/portal/portal-header";
import { chargerStatsPlanner, type CompteMois, type SiteMois } from "@/lib/planner-stats";
import { RESEAU_LABEL, derniersMois, ecart, evolution, libelleMois, nombre } from "@/lib/portal-stats";
import { requirePortalClient } from "@/lib/portal-session";

/**
 * Espace client - « Mes statistiques » : chiffres du mois, relevés par le MYC
 * Planner (réseaux sociaux, recherche Google du site), face au mois d'avant.
 * Peu de chiffres, lisibles d'un coup d'oeil.
 */
export default async function PortalStatistiques({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string | string[] }>;
}) {
  const client = await requirePortalClient();
  const choix = derniersMois(new Date(), 6);
  const demande = (await searchParams).mois;
  const mois = typeof demande === "string" && choix.includes(demande) ? demande : choix[0];
  const stats = await chargerStatsPlanner(client.prospectId, mois);

  return (
    <div className="flex flex-col gap-6">
      <PortalHeader
        raisonSociale={client.raisonSociale}
        email={client.email}
        active="statistiques"
        preview={client.preview}
      />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Mes statistiques</h2>
          <p className="text-sm text-muted-foreground first-letter:uppercase">
            {libelleMois(mois)}
            {stats.etat === "ok" && mois === choix[0] && " (mois en cours)"}
          </p>
        </div>
        <nav aria-label="Choisir le mois" className="flex flex-wrap gap-1.5 text-xs">
          {choix.map((m) => (
            <Link
              key={m}
              href={m === choix[0] ? "/espace-client/statistiques" : `/espace-client/statistiques?mois=${m}`}
              className={
                m === mois
                  ? "rounded-full bg-foreground px-2.5 py-1 font-medium text-background"
                  : "rounded-full border border-border px-2.5 py-1 hover:bg-muted"
              }
            >
              {libelleMois(m).replace(/ \d{4}$/, "")}
            </Link>
          ))}
        </nav>
      </div>

      {stats.etat === "indisponible" ? (
        <Vide>Vos statistiques sont momentanément indisponibles. Réessayez dans quelques minutes.</Vide>
      ) : stats.etat === "non_relie" || !stats.suivi ? (
        <Vide>
          Nous mettons en place le suivi de vos statistiques. Elles apparaîtront ici dès que vos comptes
          seront reliés.
        </Vide>
      ) : (
        <>
          {stats.sites.length > 0 && (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-muted-foreground">Votre site dans Google</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {stats.sites.map((s) => (
                  <CarteSite key={s.libelle} site={s} />
                ))}
              </div>
            </section>
          )}
          {stats.comptes.length > 0 && (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-muted-foreground">Vos réseaux sociaux</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {stats.comptes.map((c) => (
                  <CarteCompte key={`${c.reseau}-${c.libelle}`} compte={c} />
                ))}
              </div>
            </section>
          )}
          <p className="text-xs text-muted-foreground">
            Chiffres relevés chaque jour par MakeYourCom. Les données de recherche Google arrivent avec deux à
            trois jours de décalage.
          </p>
        </>
      )}
    </div>
  );
}

function Vide({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">{children}</p>;
}

function Chiffre({ label, valeur, delta }: { label: string; valeur: string; delta?: string | null }) {
  const positif = delta?.startsWith("+");
  return (
    <div className="flex flex-col">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-bold tabular-nums">{valeur}</span>
      {delta && (
        <span className={`text-xs font-medium ${positif ? "text-green-700" : "text-muted-foreground"}`}>{delta}</span>
      )}
    </div>
  );
}

function pourcent(p: number | null): string | null {
  if (p === null || p === 0) return null;
  return `${p > 0 ? "+" : ""}${p}% vs mois précédent`;
}

function CarteCompte({ compte: c }: { compte: CompteMois }) {
  return (
    <article className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {RESEAU_LABEL[c.reseau] ?? c.reseau}
        </p>
        <h4 className="font-semibold">{c.libelle}</h4>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Chiffre
          label="Abonnés"
          valeur={nombre(c.abonnes)}
          delta={ecart(c.evolutionAbonnes) ? `${ecart(c.evolutionAbonnes)} ce mois` : null}
        />
        {c.vues !== null && (
          <Chiffre label="Vues" valeur={nombre(c.vues)} delta={pourcent(evolution(c.vues, c.avant?.vues))} />
        )}
        {c.interactions !== null && (
          <Chiffre
            label="Interactions"
            valeur={nombre(c.interactions)}
            delta={pourcent(evolution(c.interactions, c.avant?.interactions))}
          />
        )}
      </div>
      {c.publications > 0 && (
        <p className="text-xs text-muted-foreground">
          {c.publications} publication{c.publications > 1 ? "s" : ""} ce mois
        </p>
      )}
    </article>
  );
}

function CarteSite({ site: s }: { site: SiteMois }) {
  return (
    <article className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Recherche Google</p>
        <h4 className="font-semibold">{s.libelle}</h4>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Chiffre label="Clics" valeur={nombre(s.clics)} delta={pourcent(evolution(s.clics, s.avant?.clics))} />
        <Chiffre
          label="Apparitions"
          valeur={nombre(s.impressions)}
          delta={pourcent(evolution(s.impressions, s.avant?.impressions))}
        />
        <Chiffre
          label="Position moy."
          valeur={s.position === null ? "-" : s.position.toFixed(1)}
          delta={
            s.position !== null && s.avant?.position != null && s.avant.position !== s.position
              ? s.position < s.avant.position
                ? `+${(s.avant.position - s.position).toFixed(1)} place(s)`
                : `-${(s.position - s.avant.position).toFixed(1)} place(s)`
              : null
          }
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Clics : visites venues des résultats Google. Apparitions : nombre de fois où le site s&apos;est affiché.
      </p>
    </article>
  );
}
