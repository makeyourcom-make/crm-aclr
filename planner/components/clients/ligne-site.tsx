"use client";

/**
 * Ce qu'un canal « site web » a de plus dans la fiche d'un client (contrat,
 * sections 23 et 24) : sa liaison à Google Search Console (chiffres de
 * recherche) et son blog (articles servis par le Planner).
 */
import { ChartColumn, CircleCheck, CircleDashed, Copy, Link2, Loader2, Newspaper, Search, TriangleAlert, Unlink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { delierSearchConsole, enregistrerBlog, retirerBlog } from "@/app/(app)/planner/clients/actions-site";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { HebergementSite } from "@planner/components/clients/hebergement-site";
import { NetlifySite } from "@planner/components/clients/netlify-site";
import { SynchroSiteBing } from "@planner/components/clients/synchro-bing";
import { WordpressSite } from "@planner/components/clients/wordpress-site";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@planner/components/ui/dialog";
import { formatNombre } from "@planner/lib/format";
import type { CanalFiche, SiteFiche } from "@planner/lib/marques/vues";
import { cn } from "@planner/lib/utils";

/** Adresse qui lance l'écran d'accord de Google pour Search Console, puis ramène sur cette fiche. */
function adresseLiaison(canalId: string, marqueId: string): string {
  return `/api/google/connexion?canal=${encodeURIComponent(canalId)}&client=${encodeURIComponent(marqueId)}&pour=recherche`;
}

const CLASSE_BLOC = "flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[12px] bg-navy-50 px-3 py-2";
const CLASSE_ETAT = "inline-flex min-w-0 items-center gap-1.5 text-[13px] font-bold text-foreground";

export function LigneSite({ canal, marqueId, site }: { canal: CanalFiche; marqueId: string; site: SiteFiche }) {
  const router = useRouter();
  const [aDelier, setADelier] = useState(false);
  const [blogOuvert, setBlogOuvert] = useState(false);
  const lien = adresseLiaison(canal.id, marqueId);
  // Un WordPress a son propre blog : il se relie par une clé, pas par une règle de relais (section 81).
  const estWordpress = site.hebergement?.plateforme === "wordpress" || site.wordpress.etat !== "NON_RELIE";
  const estNetlify = !estWordpress && (site.hebergement?.plateforme === "netlify" || site.netlify.etat !== "NON_RELIE");

  return (
    <div className="mt-2.5 grid grid-cols-1 gap-2">
      <div className={CLASSE_BLOC}>
        {site.recherche === "RELIE" ? (
          <>
            <span className={CLASSE_ETAT}>
              <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-win-700" />
              <span className="truncate">{`Search Console : relié${site.propriete ? ` à ${site.propriete}` : ""}`}</span>
            </span>
            <span className="ml-auto flex flex-wrap items-center gap-1.5">
              <Link href={`/planner/statistiques/${canal.id}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                <ChartColumn aria-hidden="true" />
                Voir les chiffres
              </Link>
              <Button type="button" variant="ghost" size="sm" onClick={() => setADelier(true)}>
                <Unlink aria-hidden="true" />
                Délier
              </Button>
            </span>
          </>
        ) : site.recherche === "A_REFAIRE" ? (
          <>
            <span className={CLASSE_ETAT}>
              <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-gold-700" />
              Search Console : l&apos;accord Google est à redonner
            </span>
            <a href={lien} className={cn(buttonVariants({ size: "sm" }), "ml-auto")} aria-label={`Relier de nouveau à Search Console : ${canal.libelle}`}>
              <Link2 aria-hidden="true" />
              Relier de nouveau
            </a>
          </>
        ) : (
          <>
            <span className={CLASSE_ETAT}>
              <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="font-semibold text-muted-foreground">
                Clics, mots-clés et position dans Google : pas encore suivis
              </span>
            </span>
            {canal.actif && (
              <a href={lien} className={cn(buttonVariants({ size: "sm" }), "ml-auto")} aria-label={`Relier à Search Console : ${canal.libelle}`}>
                <Link2 aria-hidden="true" />
                Relier à Search Console
              </a>
            )}
          </>
        )}
      </div>

      <div className={CLASSE_BLOC}>
        {site.bing ? (
          <>
            <span className={cn(CLASSE_ETAT, "mr-auto")}>
              <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-win-700" />
              <span className="truncate">
                Bing : synchronisé
                {(site.bing.clics > 0 || site.bing.impressions > 0) && (
                  <span className="font-semibold text-muted-foreground">
                    {` · ${formatNombre(site.bing.clics)} clics, ${formatNombre(site.bing.impressions)} impressions (30 j)`}
                  </span>
                )}
              </span>
            </span>
            <Link
              href={`/planner/statistiques/${canal.id}`}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <ChartColumn aria-hidden="true" />
              Voir les chiffres
            </Link>
          </>
        ) : (
          <span className={cn(CLASSE_ETAT, "mr-auto")}>
            <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="font-semibold text-muted-foreground">Bing : pas encore synchronisé</span>
          </span>
        )}
        {canal.actif && <SynchroSiteBing canalId={canal.id} marqueId={marqueId} libelle={canal.libelle} />}
      </div>

      {estNetlify && <NetlifySite canal={canal} marqueId={marqueId} netlify={site.netlify} />}

      {estWordpress ? (
        <WordpressSite canal={canal} marqueId={marqueId} wordpress={site.wordpress} />
      ) : (
        <div className={CLASSE_BLOC}>
          {site.blog ? (
            <span className={CLASSE_ETAT}>
              <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-win-700" />
              <span className="truncate">{`Blog : articles servis sous ${site.blog.adresse.replace(/^https:\/\//, "")}`}</span>
            </span>
          ) : (
            <span className={CLASSE_ETAT}>
              <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="font-semibold text-muted-foreground">Blog : pas encore réglé sur ce site</span>
            </span>
          )}
          <Button type="button" variant={site.blog ? "outline" : "default"} size="sm" className="ml-auto" onClick={() => setBlogOuvert(true)}>
            <Newspaper aria-hidden="true" />
            {site.blog ? "Réglages du blog" : "Régler le blog"}
          </Button>
        </div>
      )}

      <HebergementSite canal={canal} marqueId={marqueId} hebergement={site.hebergement} />

      {blogOuvert && <DialogueBlog canal={canal} marqueId={marqueId} site={site} onFermer={() => setBlogOuvert(false)} />}

      <DialogueConfirmation
        ouvert={aDelier}
        onOuvertChange={setADelier}
        titre={`Délier « ${canal.libelle} » de Search Console ?`}
        libelleConfirmer="Délier"
        destructif
        onConfirmer={async () => {
          const resultat = await delierSearchConsole({ marqueId, canalId: canal.id });
          if (!resultat.ok) return resultat.erreur;
          toast.success("Site délié : ses chiffres de recherche ne sont plus lus.");
          router.refresh();
          return null;
        }}
      >
        <p>
          Le Planner oublie l&apos;accord donné pour ce site et ne lit plus ses chiffres de recherche. Rien n&apos;est effacé chez
          Google : tu pourras relier le site à nouveau d&apos;un clic.
        </p>
      </DialogueConfirmation>
    </div>
  );
}

function Copiable({ titre, texte }: { titre: string; texte: string }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-foreground">{titre}</p>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(texte);
              toast.success("Copié.");
            } catch {
              toast.error("La copie n'a pas marché : sélectionne le texte et copie-le à la main.");
            }
          }}
        >
          <Copy aria-hidden="true" />
          Copier
        </Button>
      </div>
      <pre className="mt-1 overflow-x-auto rounded-[10px] bg-card px-3 py-2 text-xs leading-relaxed text-foreground">{texte}</pre>
    </div>
  );
}

