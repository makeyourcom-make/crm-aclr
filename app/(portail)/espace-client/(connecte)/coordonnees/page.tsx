import type { CoordonneesInput } from "@/app/(portail)/espace-client/actions";
import { CoordonneesForm } from "@/components/portal/coordonnees-form";
import { prisma } from "@/lib/db";
import { requirePortalClient } from "@/lib/portal-session";

export default async function CoordonneesPage() {
  const client = await requirePortalClient();

  const plusieurs = client.regardees.length > 1;
  const fiches = await prisma.prospect.findMany({
    where: { id: { in: client.regardees.map((e) => e.id) } },
    select: {
      id: true,
      contactPrenom: true,
      contactNom: true,
      contactFonction: true,
      email: true,
      emailFacturation: true,
      telephone: true,
      telephoneMobile: true,
      adresse: true,
      codePostal: true,
      ville: true,
      canton: true,
      pays: true,
      numeroIDE: true,
      numeroTVA: true,
      siteWeb: true,
    },
  });

  const initial = (p: (typeof fiches)[number] | undefined): CoordonneesInput => ({
    contactPrenom: p?.contactPrenom ?? undefined,
    contactNom: p?.contactNom ?? undefined,
    contactFonction: p?.contactFonction ?? undefined,
    email: p?.email ?? (client.email || undefined),
    emailFacturation: p?.emailFacturation ?? undefined,
    // Vide en base = les factures partent à l'adresse principale.
    memeEmail: !p?.emailFacturation,
    telephone: p?.telephone ?? undefined,
    telephoneMobile: p?.telephoneMobile ?? undefined,
    adresse: p?.adresse ?? undefined,
    codePostal: p?.codePostal ?? undefined,
    ville: p?.ville ?? undefined,
    canton: p?.canton ?? undefined,
    pays: p?.pays ?? undefined,
    numeroIDE: p?.numeroIDE ?? undefined,
    numeroTVA: p?.numeroTVA ?? undefined,
    siteWeb: p?.siteWeb ?? undefined,
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Mes coordonnées</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Ces informations figurent sur vos factures. Mettez-les à jour si elles
          changent.
          {plusieurs && " Chaque société garde les siennes."}
        </p>
      </div>
      {client.regardees.map((e) => (
        <section
          key={e.id}
          aria-label={e.nom}
          className={plusieurs ? "flex flex-col gap-4 rounded-[14px] border border-border p-5" : undefined}
        >
          {plusieurs && <h2 className="text-lg font-bold">{e.nom}</h2>}
          <CoordonneesForm
            entrepriseId={e.id}
            initial={initial(fiches.find((f) => f.id === e.id))}
            readOnly={client.preview}
            identifiant={client.acces === "aucun" ? null : client.email}
          />
        </section>
      ))}
    </div>
  );
}
