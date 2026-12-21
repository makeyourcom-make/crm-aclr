import Link from "next/link";

import { ColonnesActivite } from "@/components/portal/activites-client";
import { chargerActivitesClient } from "@/lib/portal-activites";
import { requirePortalClient } from "@/lib/portal-session";
import { cn } from "@/lib/utils";

const BASE = "/espace-client/activite";

/**
 * Espace client - « Mon activité » : les avis, les commentaires et les nouveaux
 * abonnés du client. Il répond, s'abonne en retour ou ignore, comme l'équipe
 * dans l'écran « Activité » : c'est la même liste.
 */
export default async function PortalActivite({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string | string[]; marque?: string | string[] }>;
}) {
  const client = await requirePortalClient();
  const parametres = await searchParams;
  const vue = parametres.vue === "tout" ? "tout" : "a_traiter";
  const demandee = typeof parametres.marque === "string" ? parametres.marque : null;

  const lu = await chargerActivitesClient(client.prospectId, { marqueId: demandee, vue }).catch((erreur: unknown) => {
    console.error("[espace client : activité]", erreur);
    return null;
  });
  const marque = lu?.marques.find((m) => m.id === demandee) ?? null;
  const adresse = (v: "a_traiter" | "tout", marqueId: string | null) => {
    const p = new URLSearchParams();
    if (v === "tout") p.set("vue", "tout");
    if (marqueId) p.set("marque", marqueId);
    const suite = p.toString();
    return suite ? `${BASE}?${suite}` : BASE;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold">Mon activité</h1>
          <p className="text-sm text-muted-foreground">
            Vos avis, vos commentaires et vos nouveaux abonnés. Répondez ou ignorez : nous envoyons vos réponses sur
            chaque réseau.
          </p>
        </div>
        {lu && lu.marques.length > 1 && (
          <nav aria-label="Choisir l'entité" className="flex flex-wrap gap-2">
            <Pastille href={adresse(vue, null)} actif={!marque}>
              Tout le groupe
            </Pastille>
            {lu.marques.map((m) => (
              <Pastille key={m.id} href={adresse(vue, m.id)} actif={m.id === marque?.id}>
                {m.nom}
              </Pastille>
            ))}
          </nav>
        )}
        {lu && lu.marques.length > 0 && (
          <nav aria-label="Choisir la liste" className="flex flex-wrap gap-2">
            <Pastille href={adresse("a_traiter", marque?.id ?? null)} actif={vue === "a_traiter"}>
              À traiter
            </Pastille>
            <Pastille href={adresse("tout", marque?.id ?? null)} actif={vue === "tout"}>
              Tout
            </Pastille>
          </nav>
        )}
      </div>

      {!lu ? (
        <Vide>Votre activité est momentanément indisponible. Réessayez dans quelques minutes.</Vide>
      ) : lu.marques.length === 0 ? (
        <Vide>Vos avis et commentaires apparaîtront ici dès que vos comptes seront reliés.</Vide>
      ) : (
        <>
          {lu.enPause.length > 0 && (
            <Vide>
              Réponses en pause pour le moment : {lu.enPause.join(", ")}. Notre équipe s&apos;en occupe, vous n&apos;avez
              rien à faire.
            </Vide>
          )}
          <ColonnesActivite
            activites={lu.activites}
            plusieurs={lu.marques.length > 1 && !marque}
            tout={vue === "tout"}
            lectureSeule={client.preview}
          />
          <p className="text-xs text-muted-foreground">Vos comptes sont relus automatiquement chaque jour.</p>
        </>
      )}
    </div>
  );
}

function Pastille({ href, actif, children }: { href: string; actif: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={actif ? "true" : undefined}
      className={cn(
        "inline-flex min-h-9 items-center rounded-full px-3.5 text-[13px] font-semibold outline-none focus-visible:ring-4 focus-visible:ring-navy-100",
        actif ? "bg-foreground text-background" : "border border-border bg-card hover:bg-muted",
      )}
    >
      {children}
    </Link>
  );
}

function Vide({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">{children}</p>;
}
