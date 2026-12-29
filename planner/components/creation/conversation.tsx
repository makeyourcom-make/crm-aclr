"use client";

/**
 * « Créer avec Claude » (contrat, section 94) : la conversation à gauche, la version à droite.
 * L'écran se relit seul tant que Claude travaille ou que l'ordinateur fabrique les visuels.
 */
import { Check, Images, Loader2, MessageCircle, RotateCcw, Send, Trash2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { abandonner, corriger, preparerInspiration, relancer, terminer } from "@/app/(app)/planner/publications/actions-creation";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { SelecteurMedias } from "@planner/components/commun/selecteur-medias";
import { CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { VideoLisible } from "@planner/components/commun/video-lisible";
import { ChampExemples } from "@planner/components/exemples/champ-exemples";
import { Button } from "@planner/components/ui/button";
import type { VueCreation } from "@planner/lib/creation";
import { MESSAGE_MAX, PHOTOS_MAX, postDuCompte } from "@planner/lib/creation/regles";
import { envoiEnCours, genreExemple, messageComplet, SANS_EXEMPLE, separerExemples } from "@planner/lib/exemples/regles";
import type { MediaVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

const RELECTURE_MS = 8_000;

export function ConversationCreation({ vue }: { vue: VueCreation }) {
  const { creation: c, medias, etats, comptes, suivi, lectureSeule } = vue;
  const id = useId();
  const router = useRouter();
  const derniere = c.versions.at(-1) ?? null;
  const [choisie, setChoisie] = useState<number | null>(null);
  const version = c.versions.find((v) => v.numero === choisie) ?? derniere;
  const [texte, setTexte] = useState("");
  const [exemples, setExemples] = useState(SANS_EXEMPLE);
  const [photos, setPhotos] = useState<MediaVue[]>(() => c.mediaIds.flatMap((m) => medias[m] ?? []));
  const [photosOuvertes, setPhotosOuvertes] = useState(false);
  const [ecartes, setEcartes] = useState<string[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, lancer] = useTransition();

  const auTravail = c.etat === "demande" || c.etat === "en_cours";
  const enFabrication = c.versions.some((v) => etats[v.numero]?.etat === "en_cours");
  const finie = c.etat === "terminee" || c.etat === "abandonnee";
  const question = c.etat === "a_relire" && c.echanges.at(-1)?.version === null;
  useEffect(() => {
    if (finie || (!auTravail && !enFabrication)) return;
    const minuterie = setInterval(() => {
      if (!document.hidden) router.refresh();
    }, RELECTURE_MS);
    return () => clearInterval(minuterie);
  }, [auTravail, enFabrication, finie, router]);

  const visuels = version?.mediaIds.flatMap((m) => medias[m] ?? []) ?? [];
  const etat = version ? etats[version.numero] : undefined;
  const types = visuels.map((m) => m.type);
  const possibles = version && visuels.length > 0 ? comptes.filter((x) => postDuCompte(c.souhait, version, types, x) !== null) : [];
  // Au départ : les comptes connectés ; un clic change le choix.
  const retenus = possibles.filter((x) => x.connecte !== ecartes.includes(x.id));

  function executer(geste: () => Promise<{ ok: true } | { ok: false; erreur: string }>, apres: () => void) {
    setErreur(null);
    lancer(async () => {
      const r = await geste();
      if (!r.ok) return setErreur(r.erreur);
      apres();
      router.refresh();
    });
  }
  function envoyer() {
    if (!texte.trim()) return setErreur("Écris ce que tu veux changer.");
    const message = messageComplet(texte, exemples, false);
    if ("erreur" in message) return setErreur(message.erreur);
    executer(
      () => corriger({ id: c.id, demande: message.texte, mediaIds: photos.map((m) => m.id), version: version?.numero ?? null }),
      () => {
        setTexte("");
        setExemples(SANS_EXEMPLE);
        setPhotosOuvertes(false);
        setChoisie(null);
      },
    );
  }
  function garder() {
    if (!version) return;
    setErreur(null);
    lancer(async () => {
      const r = await terminer({ id: c.id, version: version.numero, canalIds: retenus.map((x) => x.id) });
      if (!r.ok) return setErreur(r.erreur);
      toast.success("La publication est prête : choisis l'heure et programme-la.");
      router.push(`/planner/publications/${r.publicationId}`);
    });
  }

  return (
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className={cn("min-w-0", version && "max-lg:order-2")}>
      <CarteSection titre="La conversation" icone={MessageCircle} teinte="bleu" description={vue.client}>
        <div className="flex min-w-0 flex-col gap-4">
          <ol className="flex flex-col gap-3">
            {c.echanges.map((e, i) => {
              const { texte: mots, exemples: joints } = separerExemples(e.texte);
              const agent = e.de === "agent";
              return (
                <li key={`${e.le}-${i}`} className={cn("flex min-w-0 flex-col gap-1.5 rounded-[14px] px-3.5 py-2.5 text-sm leading-relaxed", agent ? "mr-6 border border-border" : "ml-6 bg-muted")}>
                  <span className="text-xs font-bold text-muted-foreground">
                    {agent ? "Claude" : c.parNom}
                    {e.version !== null && ` · version ${e.version}`}
                  </span>
                  <span className="break-words whitespace-pre-line text-foreground">{mots}</span>
                  {joints.map((lien) => (
                    <a key={lien} href={lien} target="_blank" rel="noreferrer" className="truncate text-[13px] font-bold underline underline-offset-2">
                      {{ image: "Image jointe", video: "Vidéo jointe", lien }[genreExemple(lien)]}
                    </a>
                  ))}
                </li>
              );
            })}
          </ol>
          {auTravail && (
            <Encart teinte="bleu" icone={Loader2} vivant titre={suivi.titre}>
              {lectureSeule
                ? "Claude passe une fois par heure, à la demie, de 8h30 à 21h30."
                : c.etat === "demande" && !c.appele
                ? "Claude passe une fois par heure, à la demie, de 8h30 à 21h30. Écris toutes tes corrections d'ici là : il les traite ensemble. Tu peux quitter cette page, tout est gardé."
                : "Compte quelques minutes. Tu peux quitter cette page, tout est gardé."}
            </Encart>
          )}
          {question && (
            <Encart teinte="vert" icone={MessageCircle} vivant titre={lectureSeule ? `Claude attend la réponse de ${c.parNom}` : "Claude attend ta réponse"}>
              {lectureSeule ? "La demande n'avance pas tant que cette réponse n'est pas envoyée." : "Réponds-lui juste en dessous, ou ajoute des photos : il reprend au passage suivant."}
            </Encart>
          )}
          {finie ? (
            <Encart teinte="vert" icone={Check}>
              {c.etat === "abandonnee" ? "Cette création a été abandonnée." : c.publicationId ? <a href={`/planner/publications/${c.publicationId}`} className="font-bold underline underline-offset-2">Ouvrir la publication</a> : "La publication se prépare. Recharge la page."}
            </Encart>
          ) : lectureSeule ? (
            <p className="text-[13px] text-muted-foreground">{`Tu suis la demande de ${c.parNom} : seule cette personne peut répondre et garder une version.`}</p>
          ) : (
            <div className="flex min-w-0 flex-col gap-3 border-t border-border pt-4">
              <label htmlFor={`${id}-texte`} className={cn(CLASSE_LIBELLE, "mb-0")}>
                {version ? `Ta correction sur la version ${version.numero}` : question ? "Ta réponse" : "Ajouter une précision"}
              </label>
              <textarea id={`${id}-texte`} className={CLASSE_ZONE_TEXTE} maxLength={MESSAGE_MAX} value={texte} disabled={enCours} onChange={(e) => setTexte(e.target.value)} placeholder="Ex. : image 3, une phrase plus courte. Et change la photo de la première." />
              <ChampExemples valeur={exemples} changer={setExemples} preparer={(f) => preparerInspiration({ marqueId: c.marqueId, ...f })} disabled={enCours} />
              {photosOuvertes ? (
                <SelecteurMedias marqueId={c.marqueId} valeur={photos} onChange={setPhotos} max={PHOTOS_MAX} types={["IMAGE", "VIDEO"]} />
              ) : (
                <Button type="button" variant="outline" className="self-start" disabled={enCours} onClick={() => setPhotosOuvertes(true)}>
                  <Images aria-hidden="true" className="size-4" />
                  Changer les photos ({photos.length})
                </Button>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" disabled={enCours || envoiEnCours(exemples)} onClick={envoyer}>
                  <Send aria-hidden="true" className="size-4" />
                  Envoyer à Claude
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={enCours}
                  onClick={() => {
                    if (window.confirm("Abandonner cette création ? Les visuels déjà faits restent dans la médiathèque.")) executer(() => abandonner(c.id), () => router.push("/planner/publications/creer"));
                  }}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                  Abandonner
                </Button>
              </div>
            </div>
          )}
          {erreur && <Encart teinte="rouge" alerte>{erreur}</Encart>}
        </div>
      </CarteSection>
      </div>

      <div className="min-w-0">
      <CarteSection titre="Le résultat" icone={Images} teinte="coral" description={version ? `Version ${version.numero} sur ${c.versions.length}` : "La première version arrivera ici."}>
        {version && (
          <div className="flex min-w-0 flex-col gap-4">
            {c.versions.length > 1 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Versions">
                {c.versions.map((v) => (
                  <button key={v.numero} type="button" aria-pressed={v.numero === version.numero} onClick={() => setChoisie(v.numero)} className={cn("min-h-9 rounded-full border px-3 text-[13px] font-bold", v.numero === version.numero ? "border-navy-700 bg-navy-700 text-white" : "border-border hover:bg-muted")}>
                    Version {v.numero}
                  </button>
                ))}
              </div>
            )}
            {visuels.length > 0 ? (
              // Le doigt fait défiler les images d'un carrousel, comme sur le réseau.
              <ul className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2" aria-label={`${visuels.length} visuel${visuels.length > 1 ? "s" : ""}`} tabIndex={0}>
                {visuels.map((m, i) => (
                  <li key={m.id} className={cn("shrink-0 snap-center", visuels.length > 1 ? "w-[85%] max-w-[380px]" : "mx-auto w-full max-w-[380px]")}>
                    <VideoLisible
                      media={m}
                      alt={`Visuel ${i + 1} sur ${visuels.length}`}
                      tailles="380px"
                      affiche={version.montage?.couvertureId ? (medias[version.montage.couvertureId]?.url ?? null) : null}
                      className={cn("w-full rounded-[14px] border border-border", c.souhait === "reel" || c.souhait === "story" ? "aspect-[9/16]" : "aspect-[4/5]")}
                    />
                    {visuels.length > 1 && <p className="mt-1.5 text-center text-xs font-bold text-muted-foreground tabular-nums">Image {i + 1} sur {visuels.length}</p>}
                  </li>
                ))}
              </ul>
            ) : etat?.etat === "rate" ? (
              <Encart teinte="rouge" icone={TriangleAlert} titre="Les visuels n'ont pas pu être fabriqués">
                <p>{etat.message}</p>
                {!finie && !lectureSeule && version === derniere && (
                  <Button type="button" variant="outline" disabled={enCours} onClick={() => executer(() => relancer(c.id), () => undefined)}>
                    <RotateCcw aria-hidden="true" className="size-4" />
                    Relancer
                  </Button>
                )}
              </Encart>
            ) : (
              <Encart teinte="bleu" icone={Loader2} vivant titre="Les visuels se fabriquent">
                Une à trois minutes, si l&apos;ordinateur de l&apos;agence est allumé. Sinon, ils arriveront à son retour.
              </Encart>
            )}
            <div>
              <p className={CLASSE_LIBELLE}>Texte de la publication</p>
              <p className="rounded-[12px] bg-muted px-3.5 py-3 text-sm leading-relaxed break-words whitespace-pre-line text-foreground">{version.texte}</p>
            </div>
            {!finie && !lectureSeule && possibles.length > 0 && (
              <div className="flex min-w-0 flex-col gap-3 border-t border-border pt-4">
                <p className={cn(CLASSE_LIBELLE, "mb-0")}>Où la publier</p>
                <div className="flex flex-wrap gap-2">
                  {possibles.map((x) => (
                    <button key={x.id} type="button" aria-pressed={retenus.includes(x)} onClick={() => setEcartes((l) => (l.includes(x.id) ? l.filter((y) => y !== x.id) : [...l, x.id]))} className={cn("flex min-h-10 items-center gap-2 rounded-[12px] border px-3 text-[13px] font-bold", retenus.includes(x) ? "border-navy-700 bg-navy-50" : "border-border opacity-60 hover:opacity-100")}>
                      <PastilleReseau reseau={x.reseau} />
                      {x.libelle}
                      {retenus.includes(x) && <Check aria-hidden="true" className="size-4" />}
                    </button>
                  ))}
                </div>
                <Button type="button" size="lg" disabled={enCours || retenus.length === 0} onClick={garder}>
                  <Check aria-hidden="true" className="size-4" />
                  C&apos;est bon, passer à la publication
                </Button>
                <p className="text-xs text-muted-foreground">Rien ne part tout seul : tu pourras encore changer le texte, puis choisir l&apos;heure et programmer.</p>
              </div>
            )}
          </div>
        )}
      </CarteSection>
      </div>
    </div>
  );
}
