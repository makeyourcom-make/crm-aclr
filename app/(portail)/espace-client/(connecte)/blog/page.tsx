import Link from "next/link";

import { EtatArticle } from "@/components/portal/etat-article";
import { planningsBlog, type LigneBlog } from "@/lib/portal-blog";
import { requirePortalClient } from "@/lib/portal-session";

const jour = (date: string) =>
  new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/**
 * Espace client - « Mon blog » : les articles prévus dans l'année, un planning
 * par société. Un article écrit se lit en entier avant sa mise en ligne.
 */
export default async function PortalBlog() {
  const client = await requirePortalClient();
  const plannings = await planningsBlog(client.regardees).catch((erreur: unknown) => {
    console.error("[espace client : blog]", erreur);
    return null;
  });

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">Mon blog</h1>
        <p className="text-sm text-muted-foreground">
          Les articles prévus sur votre site. Dès qu&apos;un article est prêt, vous pouvez le lire ici avant sa mise en
          ligne.
        </p>
      </div>

      {!plannings ? (
        <Vide>Votre planning est momentanément indisponible. Réessayez dans quelques minutes.</Vide>
      ) : plannings.length === 0 ? (
        <Vide>Aucun article prévu pour le moment.</Vide>
      ) : (
        plannings.map((p) => (
          <section key={p.marqueId} className="flex flex-col gap-3">
            <h2 className="text-lg font-bold">
              Planning {p.annees}
              {(plannings.length > 1 || client.entreprises.length > 1) && ` - ${p.marque}`}
            </h2>
            <ol className="overflow-hidden rounded-[14px] border border-border">
              {p.lignes.map((l) => (
                <Ligne key={l.id} ligne={l} />
              ))}
            </ol>
          </section>
        ))
      )}

      {plannings && plannings.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Un sujet à changer ou à ajouter ?{" "}
          <Link href="/espace-client/demandes" className="font-semibold text-info-700 underline-offset-2 hover:underline">
            Écrivez-le dans Mes demandes
          </Link>
          .
        </p>
      )}
    </div>
  );
}

function Ligne({ ligne }: { ligne: LigneBlog }) {
  return (
    <li className="flex flex-col gap-1.5 border-t border-border px-4 py-3 first:border-t-0 sm:flex-row sm:items-center sm:gap-4">
      <span className="shrink-0 text-sm text-muted-foreground tabular-nums sm:w-28">{jour(ligne.date)}</span>
      <span className="min-w-0 flex-1 text-sm font-medium">
        {ligne.titre || <span className="font-normal text-muted-foreground">Nous vous proposerons un sujet.</span>}
      </span>
      <span className="flex shrink-0 items-center gap-3">
        <EtatArticle etat={ligne.etat} />
        {ligne.articleId && (
          <Link
            href={`/espace-client/blog/${ligne.articleId}`}
            aria-label={`Lire l'article : ${ligne.titre}`}
            className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-info-700 underline-offset-2 hover:underline"
          >
            {ligne.etat === "a_valider" ? "Lire et valider" : "Lire"}
          </Link>
        )}
      </span>
    </li>
  );
}

function Vide({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">{children}</p>;
}
