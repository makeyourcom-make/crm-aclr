"use client";

/** « Créer avec Claude » (contrat, section 94) : la première demande. */
import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { demarrer, preparerInspiration } from "@/app/(app)/planner/publications/actions-creation";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { SelecteurMedias } from "@planner/components/commun/selecteur-medias";
import { CLASSE_AIDE, CLASSE_LIBELLE, CLASSE_LISTE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { ChampExemples } from "@planner/components/exemples/champ-exemples";
import { Button } from "@planner/components/ui/button";
import { DEMANDE_MAX, LISTE_SOUHAITS, PHOTOS_MAX, SOUHAITS, type Souhait } from "@planner/lib/creation/regles";
import { envoiEnCours, messageComplet, SANS_EXEMPLE } from "@planner/lib/exemples/regles";
import type { MediaVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

export function NouvelleCreation({ clients, marqueDepart, heureLocale }: { clients: { id: string; nom: string }[]; marqueDepart: string | null; heureLocale: string | null }) {
  const id = useId();
  const router = useRouter();
  const [marqueId, setMarqueId] = useState(marqueDepart ?? (clients.length === 1 ? clients[0].id : ""));
  const [souhait, setSouhait] = useState<Souhait>("carrousel");
  const [demande, setDemande] = useState("");
  const [exemples, setExemples] = useState(SANS_EXEMPLE);
  const [photos, setPhotos] = useState<MediaVue[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, lancer] = useTransition();

  function envoyer() {
    if (!marqueId) return setErreur("Choisis d'abord le client.");
    if (!demande.trim()) return setErreur("Écris en quelques mots ce que tu veux.");
    const message = messageComplet(demande, exemples, false);
    if ("erreur" in message) return setErreur(message.erreur);
    setErreur(null);
    lancer(async () => {
      const r = await demarrer({ marqueId, souhait, demande: message.texte, mediaIds: photos.map((m) => m.id), heureLocale });
      if (!r.ok) return setErreur(r.erreur);
      router.push(`/planner/publications/creer/${r.id}`);
    });
  }

  return (
    <CarteSection titre="Que veux-tu créer ?" icone={Sparkles} teinte="coral" description="Explique ton idée, montre un exemple : Claude prépare, tu corriges.">
      <div className="flex min-w-0 flex-col gap-5">
        <div>
          <label htmlFor={`${id}-client`} className={CLASSE_LIBELLE}>Client</label>
          <select
            id={`${id}-client`}
            className={CLASSE_LISTE}
            value={marqueId}
            disabled={enCours}
            onChange={(e) => {
              setMarqueId(e.target.value);
              // Les photos et les fichiers joints appartiennent au client précédent.
              setPhotos([]);
              setExemples((x) => ({ ...x, fichiers: [] }));
            }}
          >
            <option value="">Choisir un client…</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>{c.nom}</option>
            ))}
          </select>
        </div>
        <fieldset disabled={enCours}>
          <legend className={CLASSE_LIBELLE}>Format</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {LISTE_SOUHAITS.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={souhait === s}
                onClick={() => setSouhait(s)}
                className={cn(
                  "min-h-11 rounded-[12px] border px-3 py-2.5 text-sm font-bold outline-none focus-visible:ring-4 focus-visible:ring-navy-100",
                  souhait === s ? "border-navy-700 bg-navy-700 text-white" : "border-border bg-card text-foreground hover:bg-muted",
                )}
              >
                {SOUHAITS[s].libelle}
              </button>
            ))}
          </div>
          <p className={CLASSE_AIDE}>{SOUHAITS[souhait].aide}.</p>
        </fieldset>
        <div>
          <label htmlFor={`${id}-demande`} className={CLASSE_LIBELLE}>Ce que je veux</label>
          <textarea
            id={`${id}-demande`}
            className={cn(CLASSE_ZONE_TEXTE, "min-h-[120px]")}
            maxLength={DEMANDE_MAX}
            value={demande}
            disabled={enCours}
            onChange={(e) => setDemande(e.target.value)}
            placeholder="Ex. : un carrousel dans le style de mon exemple, pour présenter le nouveau livre. Ton doux, 5 images, et on invite à passer à la librairie."
          />
        </div>
        {marqueId ? (
          <>
            <div>
              <p className={CLASSE_LIBELLE}>Mon inspiration</p>
              <ChampExemples valeur={exemples} changer={setExemples} preparer={(f) => preparerInspiration({ marqueId, ...f })} disabled={enCours} />
              <p className={CLASSE_AIDE}>Un lien Instagram, une image, une vidéo… Claude s&apos;en inspire, sans recopier.</p>
            </div>
            <div>
              <p className={CLASSE_LIBELLE}>Les photos à utiliser</p>
              <SelecteurMedias key={marqueId} marqueId={marqueId} valeur={photos} onChange={setPhotos} max={PHOTOS_MAX} types={["IMAGE", "VIDEO"]} />
              <p className={CLASSE_AIDE}>Celles du client. Sans photo choisie, Claude prend dans la médiathèque.</p>
            </div>
          </>
        ) : (
          <p className={CLASSE_AIDE}>Choisis le client pour ajouter ton inspiration et tes photos.</p>
        )}
        {erreur && <Encart teinte="rouge" alerte>{erreur}</Encart>}
        <div>
          <Button type="button" size="lg" disabled={enCours || envoiEnCours(exemples)} onClick={envoyer}>
            <Sparkles aria-hidden="true" className="size-4" />
            {enCours ? "Envoi…" : "Demander à Claude"}
          </Button>
        </div>
      </div>
    </CarteSection>
  );
}
