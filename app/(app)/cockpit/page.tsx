import {
  AlertTriangle,
  Banknote,
  CalendarDays,
  FileText,
  Gauge,
  HeartPulse,
  Handshake,
  Info,
  MessageSquare,
  Megaphone,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { SectionCard, StatTile } from "@/components/arena";
import { IconPageHeader } from "@/components/common/icon-page-header";
import { PageShell } from "@/components/common/page-shell";
import { chargerCockpit, type Gravite } from "@/lib/cockpit";
import { santeClients } from "@/lib/sante-clients";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Cockpit" };
export const dynamic = "force-dynamic";

const chf = (n: number) =>
  new Intl.NumberFormat("fr-CH", {
    style: "currency",
    currency: "CHF",
    maximumFractionDigits: 0,
  }).format(n);
const jour = (iso: string) =>
  new Intl.DateTimeFormat("fr-CH", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/Zurich",
  }).format(new Date(iso));

const PASTILLE: Record<Gravite, string> = {
  urgent: "bg-[#c8323a]",
  important: "bg-[#e8a317]",
  info: "bg-[#5b7cc4]",
};

/**
 * Cockpit (admin) : la vue 360 de l'entreprise en un écran. Les priorités du
 * jour d'abord, puis l'argent, les contrats, les clients, la production et le
 * commercial. Chaque chiffre mène à la page où l'on agit.
 */
