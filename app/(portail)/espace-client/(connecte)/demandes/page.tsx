import { PiecesJointes } from "@/components/demandes/pieces-jointes";
import { DemandeForm } from "@/components/portal/demande-form";
import { demandesDuClient, TYPES_DEMANDE } from "@/lib/demandes";
import { requirePortalClient } from "@/lib/portal-session";

/**
 * Espace client - « Mes demandes » : le client demande une modification
 * (site, référencement, blog, fiche Google, réseaux, publicité) et suit son avancement.
 */
const TON: Record<string, string> = {
  RECUE: "bg-muted text-foreground",
  EN_COURS: "bg-[#fff6db] text-[#8a6100]",
  TERMINEE: "bg-[#e3f7eb] text-[#0b7a3b]",
  CLOTUREE: "bg-muted text-muted-foreground",
};

function jour(iso: string): string {
  return new Intl.DateTimeFormat("fr-CH", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Zurich",
  }).format(new Date(iso));
}

export default async function PortalDemandes() {
  const client = await requirePortalClient();
  const plusieurs = client.regardees.length > 1;
  const noms = new Map(client.regardees.map((e) => [e.id, e.nom]));
  const demandes = await demandesDuClient([...noms.keys()]);
  const types = Object.entries(TYPES_DEMANDE).map(([cle, v]) => ({
    cle,
    libelle: v.libelle,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">Mes demandes</h1>
        <p className="text-sm text-muted-foreground">
          Une modification à faire sur votre site, votre référencement, votre blog,
          votre fiche Google, vos réseaux ou votre publicité ? Écrivez-la ici,
          elle arrive directement dans notre planning.
        </p>
      </div>

      <DemandeForm
        // Une autre société choisie dans le menu : le formulaire repart sur elle.
        key={client.regardees.map((e) => e.id).join("-")}
        types={types}
        readOnly={client.preview}
        dossier={client.prospectId}
        entreprises={client.regardees}
      />

      <section className="flex flex-col gap-3">
        <h3 className="text-base font-semibold">Suivi</h3>
        {demandes.length === 0 ? (
          <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
            Aucune demande pour le moment.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {demandes.map((d) => (
              <li
                key={d.id}
                className="flex flex-col gap-2 rounded-[14px] border border-border bg-card p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold">
                    {d.typeLibelle}
                    {plusieurs && (
                      <span className="font-normal text-muted-foreground"> · {noms.get(d.prospectId)}</span>
                    )}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${TON[d.statut]}`}
                  >
                    {d.statutLibelle}
                  </span>
                </div>
                <p className="whitespace-pre-line text-sm">{d.message}</p>
                <PiecesJointes pieces={d.pieces} />
                <p className="text-xs text-muted-foreground">
                  Envoyée le {jour(d.createdAt)}
                  {d.termineeLe ? ` · terminée le ${jour(d.termineeLe)}` : ""}
                </p>
                {d.reponse && (
                  <p className="rounded-[10px] bg-muted px-3 py-2 text-sm">
                    <span className="font-semibold">Notre réponse : </span>
                    {d.reponse}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
