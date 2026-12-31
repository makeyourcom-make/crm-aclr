import Link from "next/link";

import { Pastille } from "@/components/portal/pastille";
import { PublicationCard } from "@/components/portal/publication-card";
import { chargerEspaces, type MarqueEspace, type PublicationEspace } from "@/lib/planner-espace";
import { compteDeLaPersonne } from "@/lib/portal-comptes";
import { requirePortalClient } from "@/lib/portal-session";
import { cn } from "@/lib/utils";
import { JOURS_SANS_VALIDATION } from "@planner/lib/blog/delai";

/**
 * Espace client - « Mes publications » : ce que l'équipe a préparé pour les
 * réseaux du client, lu dans le MYC Planner. Selon son réglage, le client valide
 * avant la mise en ligne, ou fait seulement des retours ; il voit aussi ce qui est programmé et ce qui est déjà paru.
 * Plusieurs entités : tout le groupe, ou une seule. Une personne qui a son compte à
 * côté de celui de l'entreprise les voit séparés, jamais mélangés.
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
  const espace = await chargerEspaces(client.regardees, client.nom);

  const toutes =
    espace.etat === "ok"
      ? espace.marques.filter((m) => !m.accesCoupe).sort((a, b) => a.nom.localeCompare(b.nom, "fr"))
      : [];
  const mien = compteDeLaPersonne(toutes, client.nom);
  // Son compte d'abord, sauf si une question l'attend ailleurs.
  const attend = (m: MarqueEspace) => m.aValider.length + m.programmees.filter((p) => p.attendReponse).length;
  const premier = mien && (attend(mien) > 0 ? mien : (toutes.find((m) => attend(m) > 0) ?? mien));
  const marque = toutes.find((m) => m.id === parametres.marque) ?? premier;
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
  // Une question en attente passe avant le reste.
  programmees.sort((a, b) => Number(b.p.attendReponse ?? false) - Number(a.p.attendReponse ?? false));
  const listes: Record<Onglet, typeof aValider> = { "a-valider": aValider, programmees, parues };

  // Sans validation demandée, rien n'attend son accord : l'onglet n'aurait pas de sens.
  const valide = aValider.length > 0 || marques.some((m) => m.validationRequise);
  const onglets = ONGLETS.filter((o) => valide || o.cle !== "a-valider");

  const parDefaut: Onglet = aValider.length > 0 ? "a-valider" : "programmees";
  const onglet: Onglet = onglets.find((o) => o.cle === demande)?.cle ?? parDefaut;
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
          {valide
            ? "Les publications préparées pour vos réseaux. Validez-les ou demandez une correction : les modifications sont incluses dans votre abonnement."
            : "Les publications préparées pour vos réseaux, à voir en avance. Une correction, une suggestion ? Faites un retour sous la publication. Sans retour de votre part, elle paraît à la date prévue."}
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

      {mien && (
        <nav aria-label="Choisir le compte" className="grid grid-cols-2 gap-2">
          {[mien, ...toutes.filter((m) => m !== mien)].map((m) => {
            const actif = m.id === marque?.id;
            const n = attend(m);
            return (
              <Link
                key={m.id}
                href={adresse(demande, m.id)}
                aria-current={actif ? "true" : undefined}
                className={cn(
                  "flex min-w-0 flex-col gap-0.5 rounded-[14px] border-2 px-3.5 py-3 outline-none focus-visible:ring-4 focus-visible:ring-navy-100",
                  actif ? "border-foreground bg-card" : "border-border bg-muted/50 text-muted-foreground hover:bg-muted",
                )}
              >
                <span className="text-xs font-semibold">{m === mien ? "Votre compte" : "L'entreprise"}</span>
                <span className="text-sm font-bold break-words">{m.nom}</span>
                <span className="text-xs">
                  {n > 0 ? <strong className="text-[#c0392b]">{n} en attente de vous</strong> : `${m.programmees.length} programmée${m.programmees.length > 1 ? "s" : ""}`}
                </span>
              </Link>
            );
          })}
        </nav>
      )}

      {!mien && toutes.length > 1 && (
        <nav aria-label="Choisir l'entité" className="flex flex-wrap gap-2">
          <Pastille href={adresse(demande, null)} actif={!marque}>
            Tout le groupe
          </Pastille>
          {toutes.map((m) => (
            <Pastille key={m.id} href={adresse(demande, m.id)} actif={m.id === marque?.id} nombre={attend(m)}>
              {m.nom}
            </Pastille>
          ))}
        </nav>
      )}

      {marques.length > 0 && (
        <>
          <nav aria-label="Publications" className={`grid gap-1 ${valide ? "grid-cols-3" : "grid-cols-2"} rounded-[12px] bg-muted p-1 text-sm`}>
            {onglets.map((o) => {
              const n = listes[o.cle].length;
              const actif = o.cle === onglet;
              return (
                <Link
                  key={o.cle}
                  href={adresse(o.cle, marque?.id ?? null)}
                  aria-current={actif ? "page" : undefined}
                  className={
                    actif
                      ? "flex items-center justify-center min-h-11 gap-1.5 rounded-[9px] bg-background px-2 font-semibold shadow-sm"
                      : "flex items-center justify-center min-h-11 gap-1.5 rounded-[9px] px-2 text-muted-foreground hover:text-foreground"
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
                : aValider.some(({ p }) => p.reseaux.some((r) => r.format === "ARTICLE"))
                  ? `Rien n'est publié sans votre accord, sauf un article de blog : sans réponse de votre part, il paraît ${JOURS_SANS_VALIDATION} jours après la date prévue.`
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
                  {(plusieurs || mien) && <span className="text-xs font-semibold text-muted-foreground">{nomMarque}</span>}
                  <PublicationCard
                    p={p}
                    mode={onglet === "a-valider" ? "a-valider" : onglet === "programmees" ? "programmee" : "parue"}
                    readOnly={client.preview}
                    compte={toutes.length > 1 ? nomMarque : null}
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
