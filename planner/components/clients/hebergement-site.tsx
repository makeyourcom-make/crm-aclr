"use client";

/**
 * Hébergement d'un site, dans la ligne du canal (contrat, section 64) : la
 * plateforme (reconnue sur le site ou choisie), la voie d'accès de l'agent,
 * l'adresse de l'administration. Aucun mot de passe ne s'écrit ici.
 */
import { CircleCheck, CircleDashed, Loader2, Server, TriangleAlert, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { detecterHebergementSite, enregistrerHebergementSite } from "@/app/(app)/planner/clients/actions-site";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@planner/components/ui/dialog";
import { formatDateHeure } from "@planner/lib/format";
import {
  ACCES,
  accesConseille,
  administrationParDefaut,
  libelleAcces,
  libellePlateforme,
  NOTE_MAX,
  PLATEFORMES,
  type Acces,
  type Hebergement,
  type Plateforme,
} from "@planner/lib/hebergement/regles";
import type { CanalFiche } from "@planner/lib/marques/vues";
import { cn } from "@planner/lib/utils";

const CLASSE_BLOC = "flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[12px] bg-navy-50 px-3 py-2";
const CLASSE_ETAT = "inline-flex min-w-0 items-center gap-1.5 text-[13px] font-bold text-foreground";

export function HebergementSite({ canal, marqueId, hebergement }: { canal: CanalFiche; marqueId: string; hebergement: Hebergement | null }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [detection, demarrer] = useTransition();
  const connu = hebergement && hebergement.plateforme !== "inconnu";
  // Une coche seulement pour un accès essayé pour de vrai (section 81) ; ailleurs, l'accès est ce que l'équipe a indiqué.
  const verifie = canal.site?.wordpress.etat === "RELIE" || canal.site?.netlify.etat === "RELIE";

  function detecter() {
    demarrer(async () => {
      const r = await detecterHebergementSite({ marqueId, canalId: canal.id });
      if (!r.ok) {
        toast.error(r.erreur);
        return;
      }
      toast.success(
        r.reconnue === "inconnu"
          ? "Plateforme pas reconnue sur la page d'accueil : choisis-la à la main."
          : `Site reconnu : ${libellePlateforme(r.reconnue as Plateforme)}.`,
      );
      router.refresh();
    });
  }

  return (
    <div className={CLASSE_BLOC}>
      <span className={cn(CLASSE_ETAT, "mr-auto")}>
        {verifie ? (
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-win-700" />
        ) : connu ? (
          <Server aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className={cn("truncate", !connu && "font-semibold text-muted-foreground")}>
          {connu
            ? `Hébergement : ${libellePlateforme(hebergement.plateforme)} · ${
                hebergement.acces === "aucun" && accesConseille(hebergement.plateforme) !== "aucun"
                  ? `à prévoir : ${libelleAcces(accesConseille(hebergement.plateforme)).toLowerCase()}`
                  : `${libelleAcces(hebergement.acces).toLowerCase()}${verifie ? "" : hebergement.acces === "aucun" ? "" : " (indiqué, pas testé)"}`
              }`
            : "Hébergement : pas encore renseigné"}
        </span>
      </span>
      {canal.actif && canal.urlPublique && (
        <Button type="button" variant="ghost" size="sm" disabled={detection} onClick={detecter}>
          {detection ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Wand2 aria-hidden="true" />}
          Reconnaître
        </Button>
      )}
      <Button type="button" variant={connu ? "outline" : "default"} size="sm" onClick={() => setOuvert(true)}>
        <Server aria-hidden="true" />
        {connu ? "Hébergement" : "Renseigner"}
      </Button>
      {ouvert && <DialogueHebergement canal={canal} marqueId={marqueId} hebergement={hebergement} onFermer={() => setOuvert(false)} />}
    </div>
  );
}

function DialogueHebergement({
  canal,
  marqueId,
  hebergement,
  onFermer,
}: {
  canal: CanalFiche;
  marqueId: string;
  hebergement: Hebergement | null;
  onFermer(): void;
}) {
  const id = useId();
  const router = useRouter();
  const [plateforme, setPlateforme] = useState<Plateforme>(hebergement?.plateforme ?? "inconnu");
  const [acces, setAcces] = useState<Acces>(hebergement?.acces ?? "aucun");
  const [administration, setAdministration] = useState(hebergement?.administration ?? "");
  const [note, setNote] = useState(hebergement?.note ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  // « Accès automatique » ne se coche pas à la main : il vient d'une connexion essayée (sections 81 et 83).
  const bouton = plateforme === "wordpress" ? "Connecter WordPress" : plateforme === "netlify" ? "Connecter Netlify" : null;
  const relie = plateforme === "wordpress" ? canal.site?.wordpress.etat === "RELIE" : canal.site?.netlify.etat === "RELIE";

  function choisirPlateforme(p: Plateforme) {
    setPlateforme(p);
    if (!administration && canal.urlPublique) setAdministration(administrationParDefaut(p, canal.urlPublique));
  }

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    demarrer(async () => {
      const r = await enregistrerHebergementSite({ marqueId, canalId: canal.id, plateforme, acces, administration: administration.trim(), note });
      if (!r.ok) {
        setErreur(r.erreur);
        return;
      }
      toast.success("Hébergement enregistré.");
      router.refresh();
      onFermer();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !enCours && onFermer()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl" showCloseButton={false}>
        <form className="grid gap-4" onSubmit={envoyer} noValidate>
          <DialogHeader>
            <DialogTitle className="font-display text-lg leading-tight font-extrabold">{`Hébergement de ${canal.libelle}`}</DialogTitle>
            <DialogDescription>
              Où vit le site et comment l&apos;agent y entre pour le référencement et le blog. N&apos;écris jamais de mot de
              passe ici.
              {hebergement?.verifieLe ? ` Dernière reconnaissance : ${formatDateHeure(hebergement.verifieLe)}.` : ""}
            </DialogDescription>
          </DialogHeader>

          <div>
            <label htmlFor={`${id}-plateforme`} className={CLASSE_LIBELLE}>
              Plateforme
            </label>
            <select id={`${id}-plateforme`} value={plateforme} disabled={enCours} onChange={(e) => choisirPlateforme(e.target.value as Plateforme)} className={CLASSE_CHAMP}>
              {PLATEFORMES.map((p) => (
                <option key={p.cle} value={p.cle}>
                  {p.libelle}
                </option>
              ))}
            </select>
          </div>

          <fieldset>
            <legend className={CLASSE_LIBELLE}>Comment l&apos;agent y entre</legend>
            <div className="grid gap-2">
              {ACCES.filter((a) => a.cle !== "automatique" || !bouton || relie).map((a) => (
                <label
                  key={a.cle}
                  className={cn(
                    "flex cursor-pointer gap-2.5 rounded-[12px] border px-3 py-2.5",
                    acces === a.cle ? "border-navy-700 bg-navy-50" : "border-border",
                  )}
                >
                  <input type="radio" name={`${id}-acces`} value={a.cle} checked={acces === a.cle} disabled={enCours} onChange={() => setAcces(a.cle)} className="mt-1" />
                  <span>
                    <span className="block text-[13px] font-bold text-foreground">{a.libelle}</span>
                    <span className="block text-xs text-muted-foreground">{a.aide}</span>
                  </span>
                </label>
              ))}
            </div>
            {bouton && !relie && (
              <p className={CLASSE_AIDE}>{`L'accès automatique se met en place avec le bouton « ${bouton} » de ce site.`}</p>
            )}
          </fieldset>

          <div>
            <label htmlFor={`${id}-admin`} className={CLASSE_LIBELLE}>
              Adresse de l&apos;administration (facultatif)
            </label>
            <input
              id={`${id}-admin`}
              type="url"
              value={administration}
              disabled={enCours}
              onChange={(e) => setAdministration(e.target.value)}
              placeholder="https://exemple.ch/wp-admin/"
              className={CLASSE_CHAMP}
            />
          </div>

          <div>
            <label htmlFor={`${id}-note`} className={CLASSE_LIBELLE}>
              À savoir pour y entrer (facultatif)
            </label>
            <textarea
              id={`${id}-note`}
              rows={3}
              maxLength={NOTE_MAX}
              value={note}
              disabled={enCours}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Compte Netlify de l'agence, site « exemple » ; fenêtre WordPress sur le poste…"
              className={CLASSE_ZONE_TEXTE}
            />
            <p className={CLASSE_AIDE}>Sans mot de passe ni clé : ceux-là restent dans le poste ou chez l&apos;hébergeur.</p>
          </div>

          {erreur && (
            <Encart teinte="rouge" icone={TriangleAlert} alerte>
              {erreur}
            </Encart>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={enCours} onClick={onFermer}>
              Fermer
            </Button>
            <Button type="submit" disabled={enCours}>
              {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
