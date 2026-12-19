import Link from "next/link";

import { PortalHeader } from "@/components/portal/portal-header";
import { PublicationCard } from "@/components/portal/publication-card";
import { prisma } from "@/lib/db";
import { chargerEspacePlanner, type PublicationEspace } from "@/lib/planner-espace";
import { requirePortalClient } from "@/lib/portal-session";

/**
 * Espace client - « Mes publications » : ce que l'équipe a préparé pour les
 * réseaux du client, lu dans le MYC Planner. Le client valide ou demande une
 * correction ; il voit aussi ce qui est programmé et ce qui est déjà paru.
 */
const ONGLETS = [
  { cle: "a-valider", libelle: "À valider" },
  { cle: "programmees", libelle: "Programmées" },
  { cle: "parues", libelle: "Parues" },
] as const;
type Onglet = (typeof ONGLETS)[number]["cle"];

export default async function PortalPublications({
  searchParams,
}: {
  searchParams: Promise<{ onglet?: string | string[] }>;
}) {
  const client = await requirePortalClient();
  const demande = (await searchParams).onglet;
  const prospect = await prisma.prospect.findUnique({
    where: { id: client.prospectId },
    select: { contactPrenom: true, contactNom: true },
  });
  const nom = [prospect?.contactPrenom, prospect?.contactNom].filter(Boolean).join(" ").trim() || null;
  const espace = await chargerEspacePlanner(client.prospectId, nom);

  const marques = espace.etat === "ok" ? espace.marques.filter((m) => !m.accesCoupe) : [];
  const plusieurs = marques.length > 1;
  const avecMarque = <T extends PublicationEspace>(liste: (m: (typeof marques)[number]) => T[]) =>
    marques.flatMap((m) => liste(m).map((p) => ({ p, marque: m.nom })));

  const aValider = avecMarque((m) => m.aValider);
  const programmees = avecMarque((m) => m.programmees).sort((a, b) =>
    (a.p.dateProgrammee ?? "").localeCompare(b.p.dateProgrammee ?? ""),
  );
  const parues = avecMarque((m) => m.publiees).sort((a, b) =>
    (b.p.publieLe ?? b.p.dateProgrammee ?? "").localeCompare(a.p.publieLe ?? a.p.dateProgrammee ?? ""),
  );
  const listes: Record<Onglet, typeof aValider> = { "a-valider": aValider, programmees, parues };

  const parDefaut: Onglet = aValider.length > 0 ? "a-valider" : "programmees";
  const onglet: Onglet = ONGLETS.some((o) => o.cle === demande) ? (demande as Onglet) : parDefaut;
  const liste = listes[onglet];
  const tacite = marques.find((m) => m.validationTaciteHeures !== null)?.validationTaciteHeures ?? null;

  return (
    <div className="flex flex-col gap-6">
      <PortalHeader
        raisonSociale={client.raisonSociale}
        email={client.email}
        active="publications"
        preview={client.preview}
      />

      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Mes publications</h2>
        <p className="text-sm text-muted-foreground">
          Les publications préparées pour vos réseaux. Validez-les ou demandez une correction : les
          modifications sont incluses dans votre abonnement.
        </p>
      </div>

      {espace.etat === "indisponible" && (
        <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
          Vos publications ne peuvent pas être affichées pour le moment. Réessayez dans quelques minutes.
        </p>
      )}

      {espace.etat === "ok" && marques.length === 0 && (
        <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
          Aucune publication à afficher pour le moment.
        </p>
      )}

      {marques.length > 0 && (
        <>
          <nav aria-label="Publications" className="grid grid-cols-3 gap-1 rounded-[12px] bg-muted p-1 text-sm">
            {ONGLETS.map((o) => {
              const n = listes[o.cle].length;
              const actif = o.cle === onglet;
              return (
                <Link
                  key={o.cle}
                  href={`/espace-client/publications?onglet=${o.cle}`}
                  aria-current={actif ? "page" : undefined}
                  className={
                    actif
                      ? "flex items-center justify-center gap-1.5 rounded-[9px] bg-background px-2 py-2 font-semibold shadow-sm"
                      : "flex items-center justify-center gap-1.5 rounded-[9px] px-2 py-2 text-muted-foreground hover:text-foreground"
                  }
                >
                  {o.libelle}
                  {o.cle === "a-valider" && n > 0 && (
                    <span className="rounded-full bg-[#e95256] px-1.5 text-xs font-bold text-white">{n}</span>
                  )}
                </Link>
              );
            })}
          </nav>

          {onglet === "a-valider" && aValider.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {tacite
                ? `Sans réponse de votre part, une publication est validée automatiquement ${tacite} h avant sa date.`
                : "Rien n'est publié sans votre accord."}
            </p>
          )}

          {liste.length === 0 ? (
            <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
              {onglet === "a-valider"
                ? "Tout est à jour : aucune publication n'attend votre avis."
                : onglet === "programmees"
                  ? "Aucune publication programmée pour le moment."
                  : "Aucune publication parue récemment."}
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {liste.map(({ p, marque }) => (
                <div key={p.id} className="flex flex-col gap-1.5">
                  {plusieurs && <span className="text-xs font-semibold text-muted-foreground">{marque}</span>}
                  <PublicationCard
                    p={p}
                    mode={onglet === "a-valider" ? "a-valider" : onglet === "programmees" ? "programmee" : "parue"}
                    readOnly={client.preview}
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
