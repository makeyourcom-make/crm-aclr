"use client";

/**
 * Fiche d'un client, onglet « Propositions » (contrat, section 44) : ce que
 * l'agent propose, à accepter, corriger ou refuser, et son bouton d'arrêt.
 * Accepter crée un brouillon ; « Accepter et programmer » n'existe que devant une vidéo prête.
 * « Story Instagram après chaque vidéo » et robots du client : section 77.
 * « Publier tout seul » (section 50) : le Planner programme lui-même ce qui remplit toutes les règles.
 */
import { CalendarCheck, Check, Clapperboard, Loader2, PencilLine, RotateCcw, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { accepterPropositionDeLAgent, annulerRetoucheDeLAgent, changerAgent, changerAutonomie, changerStories, demanderRetoucheDeLAgent, preparerExempleDeLAgent, refuserPropositionDeLAgent, relancerMontageDeLAgent } from "@/app/(app)/planner/clients/actions-agent";
import { InterrupteurExplique } from "@planner/components/clients/champs";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { ChampExemples } from "@planner/components/exemples/champ-exemples";
import { ListeExemples } from "@planner/components/exemples/liste-exemples";
import { Button } from "@planner/components/ui/button";
import type { CibleSaisie } from "@planner/components/publications/formulaire";
import { ReglagesCanal } from "@planner/components/publications/reglages-canal";
import { MediasPublication } from "@planner/components/validation/medias-publication";
import type { Reseau } from "@myc/planner-prisma";
import type { EtatAgent } from "@planner/lib/agent";
import { estPerimee, heureDuCompte, postDeDepart, RETOUCHE_MAX, TEXTE_PROPOSE_MAX, texteDuCompte, type EtatMontage, type PropositionAgent } from "@planner/lib/agent/regles";
import { envoiEnCours, messageComplet, SANS_EXEMPLE, separerExemples } from "@planner/lib/exemples/regles";
import { formatDateHeure } from "@planner/lib/format";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import { CATEGORIES_YOUTUBE, RESEAUX } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

export function SectionAgent({ marqueId, etat }: { marqueId: string; etat: EtatAgent }) {
  const id = useId();
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const { agent, comptes, maintenantLocal } = etat;
  const aDecider = agent.propositions.filter((p) => p.statut === "a_decider" && !estPerimee(p, maintenantLocal));
  const enRetouche = agent.propositions.filter((p) => p.statut === "a_retoucher");
  const passees = agent.propositions.filter((p) => !aDecider.includes(p) && !enRetouche.includes(p)).slice(0, 15);

  function basculer(actif: boolean) {
    demarrer(async () => {
      const resultat = await changerAgent({ marqueId, actif });
      if (!resultat.ok) return void toast.error(resultat.erreur);
      toast.success(actif ? "L'agent est en marche." : "L'agent est arrêté : il ne propose plus rien.");
      router.refresh();
    });
  }
  function basculerSeul(actif: boolean) {
    demarrer(async () => {
      const resultat = await changerAutonomie({ marqueId, actif });
      if (!resultat.ok) return void toast.error(resultat.erreur);
      toast.success(actif ? "L'agent programme désormais seul les vidéos prêtes." : "L'agent ne publie plus seul : l'équipe décide de tout.");
      router.refresh();
    });
  }
  function basculerStories(actif: boolean) {
    demarrer(async () => {
      const resultat = await changerStories({ marqueId, actif });
      if (!resultat.ok) return void toast.error(resultat.erreur);
      toast.success(actif ? "Une story Instagram suivra chaque vidéo de l'agent." : "Plus de story automatique.");
      router.refresh();
    });
  }
  function annulerDemande(propositionId: string) {
    demarrer(async () => {
      const resultat = await annulerRetoucheDeLAgent({ marqueId, propositionId });
      if (!resultat.ok) return void toast.error(resultat.erreur);
      toast.success("Demande annulée : la proposition est de nouveau à décider.");
      router.refresh();
    });
  }
  const seul = agent.autonome;

  return (
    <div className="flex flex-col gap-5">
      <InterrupteurExplique
        id={`${id}-marche`}
        libelle={agent.actif ? "Agent en marche" : "Agent à l'arrêt"}
        explication="Il propose, l'équipe décide. Il ne publie rien et le client ne voit pas cette page."
        actif={agent.actif}
        onChange={basculer}
        disabled={enCours}
      />
      {agent.actif && (
        <p className={CLASSE_AIDE}>
          {agent.robots
            ? `Ses robots : ${agent.robots}`
            : "Pris en charge automatiquement par les robots communs, chaque matin dès le prochain passage : recherche de vidéos vers 8h, préparation des publications vers 9h30."}
        </p>
      )}
      {agent.actif && !etat.ficheRelue && (
        <Encart teinte="or" titre="Il manque la fiche de marque">
          L&apos;agent ne peut rien préparer tant que la fiche de marque de ce client n&apos;est pas remplie et enregistrée.
        </Encart>
      )}
      <InterrupteurExplique
        id={`${id}-seul`}
        libelle={seul?.actif ? `Publier tout seul : allumé par ${seul.parNom}` : "Publier tout seul : éteint"}
        explication="Dès que la vidéo est montée, elle est programmée à l'heure choisie par l'agent. Tu la vois dans le calendrier (« Agent · ») et tu peux l'annuler jusqu'à sa sortie. Un envoi en échec éteint cet interrupteur."
        actif={seul?.actif ?? false}
        onChange={basculerSeul}
        disabled={enCours || (!agent.actif && !seul?.actif)}
      />
      {comptes.some((c) => c.reseau === "INSTAGRAM") && (
        <InterrupteurExplique
          id={`${id}-stories`}
          libelle={agent.stories?.actif ? `Story après chaque vidéo : allumée par ${agent.stories.parNom}` : "Story après chaque vidéo : éteinte"}
          explication="Une dizaine de minutes après la parution d'une vidéo de l'agent sur Instagram, une story part toute seule : la vidéo si le compte est relié par la connexion officielle de Meta, son image de couverture s'il publie par une fenêtre."
          actif={agent.stories?.actif ?? false}
          onChange={basculerStories}
          disabled={enCours || (!agent.actif && !agent.stories?.actif)}
        />
      )}
      {seul && !seul.actif && seul.arret && (
        <Encart teinte="or" titre="L'agent ne publie plus seul">
          {`${seul.arret} Il est revenu aux propositions. Les vidéos déjà programmées restent prévues : regarde-les dans le calendrier. Règle le problème, puis rallume l'interrupteur.`}
        </Encart>
      )}

      <CarteSection
        id="propositions"
        titre="À décider"
        icone={Sparkles}
        teinte="violet"
        description="Accepter crée un brouillon à relire. Quand la vidéo est prête, tu peux aussi la programmer d'ici."
      >
        {enRetouche.length > 0 && (
          <ul className={cn("flex flex-col gap-3", aDecider.length > 0 && "mb-5")}>
            {enRetouche.map((p) => (
              <li key={p.id}>
                <Encart teinte="or" icone={PencilLine} titre={`En cours de modification : ${p.idee}`}>
                  {`${p.retouche?.parNom ?? "L'équipe"} a demandé : « ${separerExemples(p.retouche?.demande ?? "").texte.replace(/[.!…\s]+$/, "")} ». ${p.retouche?.blocage ? `L'agent n'y arrive pas : ${p.retouche.blocage.replace(/[.!…\s]+$/, "")}. Il réessaiera ; tu peux aussi annuler et préciser ta demande.` : "L'agent prépare une nouvelle version, dans l'heure en journée. Elle arrivera ici, à décider."}`}
                  <ListeExemples exemples={separerExemples(p.retouche?.demande ?? "").exemples} />
                  <Button type="button" variant="outline" size="sm" className="mt-2 flex min-h-11 sm:min-h-9" disabled={enCours} onClick={() => annulerDemande(p.id)}>
                    Annuler cette demande
                  </Button>
                </Encart>
              </li>
            ))}
          </ul>
        )}
        {aDecider.length === 0 ? (
          enRetouche.length > 0 ? null : (
          <EtatVide
            icone={Sparkles}
            titre="Rien à décider"
            description={agent.actif ? "Les prochaines propositions de l'agent arriveront ici." : "L'agent est à l'arrêt : remets-le en marche pour recevoir des propositions."}
          />
          )
        ) : (
          <ul className="flex flex-col gap-5">
            {aDecider.map((p) => (
              <li key={p.id}>
                <Proposition
                  marqueId={marqueId}
                  proposition={p}
                  comptes={comptes}
                  medias={[...p.mediaIds, ...(p.montage?.couvertureId ? [p.montage.couvertureId] : [])].flatMap((m) => etat.medias[m] ?? [])}
                  montage={etat.montages[p.id] ?? null}
                  minimum={maintenantLocal}
                  fuseau={etat.fuseau}
                />
              </li>
            ))}
          </ul>
        )}
      </CarteSection>

      {passees.length > 0 && (
        <CarteSection id="propositions-passees" titre="Déjà traitées" icone={Check} teinte="navy" description="L'agent relit tes corrections et tes refus avant de proposer à nouveau.">
          <ul className="divide-y divide-border">
            {passees.map((p) => (
              <li key={p.id} className="py-3 first:pt-0 last:pb-0">
                <p className="text-sm font-bold break-words text-foreground">{p.idee}</p>
                <p className="mt-0.5 text-[13px] leading-relaxed break-words text-muted-foreground">
                  {p.statut === "a_decider"
                    ? "Heure passée sans décision"
                    : p.statut === "retouchee"
                      ? `Modifiée à la demande de ${p.retouche?.parNom ?? "l'équipe"}${p.retouche ? ` : « ${separerExemples(p.retouche.demande).texte} »` : ""} · remplacée par la version ${p.version + 1}`
                      : `${p.statut === "acceptee" ? "Acceptée" : "Refusée"} par ${p.decidePar}${p.decideLe ? `, ${formatDateHeure(p.decideLe)}` : ""}${p.texteCorrige ? " · texte corrigé" : ""}${p.motif ? ` · ${p.motif}` : ""}`}
                </p>
                {p.publicationId && (
                  <Link href={`/planner/publications/${p.publicationId}`} className="text-[13px] font-bold text-info-700 underline-offset-4 hover:underline">
                    Ouvrir la publication
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </CarteSection>
      )}
    </div>
  );
}

/** Formats créés en images (section 58) : les titres parlent d'images, pas de vidéo. */
const TITRES_IMAGES = {
  en_cours: "Images en cours de création",
  pret: "Images créées",
  rate: "Les images n'ont pas été créées",
  mediatheque: "Images de la médiathèque",
  a_ajouter: "Images à ajouter au brouillon",
} as const;
const EN_IMAGES = ["carrousel", "visuel", "story"];

const TITRES_VIDEO = {
  en_cours: "Vidéo en cours de montage",
  pret: "Vidéo montée, avec sa couverture",
  rate: "La vidéo n'a pas été montée",
  mediatheque: "Vidéo de la médiathèque",
  a_ajouter: "Vidéo à ajouter au brouillon",
} as const;

function Proposition({
  marqueId,
  proposition: p,
  comptes,
  medias,
  montage,
  minimum,
  fuseau,
}: {
  marqueId: string;
  proposition: PropositionAgent;
  comptes: EtatAgent["comptes"];
  medias: EtatAgent["medias"][string][];
  montage: EtatMontage | null;
  minimum: string;
  fuseau: string;
}) {
  const id = useId();
  const router = useRouter();
  // Un post par réseau (section 62) : son texte, son heure, son format et ses réglages, comme dans « Nouvelle publication ».
  const [posts, setPosts] = useState<Record<string, PostCarte>>(() => Object.fromEntries(comptes.map((c) => [c.id, postDeLaCarte(p, c)])));
  const [onglet, setOnglet] = useState<string | null>(null);
  const [choisis, setChoisis] = useState(() => p.canalIds.filter((c) => comptes.some((x) => x.id === c)));
  const comptesCoches = comptes.filter((c) => choisis.includes(c.id));
  const ouvert = comptesCoches.find((c) => c.id === onglet) ?? comptesCoches[0] ?? null;
  const post = ouvert ? posts[ouvert.id] : null;
  const changeDe = (c: { id: string; reseau: Reseau }) => JSON.stringify(posts[c.id]) !== JSON.stringify(postDeLaCarte(p, c));
  const [mode, setMode] = useState<"refus" | "retouche" | null>(null);
  const [portee, setPortee] = useState<string>("tout");
  const [motif, setMotif] = useState("");
  const [demande, setDemande] = useState("");
  const [exemples, setExemples] = useState(SANS_EXEMPLE);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const corrige = comptesCoches.some(changeDe) || choisis.length !== p.canalIds.length || choisis.some((c) => !p.canalIds.includes(c));
  const bloque = enCours || montage?.etat === "en_cours" || choisis.length === 0 || comptesCoches.some((c) => !posts[c.id]?.texte.trim() || !posts[c.id]?.heureLocale);
  const heuresDistinctes = new Set(comptesCoches.map((c) => posts[c.id]?.heureLocale)).size;
  function changerPost(canalId: string, maj: (x: PostCarte) => PostCarte) {
    setPosts((t) => ({ ...t, [canalId]: maj(t[canalId]) }));
  }
  const aReconnecter = comptes.filter((c) => c.aReconnecter && choisis.includes(c.id));

  function accepter(programmer: boolean) {
    setErreur(null);
    demarrer(async () => {
      const r = await accepterPropositionDeLAgent({
        marqueId,
        propositionId: p.id,
        posts: comptesCoches.map((c) => {
          const x = posts[c.id];
          return { canalId: c.id, texte: x.texte, heureLocale: x.heureLocale, format: x.cible.format, titre: x.cible.titre.trim() || null, options: x.cible.options };
        }),
        programmer,
      });
      if (!r.ok) return setErreur(r.erreur);
      const n = r.publicationIds.length;
      const ouvrir = { action: { label: n > 1 ? "Calendrier" : "Ouvrir", onClick: () => router.push(n > 1 ? "/planner/calendrier" : `/planner/publications/${r.publicationId}`) } };
      if (r.blocage) toast.warning(`${n > 1 ? `${n} brouillons créés` : "Brouillon créé"}, mais pas programmé. ${r.blocage}`, { ...ouvrir, duration: 15_000 });
      else toast.success(programmer ? (n > 1 ? `${n} publications programmées, une par heure choisie.` : "Publication programmée.") : n > 1 ? `${n} brouillons créés, un par heure choisie.` : "Brouillon créé.", ouvrir);
      router.refresh();
    });
  }
  function relancer() {
    setErreur(null);
    demarrer(async () => {
      const r = await relancerMontageDeLAgent({ marqueId, propositionId: p.id });
      if (!r.ok) return setErreur(r.erreur);
      toast.success("Le montage est relancé.");
      router.refresh();
    });
  }
  function demanderModification() {
    const message = messageComplet(demande, exemples, false);
    if ("erreur" in message) return setErreur(message.erreur);
    setErreur(null);
    demarrer(async () => {
      // « Tout » : le visuel, l'idée, l'heure… pour tous les réseaux d'un coup. Sinon : le texte d'un seul réseau.
      const r = await demanderRetoucheDeLAgent({
        marqueId,
        propositionId: p.id,
        demande: message.texte,
        canalId: portee === "tout" ? null : portee,
        textes: Object.fromEntries(comptesCoches.filter((c) => posts[c.id].texte !== texteDuCompte(p, c.id)).map((c) => [c.id, posts[c.id].texte])),
      });
      if (!r.ok) return setErreur(r.erreur);
      toast.success("Demande envoyée : l'agent refait cette proposition.");
      router.refresh();
    });
  }
  function refuser() {
    setErreur(null);
    demarrer(async () => {
      const r = await refuserPropositionDeLAgent({ marqueId, propositionId: p.id, motif });
      if (!r.ok) return setErreur(r.erreur);
      toast.success("Proposition refusée.");
      router.refresh();
    });
  }

  return (
    <article aria-labelledby={`${id}-idee`} className="flex min-w-0 flex-col gap-4 rounded-[14px] border border-border p-4">
      <div className="min-w-0">
        <h3 id={`${id}-idee`} className="text-base font-extrabold break-words text-foreground">
          {p.idee}
        </h3>
        <p className="mt-1 text-sm leading-relaxed break-words text-foreground">{p.pourquoi}</p>
      </div>
      {p.versionDe && p.retouche && (
        <Encart teinte="vert" icone={PencilLine} titre={`Version ${p.version}, refaite à la demande de ${p.retouche.parNom}`}>
          {`« ${separerExemples(p.retouche.demande).texte} »`}
          <ListeExemples exemples={separerExemples(p.retouche.demande).exemples} />
        </Encart>
      )}
      {p.seul && <Encart teinte="or">{`Laissée à l'équipe : ${p.seul}`}</Encart>}

      <div className="flex min-w-0 gap-2.5 rounded-[12px] bg-navy-50 px-3.5 py-3">
        <Clapperboard aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-navy-500" />
        <div className="min-w-0 text-sm leading-relaxed break-words text-foreground">
          <p className="font-bold">{(EN_IMAGES.includes(p.montage?.plan.format ?? "") ? TITRES_IMAGES : TITRES_VIDEO)[montage?.etat ?? (medias.length > 0 ? "mediatheque" : "a_ajouter")]}</p>
          <p>{p.video}</p>
          {p.montage && !EN_IMAGES.includes(p.montage.plan.format) && <p className="text-muted-foreground">Musique : {p.montage.sonRepris ?? (p.montage.plan.format === "clip" ? "le son d'origine de la vidéo" : "créée pour cette vidéo")}</p>}
          {p.youtube && (p.youtube.categorie || p.youtube.motsCles?.length) ? (
            <p className="text-muted-foreground">
              YouTube :{" "}
              {[
                p.youtube.categorie && `catégorie « ${CATEGORIES_YOUTUBE.find((c) => c.id === p.youtube?.categorie)?.libelle ?? p.youtube.categorie} »`,
                p.youtube.motsCles?.length && `mots-clés ${p.youtube.motsCles.join(", ")}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
          {medias.length > 0 && <MediasPublication medias={medias} taille="petite" className="mt-2" />}
          {montage?.etat === "en_cours" && <p className="mt-1 text-muted-foreground">Elle se monte sur l&apos;ordinateur de l&apos;agence. Recharge la page dans quelques minutes.</p>}
          {montage?.etat === "rate" && (
            <div className="mt-2 flex flex-col items-start gap-2">
              <Encart teinte="rouge">{montage.message}</Encart>
              <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={relancer}>
                <RotateCcw aria-hidden="true" />
                Relancer le montage
              </Button>
            </div>
          )}
        </div>
      </div>

      <fieldset className="min-w-0">
        <legend className={CLASSE_LIBELLE}>Réseaux</legend>
        <div className="flex flex-wrap gap-2">
          {comptes.map((c) => {
            const coche = choisis.includes(c.id);
            return (
              <label
                key={c.id}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2 rounded-[12px] border px-3 text-[13px] font-bold text-foreground",
                  coche ? "border-navy-700 bg-navy-50" : "border-border bg-card",
                )}
              >
                <input
                  type="checkbox"
                  checked={coche}
                  disabled={enCours}
                  onChange={() => setChoisis((l) => (coche ? l.filter((x) => x !== c.id) : [...l, c.id]))}
                  className="size-4 accent-navy-700"
                />
                <PastilleReseau reseau={c.reseau} taille="xs" />
                {LIBELLES_RESEAU[c.reseau]}
              </label>
            );
          })}
        </div>
        {aReconnecter.length > 0 && (
          <p className={CLASSE_AIDE}>
            {`${aReconnecter.map((c) => LIBELLES_RESEAU[c.reseau]).join(", ")} : compte à reconnecter avant de pouvoir programmer.`}
          </p>
        )}
      </fieldset>

      <div className="min-w-0">
        <p id={`${id}-posts-titre`} className={CLASSE_LIBELLE}>
          Un post par réseau
        </p>
        {comptesCoches.length > 0 && (
          <div role="tablist" aria-labelledby={`${id}-posts-titre`} className="mb-3 flex flex-wrap gap-2">
            {comptesCoches.map((c) => {
              const actif = c.id === ouvert?.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={actif}
                  aria-controls={`${id}-post`}
                  onClick={() => setOnglet(c.id)}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-[12px] border px-3 text-left text-[13px] font-bold text-foreground",
                    actif ? "border-navy-700 bg-navy-50" : "border-border bg-card",
                  )}
                >
                  <PastilleReseau reseau={c.reseau} taille="xs" />
                  <span>
                    {comptesCoches.filter((x) => x.reseau === c.reseau).length > 1 ? c.libelle : LIBELLES_RESEAU[c.reseau]}
                    <span className="block text-[12px] font-semibold text-muted-foreground">
                      {formatHeureCourte(posts[c.id]?.heureLocale)}
                      {changeDe(c) ? " · modifié" : ""}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {ouvert && post ? (
          <div id={`${id}-post`} role="tabpanel" className="flex min-w-0 flex-col gap-3 rounded-[14px] border border-border p-3.5">
            <div>
              <label htmlFor={`${id}-texte`} className={CLASSE_LIBELLE}>
                {`Texte pour ${LIBELLES_RESEAU[ouvert.reseau]}`}
              </label>
              <textarea
                id={`${id}-texte`}
                value={post.texte}
                maxLength={TEXTE_PROPOSE_MAX}
                onChange={(e) => changerPost(ouvert.id, (x) => ({ ...x, texte: e.target.value }))}
                disabled={enCours}
                className={cn(CLASSE_ZONE_TEXTE, "field-sizing-content")}
              />
              <p className={CLASSE_AIDE}>
                {`${post.texte.length} caractères${RESEAUX[ouvert.reseau].texteMax ? ` sur ${RESEAUX[ouvert.reseau].texteMax}` : ""}`}
              </p>
            </div>
            <div className="max-w-[15rem]">
              <label htmlFor={`${id}-heure`} className={CLASSE_LIBELLE}>
                {`Date et heure sur ${LIBELLES_RESEAU[ouvert.reseau]}`}
              </label>
              <input
                id={`${id}-heure`}
                type="datetime-local"
                min={minimum}
                value={post.heureLocale}
                onChange={(e) => changerPost(ouvert.id, (x) => ({ ...x, heureLocale: e.target.value }))}
                disabled={enCours}
                className={CLASSE_CHAMP}
              />
            </div>
            <ReglagesCanal
              key={ouvert.id}
              cible={post.cible}
              libelle={ouvert.libelle}
              fuseau={fuseau}
              texteCommun={post.texte}
              marqueId={marqueId}
              onChange={(modifier) => changerPost(ouvert.id, (x) => ({ ...x, cible: modifier(x.cible) }))}
              disabled={enCours}
              sansTexte
            />
          </div>
        ) : (
          <p className={CLASSE_AIDE}>Coche au moins un réseau pour voir son post.</p>
        )}
        {comptesCoches.length > 1 && (
          <p className={CLASSE_AIDE}>
            {heuresDistinctes > 1
              ? `Chaque réseau sort à son heure : ${heuresDistinctes} publications seront créées.`
              : "Tous les réseaux sortent à la même heure : change l'heure d'un réseau pour le décaler."}
          </p>
        )}
      </div>

      {erreur && <Encart teinte="rouge">{erreur}</Encart>}
      {medias.length > 0 && <p className={cn(CLASSE_AIDE, "mt-0")}>« Accepter et programmer » : la vidéo sortira à l&apos;heure choisie, visible par tout le monde.</p>}

      {mode === "retouche" ? (
        <div className="flex flex-col gap-2">
          <fieldset>
            <legend className={CLASSE_LIBELLE}>La modification porte sur</legend>
            <div className="flex flex-wrap gap-2">
              {[{ id: "tout", libelle: "Tout (visuel, idée, tous les réseaux)", reseau: null }, ...comptesCoches.map((c) => ({ id: c.id, libelle: `Le texte ${comptesCoches.filter((x) => x.reseau === c.reseau).length > 1 ? c.libelle : LIBELLES_RESEAU[c.reseau]} seulement`, reseau: c.reseau }))].map((o) => (
                <label
                  key={o.id}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2 rounded-[12px] border px-3 text-[13px] font-bold text-foreground",
                    portee === o.id ? "border-navy-700 bg-navy-50" : "border-border bg-card",
                  )}
                >
                  <input type="radio" name={`${id}-portee`} checked={portee === o.id} onChange={() => setPortee(o.id)} disabled={enCours} className="size-4 accent-navy-700" />
                  {o.reseau && <PastilleReseau reseau={o.reseau} taille="xs" />}
                  {o.libelle}
                </label>
              ))}
            </div>
          </fieldset>
          <label htmlFor={`${id}-demande`} className={cn(CLASSE_LIBELLE, "mb-0")}>
            Qu&apos;est-ce qui doit changer ?
          </label>
          <textarea
            id={`${id}-demande`}
            value={demande}
            maxLength={RETOUCHE_MAX}
            onChange={(e) => setDemande(e.target.value)}
            disabled={enCours}
            placeholder={portee === "tout" ? "Ex. : reprendre la présentation de l'exemple ci-dessous, avec nos couleurs." : "Ex. : remplacer ce texte par « … », un ton plus chaleureux."}
            className={cn(CLASSE_ZONE_TEXTE, "field-sizing-content")}
          />
          <ChampExemples valeur={exemples} changer={setExemples} preparer={(f) => preparerExempleDeLAgent({ marqueId, ...f })} disabled={enCours} />
          <p className={cn(CLASSE_AIDE, "mt-0")}>
            {portee === "tout"
              ? "L'agent refait cette proposition pour tous les réseaux d'un coup, puis s'en souvient pour les suivantes."
              : "L'agent ne change que ce texte ; le reste de la proposition ne bouge pas."}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" size="lg" disabled={enCours || !demande.trim() || envoiEnCours(exemples)} onClick={demanderModification}>
              {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <PencilLine aria-hidden="true" />}
              Envoyer la demande
            </Button>
            <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={() => setMode(null)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : mode === "refus" ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-motif`} className={cn(CLASSE_LIBELLE, "mb-0")}>
            Pourquoi ? (facultatif, l&apos;agent en tiendra compte)
          </label>
          <input id={`${id}-motif`} value={motif} maxLength={300} onChange={(e) => setMotif(e.target.value)} disabled={enCours} className={CLASSE_CHAMP} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" variant="destructive" size="lg" disabled={enCours} onClick={refuser}>
              {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <X aria-hidden="true" />}
              Confirmer le refus
            </Button>
            <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={() => setMode(null)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {medias.length > 0 && (
            <Button type="button" size="lg" disabled={bloque} onClick={() => accepter(true)}>
              {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CalendarCheck aria-hidden="true" />}
              Accepter et programmer
            </Button>
          )}
          <Button type="button" variant={medias.length > 0 ? "outline" : "default"} size="lg" disabled={bloque} onClick={() => accepter(false)}>
            <Check aria-hidden="true" />
            {medias.length > 0 ? "Garder en brouillon" : corrige ? "Accepter avec mes corrections" : "Accepter"}
          </Button>
          <Button type="button" variant="outline" size="lg" disabled={enCours || montage?.etat === "en_cours"} onClick={() => setMode("retouche")}>
            <PencilLine aria-hidden="true" />
            Demander une modification
          </Button>
          <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={() => setMode("refus")}>
            <X aria-hidden="true" />
            Refuser
          </Button>
        </div>
      )}
    </article>
  );
}

/** Le post d'un réseau dans la carte : texte, heure, et la cible comme dans « Nouvelle publication » (section 62). */
interface PostCarte {
  texte: string;
  heureLocale: string;
  cible: CibleSaisie;
}

function postDeLaCarte(p: PropositionAgent, c: { id: string; reseau: Reseau }): PostCarte {
  const depart = postDeDepart(p, c);
  return {
    texte: texteDuCompte(p, c.id),
    heureLocale: heureDuCompte(p, c.id),
    cible: { canalId: c.id, reseau: c.reseau, format: depart.format, textePropre: false, texte: "", titre: depart.titre, options: depart.options },
  };
}

/** « ven. 19.12 à 12:00 », sans dépendre du fuseau de l'appareil. */
function formatHeureCourte(heureLocale: string | undefined): string {
  if (!heureLocale) return "heure à choisir";
  const [jour, heure] = heureLocale.split("T");
  const [a, m, j] = jour.split("-").map(Number);
  const nom = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."][new Date(Date.UTC(a, m - 1, j)).getUTCDay()];
  return `${nom} ${String(j).padStart(2, "0")}.${String(m).padStart(2, "0")} à ${heure}`;
}
