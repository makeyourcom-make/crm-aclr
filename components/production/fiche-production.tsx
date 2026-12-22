/**
 * Bloc « Production » de la fiche entreprise : réseaux reliés, ce qui attend
 * le client, ce qui part cette semaine, ce qui a échoué. Liens directs vers la
 * production (ex-Planner, /planner). Server component.
 */
import { CalendarDays, Plus } from "lucide-react";
import Link from "next/link";

import { SectionCard } from "@/components/arena";
import { demandesDuClient } from "@/lib/demandes";
import { chargerProductionFiche } from "@/lib/production/fiche";

const RESEAU: Record<string, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  LINKEDIN: "LinkedIn",
  TIKTOK: "TikTok",
  YOUTUBE: "YouTube",
  GBP: "Fiche Google",
  SITE_WEB: "Site",
};

function jour(iso: string | null): string {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("fr-CH", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/Zurich",
  }).format(new Date(iso));
}

function Chiffre({
  valeur,
  libelle,
  alerte,
}: {
  valeur: number | string;
  libelle: string;
  alerte?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5 rounded-[12px] bg-muted/60 px-3 py-2">
      <span
        className={
          alerte ? "text-lg font-bold text-[#c8323a]" : "text-lg font-bold"
        }
      >
        {valeur}
      </span>
      <span className="text-xs text-muted-foreground">{libelle}</span>
    </div>
  );
}

export async function FicheProduction({
  prospectId,
  client,
}: {
  prospectId: string;
  client: boolean;
}) {
  const [prod, demandes] = await Promise.all([
    chargerProductionFiche(prospectId).catch(() => null),
    demandesDuClient([prospectId]).catch(() => []),
  ]);
  if (!prod || !prod.acces) return null;
  const ouvertes = demandes.filter((d) => d.statut === "RECUE" || d.statut === "EN_COURS");
  // Un prospect sans contrat ni compte relié : rien à montrer.
  if (prod.comptes.length === 0 && !client) return null;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-6 md:px-6">
      <SectionCard
        id="production"
        title="Production"
        icon={CalendarDays}
        tone="teal"
        description={
          prod.comptes.length === 0
            ? "Aucun compte de production relié à cette entreprise."
            : "Réseaux sociaux, fiche Google et site : ce qui se prépare et ce qui part."
        }
        action={
          prod.comptes.length === 0 ? (
            <Link
              href="/planner/clients"
              className="rounded-[10px] border border-border px-3 py-2 text-sm font-semibold hover:bg-muted"
            >
              Relier un compte
            </Link>
          ) : undefined
        }
      >
        {prod.comptes.length > 0 && (
          <div className="flex flex-col gap-5">
            {prod.comptes.map((c) => {
              const aReconnecter = c.canaux.filter(
                (x) => x.statut === "A_RECONNECTER",
              );
              return (
                <div key={c.marqueId} className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-3 rounded-full"
                        style={{ backgroundColor: c.couleur }}
                      />
                      <span className="font-semibold">{c.nom}</span>
                      <span className="text-xs text-muted-foreground">
                        {c.validationRequise
                          ? c.validationTaciteHeures
                            ? `Validation client, accord auto ${c.validationTaciteHeures} h avant`
                            : "Validation client requise"
                          : "Sans validation client"}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <Link
                        href={`/planner/publications/nouvelle?marque=${c.marqueId}`}
                        className="inline-flex items-center gap-1 rounded-[10px] bg-navy-700 px-3 py-2 text-xs font-semibold text-white hover:bg-navy-600"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />{" "}
                        Publication
                      </Link>
                      <Link
                        href={`/planner/clients/${c.marqueId}?onglet=propositions`}
                        className="rounded-[10px] border border-border px-3 py-2 text-xs font-semibold hover:bg-muted"
                      >
                        Agent IA
                      </Link>
                      <Link
                        href={`/planner/clients/${c.marqueId}`}
                        className="rounded-[10px] border border-border px-3 py-2 text-xs font-semibold hover:bg-muted"
                      >
                        Ouvrir
                      </Link>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {c.canaux.length === 0 && (
                      <span className="text-xs text-muted-foreground">
                        Aucun réseau relié.
                      </span>
                    )}
                    {c.canaux.map((x, i) => (
                      <span
                        key={`${x.reseau}-${i}`}
                        title={x.libelle}
                        className={
                          x.statut === "CONNECTE"
                            ? "rounded-full bg-[#e3f7eb] px-2 py-0.5 text-xs font-medium text-[#0b7a3b]"
                            : x.statut === "A_RECONNECTER"
                              ? "rounded-full bg-[#fff1f1] px-2 py-0.5 text-xs font-medium text-[#c8323a]"
                              : "rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
                        }
                      >
                        {RESEAU[x.reseau] ?? x.reseau}
                      </span>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Chiffre
                      valeur={c.aValider}
                      libelle="Attendent le client"
                      alerte={c.aValider > 0}
                    />
                    <Chiffre
                      valeur={c.programmees7j}
                      libelle="Partent sous 7 jours"
                    />
                    <Chiffre
                      valeur={c.publiees30j}
                      libelle="Parues sur 30 jours"
                    />
                    <Chiffre
                      valeur={c.enErreur}
                      libelle="En échec"
                      alerte={c.enErreur > 0}
                    />
                  </div>

                  <p className="text-xs text-muted-foreground">
                    Dernière parution : {jour(c.derniereParution)} · Prochaine :{" "}
                    {jour(c.prochaine)} · {c.programmees30j} programmée
                    {c.programmees30j > 1 ? "s" : ""} sur 30 jours ·{" "}
                    {c.brouillons} brouillon
                    {c.brouillons > 1 ? "s" : ""}
                    {c.correctionsDemandees > 0 &&
                      ` · ${c.correctionsDemandees} correction${c.correctionsDemandees > 1 ? "s" : ""} demandée${c.correctionsDemandees > 1 ? "s" : ""} par le client`}
                  </p>
                  {aReconnecter.length > 0 && (
                    <p className="rounded-[10px] bg-[#fff1f1] px-3 py-2 text-xs font-medium text-[#c8323a]">
                      À reconnecter :{" "}
                      {aReconnecter.map((x) => x.libelle).join(", ")}.{" "}
                      <Link href="/planner/connexions" className="underline">
                        Voir les connexions
                      </Link>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {ouvertes.length > 0 && (
          <div className="flex flex-col gap-1.5 border-t border-border pt-4">
            <p className="text-xs font-semibold text-muted-foreground">
              Demandes du client en cours
            </p>
            <ul className="flex flex-col gap-1 text-sm">
              {ouvertes.map((d) => (
                <li key={d.id} className="flex flex-wrap justify-between gap-2">
                  <span className="min-w-0 truncate">
                    {d.typeLibelle} : {d.message.replace(/\s+/g, " ").slice(0, 90)}
                  </span>
                  <Link href="/demandes" className="shrink-0 text-xs text-muted-foreground hover:underline">
                    {d.statutLibelle}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
