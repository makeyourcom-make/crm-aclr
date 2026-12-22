import Link from "next/link";

import { Pastille } from "@/components/portal/pastille";
import { PublicationCard } from "@/components/portal/publication-card";
import { prisma } from "@/lib/db";
import { chargerEspaces, type PublicationEspace } from "@/lib/planner-espace";
import { requirePortalClient } from "@/lib/portal-session";

/**
 * Espace client - « Mes publications » : ce que l'équipe a préparé pour les
 * réseaux du client, lu dans le MYC Planner. Le client valide ou demande une
 * correction ; il voit aussi ce qui est programmé et ce qui est déjà paru.
 * Plusieurs entités : tout le groupe, ou une seule.
 */
const ONGLETS = [
  { cle: "a-valider", libelle: "À valider" },
  { cle: "programmees", libelle: "Programmées" },
  { cle: "parues", libelle: "Parues" },
] as const;
type Onglet = (typeof ONGLETS)[number]["cle"];

const BASE = "/espace-client/publications";

export default async function PortalPublications({
  searchParams,
}: {
  searchParams: Promise<{ onglet?: string | string[]; marque?: string | string[] }>;
}) {
  const client = await requirePortalClient();
  const parametres = await searchParams;
  const demande = ONGLETS.find((o) => o.cle === parametres.onglet)?.cle ?? null;
  const prospect = await prisma.prospect.findUnique({
    where: { id: client.prospectId },
    select: { contactPrenom: true, contactNom: true },
  });
  const nom = [prospect?.contactPrenom, prospect?.contactNom].filter(Boolean).join(" ").trim() || null;
  const espace = await chargerEspaces(client.regardees, nom);

  const toutes =
    espace.etat === "ok"
      ? espace.marques.filter((m) => !m.accesCoupe).sort((a, b) => a.nom.localeCompare(b.nom, "fr"))
      : [];
  const marque = toutes.find((m) => m.id === parametres.marque) ?? null;
  const marques = marque ? [marque] : toutes;
  const plusieurs = marques.length > 1;
  const avecMarque = <T extends PublicationEspace>(liste: (m: (typeof marques)[number]) => T[]) =>
    marques.flatMap((m) => liste(m).map((p) => ({ p, nomMarque: m.nom })));

  const aValider = avecMarque((m) => m.aValider);
  const programmees = avecMarque((m) => m.programmees).sort((a, b) =>
    (a.p.dateProgrammee ?? "").localeCompare(b.p.dateProgrammee ?? ""),
  );
  const parues = avecMarque((m) => m.publiees).sort((a, b) =>
    (b.p.publieLe ?? b.p.dateProgrammee ?? "").localeCompare(a.p.publieLe ?? a.p.dateProgrammee ?? ""),
  );
  const listes: Record<Onglet, typeof aValider> = { "a-valider": aValider, programmees, parues };

  const parDefaut: Onglet = aValider.length > 0 ? "a-valider" : "programmees";
  const onglet: Onglet = demande ?? parDefaut;
  const liste = listes[onglet];
  const tacite = marques.find((m) => m.validationTaciteHeures !== null)?.validationTaciteHeures ?? null;
  const adresse = (o: Onglet | null, marqueId: string | null) => {
    const p = new URLSearchParams();
    if (o) p.set("onglet", o);
    if (marqueId) p.set("marque", marqueId);
    const suite = p.toString();
    return suite ? `${BASE}?${suite}` : BASE;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">Mes publications</h1>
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

      {toutes.length > 1 && (
        <nav aria-label="Choisir l'entité" className="flex flex-wrap gap-2">
          <Pastille href={adresse(demande, null)} actif={!marque}>
            Tout le groupe
          </Pastille>
          {toutes.map((m) => (
            <Pastille key={m.id} href={adresse(demande, m.id)} actif={m.id === marque?.id} nombre={m.aValider.length}>
              {m.nom}
            </Pastille>
          ))}
        </nav>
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
                  href={adresse(o.cle, marque?.id ?? null)}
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
              {liste.map(({ p, nomMarque }) => (
                <div key={p.id} className="flex flex-col gap-1.5">
                  {plusieurs && <span className="text-xs font-semibold text-muted-foreground">{nomMarque}</span>}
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