/** Réglages du blog d'un site : rubrique, nom du site, gabarits, et la règle à poser sur le site. */
function DialogueBlog({ canal, marqueId, site, onFermer }: { canal: CanalFiche; marqueId: string; site: SiteFiche; onFermer(): void }) {
  const id = useId();
  const router = useRouter();
  const blog = site.blog;
  const base = (canal.urlPublique ?? "").replace(/\/+$/, "");
  const [adresse, setAdresse] = useState(blog?.adresse ?? (base ? `${base}/actualites` : ""));
  const [nomSite, setNomSite] = useState(blog?.nomSite ?? "");
  const [gabaritArticle, setGabaritArticle] = useState(blog?.gabaritArticle ?? "");
  const [gabaritListe, setGabaritListe] = useState(blog?.gabaritListe ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [aRetirer, setARetirer] = useState(false);
  const [enCours, demarrer] = useTransition();

  function envoyer(evenement: React.FormEvent) {
    evenement.preventDefault();
    setErreur(null);
    demarrer(async () => {
      const resultat = await enregistrerBlog({ marqueId, canalId: canal.id, adresse, nomSite, gabaritArticle, gabaritListe });
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        return;
      }
      toast.success(blog ? "Réglages du blog enregistrés." : "Blog réglé : il reste la règle à poser une fois sur le site.");
      router.refresh();
      if (blog) onFermer();
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(ouvrir) => {
        if (!ouvrir && !enCours) onFermer();
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl" showCloseButton={false}>
        <form className="grid gap-4" onSubmit={envoyer} noValidate>
          <DialogHeader>
            <DialogTitle className="font-display text-lg leading-tight font-extrabold">{`Blog de ${canal.libelle}`}</DialogTitle>
            <DialogDescription>
              Le Planner garde les articles et fabrique leurs pages. Le site les montre sous sa propre adresse grâce à une
              règle posée une seule fois sur le site : ensuite, un article programmé ici part en ligne tout seul.
            </DialogDescription>
          </DialogHeader>

          <div>
            <label htmlFor={`${id}-adresse`} className={CLASSE_LIBELLE}>
              Adresse de la rubrique sur le site
            </label>
            <input
              id={`${id}-adresse`}
              type="url"
              value={adresse}
              disabled={enCours}
              onChange={(e) => setAdresse(e.target.value)}
              placeholder="https://exemple.ch/actualites"
              className={CLASSE_CHAMP}
            />
            <p className={CLASSE_AIDE}>
              La liste des articles vivra à cette adresse, et chaque article juste dessous (…/actualites/titre-de-l-article).
            </p>
          </div>

          <div>
            <label htmlFor={`${id}-nom`} className={CLASSE_LIBELLE}>
              Nom du site (facultatif)
            </label>
            <input
              id={`${id}-nom`}
              type="text"
              value={nomSite}
              maxLength={80}
              disabled={enCours}
              onChange={(e) => setNomSite(e.target.value)}
              placeholder="Make Your Com"
              className={CLASSE_CHAMP}
            />
            <p className={CLASSE_AIDE}>Écrit dans le titre des pages, après le titre de l&apos;article.</p>
          </div>

          <details className="rounded-[12px] bg-navy-50 px-3.5 py-3" open={Boolean(gabaritArticle || gabaritListe)}>
            <summary className="cursor-pointer text-[13px] font-extrabold text-foreground">Habillage : les gabarits du site (facultatif)</summary>
            <div className="mt-3 grid gap-4">
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                Sans gabarit, les pages sont sobres et sans le menu du site. Pour qu&apos;elles ressemblent au site, colle ici le
                HTML d&apos;une page du site, avec ces repères là où poser l&apos;article : {"{{titre}}"}, {"{{corps}}"},{" "}
                {"{{description}}"}, {"{{date}}"}, {"{{date_iso}}"}, {"{{categorie}}"}, {"{{image}}"}, {"{{image_description}}"},{" "}
                {"{{minutes}}"}, {"{{adresse}}"}, {"{{rubrique}}"}, {"{{titre_google}}"}, {"{{resume}}"}, {"{{site}}"}. Les
                feuilles de style et les images du gabarit doivent avoir une adresse complète ou commencer par « / ».
              </p>
              <div>
                <label htmlFor={`${id}-gabarit-article`} className={CLASSE_LIBELLE}>
                  Gabarit de la page d&apos;un article
                </label>
                <textarea
                  id={`${id}-gabarit-article`}
                  value={gabaritArticle}
                  disabled={enCours}
                  onChange={(e) => setGabaritArticle(e.target.value)}
                  spellCheck={false}
                  rows={6}
                  className={cn(CLASSE_ZONE_TEXTE, "font-mono text-xs md:text-xs")}
                />
                <p className={CLASSE_AIDE}>Doit contenir au moins {"{{titre}}"} et {"{{corps}}"}.</p>
              </div>
              <div>
                <label htmlFor={`${id}-gabarit-liste`} className={CLASSE_LIBELLE}>
                  Gabarit de la liste des articles
                </label>
                <textarea
                  id={`${id}-gabarit-liste`}
                  value={gabaritListe}
                  disabled={enCours}
                  onChange={(e) => setGabaritListe(e.target.value)}
                  spellCheck={false}
                  rows={6}
                  className={cn(CLASSE_ZONE_TEXTE, "font-mono text-xs md:text-xs")}
                />
                <p className={CLASSE_AIDE}>
                  La partie entre {"{{#articles}}"} et {"{{/articles}}"} est répétée pour chaque article ; celle entre{" "}
                  {"{{^articles}}"} et {"{{/articles}}"} n&apos;apparaît que s&apos;il n&apos;y en a aucun.
                </p>
              </div>
            </div>
          </details>

          {blog && (
            <Encart icone={Link2} titre="La règle à poser une fois sur le site">
              <p>
                Elle dit au site de montrer, sous {blog.adresse.replace(/^https:\/\//, "")}, les pages que le Planner fabrique.
                Elle ne contient aucun secret. Tant qu&apos;elle n&apos;est pas en ligne sur le site, les articles existent mais
                le site ne les montre pas.
              </p>
              <div className="grid gap-3 pt-1">
                <Copiable titre="Site hébergé chez Netlify : à ajouter dans le fichier _redirects" texte={blog.relais.netlify} />
                <Copiable titre="Site hébergé chez Vercel : à ajouter dans vercel.json" texte={blog.relais.vercel} />
              </div>
              <p className="pt-1">
                Pour voir les pages avant de poser la règle :{" "}
                <a href={blog.relais.source} target="_blank" rel="noopener noreferrer" className="font-bold text-info-700 hover:underline">
                  ouvrir la liste telle que le Planner la fabrique
                </a>
                .
              </p>
            </Encart>
          )}

          {erreur && (
            <Encart teinte="rouge" icone={TriangleAlert} alerte>
              {erreur}
            </Encart>
          )}

          <DialogFooter className="gap-2 sm:justify-between">
            {blog ? (
              <Button type="button" variant="ghost" disabled={enCours} onClick={() => setARetirer(true)}>
                Retirer le blog
              </Button>
            ) : (
              <span />
            )}
            <span className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" disabled={enCours} onClick={onFermer}>
                Fermer
              </Button>
              <Button type="submit" disabled={enCours || !adresse.trim()}>
                {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
                {blog ? "Enregistrer" : "Régler le blog"}
              </Button>
            </span>
          </DialogFooter>
        </form>

        <DialogueConfirmation
          ouvert={aRetirer}
          onOuvertChange={setARetirer}
          titre={`Retirer le blog de « ${canal.libelle} » ?`}
          libelleConfirmer="Retirer le blog"
          destructif
          onConfirmer={async () => {
            const resultat = await retirerBlog({ marqueId, canalId: canal.id });
            if (!resultat.ok) return resultat.erreur;
            toast.success("Blog retiré : ses pages ne sont plus servies.");
            router.refresh();
            onFermer();
            return null;
          }}
        >
          <p>
            Le Planner ne servira plus les pages de ce blog : les articles déjà en ligne disparaîtront du site. Ils restent
            dans le Planner, et reviennent si tu règles le blog à nouveau avec la même adresse.
          </p>
        </DialogueConfirmation>
      </DialogContent>
    </Dialog>
  );
}
