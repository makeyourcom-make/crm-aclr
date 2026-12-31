import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { EtatArticle } from "@/components/portal/etat-article";
import { PublicationCard } from "@/components/portal/publication-card";
import { chargerEspaces } from "@/lib/planner-espace";
import { articleDuClient } from "@/lib/portal-blog";
import { requirePortalClient } from "@/lib/portal-session";
import { departSansValidation } from "@planner/lib/blog/delai";
import { formatDansFuseau } from "@planner/lib/dates";

/** Espace client - un article du blog, lu en entier avant (ou après) sa mise en ligne. */
export default async function PortalArticle({ params }: { params: Promise<{ id: string }> }) {
  const client = await requirePortalClient();
  const { id } = await params;
  // Toutes ses sociétés, pas seulement celle affichée : un lien reçu doit toujours s'ouvrir.
  const lu = await articleDuClient(client.entreprises, id);
  if (!lu) notFound();
  const { article, etat } = lu;

  // L'accord et la demande de correction suivent les mêmes règles que « Mes publications ».
  const espace = etat === "a_valider" ? await chargerEspaces(client.entreprises, null) : null;
  const marque = espace?.etat === "ok" ? espace.marques.find((m) => m.aValider.some((p) => p.id === id)) : undefined;
  const aValider = marque?.aValider.find((p) => p.id === id);

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/espace-client/blog"
        className="inline-flex min-h-9 items-center gap-1.5 self-start text-sm font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Mon blog
      </Link>

      <article className="flex flex-col gap-5">
        <header className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <EtatArticle etat={etat} />
            <span>
              {lu.marque} · {etat === "en_ligne" ? "en ligne depuis le" : "mise en ligne le"}{" "}
              {formatDansFuseau(article.date, article.fuseau, "d MMMM yyyy")}
            </span>
          </div>
          <h1 className="text-2xl leading-tight font-bold md:text-3xl">{article.titre}</h1>
          {article.resume && <p className="text-base text-muted-foreground">{article.resume}</p>}
        </header>
        {article.image && (
          // eslint-disable-next-line @next/next/no-img-element -- image hébergée par la Production
          <img
            src={article.image.url}
            alt={article.image.description}
            className="max-h-[460px] w-full rounded-[14px] bg-muted object-cover"
          />
        )}
        <div
          className="max-w-[70ch] text-base leading-relaxed [&_a]:font-medium [&_a]:text-info-700 [&_a]:underline [&_h2]:mt-7 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-bold [&_h3]:mt-5 [&_h3]:mb-1.5 [&_h3]:text-lg [&_h3]:font-bold [&_img]:my-4 [&_img]:rounded-[12px] [&_li]:mt-1 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-3 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6"
          // Corps rendu par lib/blog/mise-en-forme : texte échappé, seules les balises de mise en forme sont posées.
          dangerouslySetInnerHTML={{ __html: article.corpsHtml }}
        />
      </article>

      {etat === "a_valider" &&
        (aValider ? (
          <>
            {marque?.validationTaciteHeures === null && (
              <Note>
                Sans réponse de votre part, l&apos;article sera mis en ligne le{" "}
                {formatDansFuseau(departSansValidation(article.date), article.fuseau, "d MMMM yyyy")}.
              </Note>
            )}
            <PublicationCard p={aValider} mode="a-valider" readOnly={client.preview} decisionSeule />
          </>
        ) : (
          <Note>La validation est momentanément indisponible. Réessayez dans quelques minutes.</Note>
        ))}
      {etat === "correction" && <Note>Votre demande de correction est en cours de traitement.</Note>}
      {etat === "programme" && (
        <Note>
          Une correction à apporter avant la mise en ligne ?{" "}
          <Link href="/espace-client/demandes" className="font-semibold text-info-700 underline-offset-2 hover:underline">
            Écrivez-la dans Mes demandes
          </Link>
          .
        </Note>
      )}
      {lu.adresse && (
        <a
          href={lu.adresse}
          target="_blank"
          rel="noopener noreferrer"
          className="self-start rounded-[10px] border border-border px-4 py-2.5 text-sm font-semibold hover:bg-muted"
        >
          Voir l&apos;article sur le site
        </a>
      )}
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">{children}</p>;
}