export default async function CockpitPage() {
  const user = await requireUser();
  if (user.role !== "ADMIN") notFound();
  const [c, sante] = await Promise.all([
    chargerCockpit(user.id),
    santeClients(),
  ]);
  const aRisque = sante.clients.filter((x) => x.couleur !== "vert");
  const nbVert = sante.clients.length - aRisque.length;
  const a = c.argent;

  return (
    <PageShell>
      <IconPageHeader
        icon={Gauge}
        tone="navy"
        title="Cockpit"
        description="Toute l'entreprise en un écran : ce qui demande ton attention aujourd'hui, puis les chiffres."
      />

      <SectionCard
        title="Priorités du jour"
        icon={AlertTriangle}
        tone="coral"
        description={
          c.priorites.length === 0
            ? "Rien d'urgent. Bon moment pour prospecter."
            : "Classées du plus urgent au simple rappel."
        }
      >
        {c.priorites.length > 0 && (
          <ul className="flex flex-col divide-y divide-border">
            {c.priorites.map((p, i) => (
              <li key={i}>
                <Link
                  href={p.href}
                  className="flex items-center gap-3 py-2.5 text-sm hover:underline"
                >
                  <span
                    aria-hidden="true"
                    className={`size-2.5 shrink-0 rounded-full ${PASTILLE[p.gravite]}`}
                  />
                  <span className="sr-only">{p.gravite} : </span>
                  {p.texte}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard
        title="Santé des clients"
        icon={HeartPulse}
        tone="teal"
        description={`${sante.clients.length} clients sous contrat · ${nbVert} sans signal · ${aRisque.length} à regarder${
          sante.production
            ? ""
            : " (production indisponible : signaux réseaux non lus)"
        }`}
      >
        {aRisque.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aucun signal d&apos;alerte sur les clients.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {aRisque.map((x) => (
              <li
                key={x.prospectId}
                className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-start sm:gap-4"
              >
                <div className="flex min-w-0 items-center gap-2 sm:w-72 sm:shrink-0">
                  <span
                    aria-hidden="true"
                    className={`size-2.5 shrink-0 rounded-full ${x.couleur === "rouge" ? "bg-[#c8323a]" : "bg-[#e8a317]"}`}
                  />
                  <span className="sr-only">
                    {x.couleur === "rouge" ? "À traiter" : "À surveiller"}{" "}
                    :{" "}
                  </span>
                  <Link
                    href={`/prospects/${x.prospectId}`}
                    className="truncate text-sm font-semibold hover:underline"
                  >
                    {x.nom}
                  </Link>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {chf(x.mensuel)}/mois
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {x.raisons.map((r) => r.texte).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard
        title="Argent"
        icon={Banknote}
        tone="green"
        description="Mois en cours, montants TTC."
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label="Encaissé ce mois"
            value={chf(a.encaisseMois)}
            tone="green"
            href="/factures-clients"
          />
          <StatTile
            label="Facturé ce mois"
            value={chf(a.factureMois)}
            tone="blue"
            href="/factures-clients"
          />
          <StatTile
            label="Impayés échus"
            value={chf(a.impayes.total)}
            sub={`${a.impayes.nb} facture${a.impayes.nb > 1 ? "s" : ""}`}
            tone={a.impayes.nb > 0 ? "coral" : "green"}
            href="/factures-clients"
          />
          <StatTile
            label="Brouillons à envoyer"
            value={a.brouillons}
            tone={a.brouillons > 0 ? "gold" : "green"}
            href="/factures-clients"
          />
          <StatTile
            label="MRR (contrats actifs)"
            value={chf(a.mrr)}
            tone="navy"
            href="/stats"
          />
          <StatTile
            label="Charges récurrentes / mois"
            value={chf(a.chargesRecurrentes)}
            tone="violet"
            href="/charges"
          />
          <StatTile
            label="Marge récurrente / mois"
            value={chf(a.marge)}
            tone={a.marge >= 0 ? "green" : "coral"}
            href="/rentabilite"
          />
          <StatTile
            label="Charges saisies ce mois"
            value={chf(a.chargesMois)}
            tone="violet"
            href="/charges"
          />
        </div>
        {a.impayes.liste.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Factures échues non payées</caption>
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Facture</th>
                  <th className="py-1.5 pr-3 font-medium">Client</th>
                  <th className="py-1.5 pr-3 text-right font-medium">
                    Montant
                  </th>
                  <th className="py-1.5 text-right font-medium">Retard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {a.impayes.liste.map((f) => (
                  <tr key={f.id}>
                    <td className="py-1.5 pr-3 tabular-nums">{f.numero}</td>
                    <td className="py-1.5 pr-3">
                      <Link
                        href={`/prospects/${f.prospectId}`}
                        className="hover:underline"
                      >
                        {f.client}
                      </Link>
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">
                      {chf(f.total)}
                    </td>
                    <td
                      className={`py-1.5 text-right tabular-nums ${f.retardJours >= 30 ? "font-semibold text-[#c8323a]" : ""}`}
                    >
                      {f.retardJours} j
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SectionCard title="Contrats" icon={FileText} tone="violet">
          <div className="grid grid-cols-3 gap-3">
            <StatTile
              label="À valider"
              value={c.contrats.aValider}
              tone={c.contrats.aValider > 0 ? "gold" : "green"}
              href="/contrats"
            />
            <StatTile
              label="Attente signature"
              value={c.contrats.attenteSignature}
              tone="blue"
              href="/contrats"
            />
            <StatTile
              label="Résiliations"
              value={c.contrats.resiliations}
              tone={c.contrats.resiliations > 0 ? "coral" : "green"}
              href="/contrats"
            />
          </div>
          {c.contrats.renouvellements.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-semibold text-muted-foreground">
                Échéances sous 30 jours
              </p>
              <ul className="flex flex-col gap-1 text-sm">
                {c.contrats.renouvellements.map((r) => (
                  <li key={r.id} className="flex justify-between gap-3">
                    <Link
                      href={`/contrats/${r.id}`}
                      className="hover:underline"
                    >
                      {r.client}
                    </Link>
                    <span className="tabular-nums text-muted-foreground">
                      {jour(r.date)} · {chf(r.mensuel)}/mois
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Aucune échéance de contrat sous 30 jours.
            </p>
          )}
        </SectionCard>

        <SectionCard title="Clients" icon={MessageSquare} tone="blue">
          <div className="grid grid-cols-3 gap-3">
            <StatTile
              label="Demandes ouvertes"
              value={c.clients.demandes}
              tone={c.clients.demandes > 0 ? "gold" : "green"}
              href="/demandes"
            />
            <StatTile
              label="Questions sans réponse"
              value={c.clients.messages}
              tone={c.clients.messages > 0 ? "gold" : "green"}
              href="/"
            />
            <StatTile
              label="E-mails non lus"
              value={c.clients.emailsNonLus}
              tone="blue"
              href="/emails"
            />
          </div>
        </SectionCard>

        <SectionCard title="Production" icon={Megaphone} tone="teal">
          {c.production ? (
            <div className="grid grid-cols-3 gap-3">
              <StatTile
                label="Partent aujourd'hui"
                value={c.production.partentAujourdhui}
                tone="teal"
                href="/planner"
              />
              <StatTile
                label="Attendent le client"
                value={c.production.aValiderClient}
                tone={c.production.aValiderClient > 0 ? "gold" : "green"}
                href="/planner/publications"
              />
              <StatTile
                label="En échec"
                value={c.production.enEchec}
                tone={c.production.enEchec > 0 ? "coral" : "green"}
                href="/planner/publications"
              />
              <StatTile
                label="Comptes à reconnecter"
                value={c.production.aReconnecter}
                tone={c.production.aReconnecter > 0 ? "coral" : "green"}
                href="/planner/connexions"
              />
              <StatTile
                label="Tâches du jour"
                value={c.production.tachesJour}
                tone="blue"
                href="/dossiers/planning"
              />
              <StatTile
                label="Tâches en retard"
                value={c.production.tachesRetard}
                tone={c.production.tachesRetard > 0 ? "coral" : "green"}
                href="/dossiers/planning"
              />
            </div>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Info className="size-4" aria-hidden="true" /> La production ne
              répond pas pour le moment.
            </p>
          )}
        </SectionCard>

        <SectionCard title="Commercial" icon={Handshake} tone="gold">
          <div className="grid grid-cols-2 gap-3">
            <StatTile
              label="RDV aujourd'hui"
              value={c.commercial.rdvAujourdhui}
              tone="gold"
              icon={CalendarDays}
              href="/agenda"
            />
            <StatTile
              label="RDV sur 7 jours"
              value={c.commercial.rdv7j}
              tone="gold"
              href="/agenda"
            />
            <StatTile
              label="Deals ouverts"
              value={c.commercial.dealsOuverts}
              tone="violet"
              href="/pipeline"
            />
            <StatTile
              label="Pipeline"
              value={chf(c.commercial.pipeline)}
              tone="violet"
              href="/pipeline"
            />
          </div>
        </SectionCard>
      </div>
    </PageShell>
  );
}
