"use client";

/**
 * Écran « Connexions » : état du poste de publication, liste des fenêtres
 * connectées, et pour chacune : l'ouvrir pour s'y connecter soi-même, vérifier
 * la connexion, y rattacher des canaux.
 *
 * La page se rafraîchit seule toutes les quelques secondes : une connexion
 * faite dans la fenêtre apparaît ici sans rien toucher.
 */
import type { Reseau, StatutConnexion } from "@myc/planner-prisma";
import { AppWindow, CircleCheck, Link2, Plus, Power, RefreshCw, Trash2, TriangleAlert, Unlink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_LISTE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import type { ResultatAction } from "@planner/lib/erreurs";
import { formatRelatif } from "@planner/lib/format";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import type { ModePublication } from "@planner/lib/mode";
import type { EtatPoste, SessionVue } from "@planner/lib/poste";

import { creerFenetre, ordonner, rattacher, supprimerFenetre } from "@/app/(app)/planner/connexions/actions";

// YouTube et la fiche Google n'y sont pas : Google refuse la connexion dans une fenêtre pilotée
// (YouTube passe par la connexion officielle, plus bas sur la page ; contrat, section 15).
const RESEAUX_PROPOSES: Reseau[] = ["INSTAGRAM", "FACEBOOK", "LINKEDIN", "TIKTOK"];

const TEXTE_STATUT: Record<StatutConnexion, string> = {
  CONNECTE: "Connectée",
  A_RECONNECTER: "À reconnecter",
  NON_CONNECTE: "Pas encore connectée",
};

const CLASSE_STATUT: Record<StatutConnexion, string> = {
  CONNECTE: "bg-win-50 text-win-700",
  A_RECONNECTER: "bg-gold-50 text-gold-700",
  NON_CONNECTE: "bg-navy-50 text-muted-foreground",
};

const TEXTE_MODE: Record<ModePublication, { titre: string; detail: string }> = {
  simulation: {
    titre: "Mode simulation : les fenêtres ne sont pas utilisées",
    detail:
      "Tant que ce mode est actif, le Planner fait comme si les publications partaient. Tu peux déjà créer et connecter les fenêtres.",
  },
  brouillon: {
    titre: "Mode essai à blanc",
    detail:
      "À l'heure prévue, le Planner remplit la publication dans la fenêtre sans cliquer sur le bouton final. Rien ne part.",
  },
  reel: {
    titre: "Mode réel",
    detail: "À l'heure prévue, le Planner publie pour de bon par la fenêtre du compte.",
  },
};

interface Props {
  sessions: SessionVue[];
  poste: EtatPoste;
  rattachables: Record<Reseau, { id: string; libelle: string; marqueNom: string; surMeta: boolean }[]>;
  mode: ModePublication;
}

export function PanneauConnexions({ sessions, poste, rattachables, mode }: Props) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();

  // Rafraîchissement doux : l'état des fenêtres change sans action dans cette page.
  useEffect(() => {
    const minuteur = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 6_000);
    return () => clearInterval(minuteur);
  }, [router]);

  function lancer(travail: () => Promise<ResultatAction>, reussite: string) {
    demarrer(async () => {
      const resultat = await travail();
      if (resultat.ok) {
        toast.success(reussite);
        router.refresh();
      } else {
        toast.error(resultat.erreur);
      }
    });
  }

  return (
    <div className="space-y-5">
      <EtatDuPoste poste={poste} />
      <Encart teinte={mode === "reel" ? "vert" : "bleu"} titre={TEXTE_MODE[mode].titre}>
        {TEXTE_MODE[mode].detail}
      </Encart>

      <NouvelleFenetre enCours={enCours} lancer={lancer} />

      {sessions.length === 0 ? (
        <EtatVide
          icone={AppWindow}
          titre="Aucune fenêtre pour l'instant"
          description="Crée une fenêtre pour un compte (par exemple « Instagram Make Your Com »), ouvre-la, connecte-toi dedans : elle restera connectée."
        />
      ) : (
        <ul className="space-y-4">
          {sessions.map((session) => (
            <li key={session.id}>
              <CarteFenetre
                session={session}
                posteEnLigne={poste.enLigne}
                rattachables={rattachables[session.reseau] ?? []}
                enCours={enCours}
                lancer={lancer}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EtatDuPoste({ poste }: { poste: EtatPoste }) {
  if (poste.enLigne) {
    return (
      <Encart teinte="vert" icone={CircleCheck} titre="Le poste de publication est en marche" vivant>
        Il tourne sur cet ordinateur et répond. Laisse l’ordinateur allumé, session ouverte : éteint ou en veille, rien
        ne part.
      </Encart>
    );
  }
  return (
    <Encart teinte="or" icone={TriangleAlert} titre="Le poste de publication ne répond pas" vivant>
      <p>
        {poste.vuLe
          ? `Dernier signe de vie ${formatRelatif(poste.vuLe)}. `
          : "Il n'a encore jamais été lancé sur cet ordinateur. "}
        Sur l’ordinateur qui porte les fenêtres, ouvre une fenêtre de commande dans le dossier du Planner et lance :
      </p>
      <p className="mt-1.5 font-mono text-[13px] font-bold">npm run poste</p>
    </Encart>
  );
}

function NouvelleFenetre({
  enCours,
  lancer,
}: {
  enCours: boolean;
  lancer: (travail: () => Promise<ResultatAction>, reussite: string) => void;
}) {
  const id = useId();
  const [reseau, setReseau] = useState<Reseau>("INSTAGRAM");
  const [libelle, setLibelle] = useState("");

  return (
    <CarteSection titre="Nouvelle fenêtre" icone={Plus} teinte="coral">
      <form
        className="grid gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end"
        onSubmit={(evenement) => {
          evenement.preventDefault();
          lancer(async () => {
            const resultat = await creerFenetre({ reseau, libelle });
            if (resultat.ok) setLibelle("");
            return resultat;
          }, "Fenêtre créée. Ouvre-la pour t'y connecter.");
        }}
      >
        <div>
          <label htmlFor={`${id}-reseau`} className={CLASSE_LIBELLE}>
            Réseau
          </label>
          <select
            id={`${id}-reseau`}
            className={CLASSE_LISTE}
            value={reseau}
            onChange={(e) => setReseau(e.target.value as Reseau)}
            disabled={enCours}
          >
            {RESEAUX_PROPOSES.map((r) => (
              <option key={r} value={r}>
                {LIBELLES_RESEAU[r]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-libelle`} className={CLASSE_LIBELLE}>
            Nom de la fenêtre
          </label>
          <input
            id={`${id}-libelle`}
            className={CLASSE_CHAMP}
            value={libelle}
            onChange={(e) => setLibelle(e.target.value)}
            maxLength={80}
            placeholder="Instagram Make Your Com"
            autoComplete="off"
            disabled={enCours}
          />
        </div>
        <Button type="submit" size="lg" disabled={enCours || libelle.trim().length < 2}>
          <Plus aria-hidden /> Créer
        </Button>
      </form>
      <p className={CLASSE_AIDE}>
        Une fenêtre = une connexion à un réseau. Un compte Facebook qui gère plusieurs pages n’a besoin que d’une
        fenêtre.
      </p>
    </CarteSection>
  );
}

function CarteFenetre({
  session,
  posteEnLigne,
  rattachables,
  enCours,
  lancer,
}: {
  session: SessionVue;
  posteEnLigne: boolean;
  rattachables: { id: string; libelle: string; marqueNom: string; surMeta: boolean }[];
  enCours: boolean;
  lancer: (travail: () => Promise<ResultatAction>, reussite: string) => void;
}) {
  const id = useId();
  const [canalChoisi, setCanalChoisi] = useState("");
  // Un compte relié par Meta garde Meta par défaut : la fenêtre vient en complément.
  const [garderMeta, setGarderMeta] = useState(true);
  const choisiSurMeta = rattachables.find((canal) => canal.id === canalChoisi)?.surMeta ?? false;
  const bloque = enCours || !posteEnLigne;
  const nomReseau = LIBELLES_RESEAU[session.reseau];

  return (
    <CarteSection
      titre={
        <span className="flex flex-wrap items-center gap-2">
          <PastilleReseau reseau={session.reseau} taille="sm" />
          <span>{session.libelle}</span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${CLASSE_STATUT[session.statut]}`}>
            {TEXTE_STATUT[session.statut]}
          </span>
          {session.fenetreOuverte && (
            <span className="rounded-full bg-info-50 px-2 py-0.5 text-[11px] font-bold text-info-700">
              Fenêtre ouverte
            </span>
          )}
        </span>
      }
      description={
        session.derniereVerifLe
          ? `Dernière vérification ${formatRelatif(session.derniereVerifLe)}${session.compte ? ` · ${session.compte}` : ""}`
          : `Pas encore ouverte. Ouvre-la et connecte-toi à ${nomReseau} dedans.`
      }
    >
      {session.statut === "A_RECONNECTER" && (
        <Encart teinte="or" icone={TriangleAlert} titre="Cette fenêtre a besoin de toi" className="mb-3">
          {session.incident ??
            `${nomReseau} demande de se reconnecter. Ouvre la fenêtre et règle ce qu'il demande : le Planner ne le fera pas à ta place.`}
        </Encart>
      )}
      {session.ordreEnAttente && (
        <p className="mb-3 text-[13px] font-bold text-info-700" role="status">
          Demande transmise au poste…
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="lg"
          variant={session.statut === "CONNECTE" ? "outline" : "default"}
          disabled={bloque}
          onClick={() =>
            lancer(
              () => ordonner({ sessionId: session.id, ordre: "OUVRIR_FENETRE" }),
              "La fenêtre s'ouvre sur l'ordinateur du poste. Connecte-toi dedans.",
            )
          }
        >
          <AppWindow aria-hidden /> {session.statut === "CONNECTE" ? "Ouvrir la fenêtre" : "Ouvrir pour me connecter"}
        </Button>
        <Button
          type="button"
          size="lg"
          variant="outline"
          disabled={bloque}
          onClick={() =>
            lancer(
              () => ordonner({ sessionId: session.id, ordre: "VERIFIER_SESSION" }),
              "Vérification demandée.",
            )
          }
        >
          <RefreshCw aria-hidden /> Vérifier la connexion
        </Button>
        {session.fenetreOuverte && (
          <Button
            type="button"
            size="lg"
            variant="outline"
            disabled={bloque}
            onClick={() =>
              lancer(() => ordonner({ sessionId: session.id, ordre: "FERMER_FENETRE" }), "Fermeture demandée.")
            }
          >
            <Power aria-hidden /> Fermer la fenêtre
          </Button>
        )}
        <Button
          type="button"
          size="lg"
          variant="ghost"
          disabled={enCours || session.canaux.length > 0}
          title={session.canaux.length > 0 ? "Détache d'abord les canaux de cette fenêtre." : undefined}
          onClick={() => {
            if (
              window.confirm(
                `Supprimer la fenêtre « ${session.libelle} » ? La connexion enregistrée sur l'ordinateur ne servira plus.`,
              )
            ) {
              lancer(() => supprimerFenetre({ sessionId: session.id }), "Fenêtre supprimée.");
            }
          }}
        >
          <Trash2 aria-hidden /> Supprimer
        </Button>
      </div>

      <div className="mt-4 border-t border-border pt-4">
        <h3 className="text-[13px] font-extrabold text-foreground">Canaux publiés par cette fenêtre</h3>
        {session.canaux.length === 0 ? (
          <p className={CLASSE_AIDE}>Aucun pour l’instant. Rattache un canal ci-dessous.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {session.canaux.map((canal) => (
              <li
                key={canal.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-navy-50/60 px-3 py-2 text-[13px]"
              >
                <span className="min-w-0 break-words">
                  <span className="font-bold">{canal.libelle}</span>
                  <span className="text-muted-foreground"> · {canal.marqueNom}</span>
                  {canal.complement && (
                    <span className="ml-2 rounded-full bg-info-50 px-2 py-0.5 text-[11px] font-bold text-info-700">
                      En complément de Meta
                    </span>
                  )}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={enCours}
                  onClick={() =>
                    lancer(
                      () => rattacher({ canalId: canal.id, sessionId: null }),
                      canal.complement
                        ? "Fenêtre détachée : le compte continue de publier par la connexion Meta."
                        : "Canal détaché : il repasse en publication à la main.",
                    )
                  }
                >
                  <Unlink aria-hidden /> Détacher
                </Button>
              </li>
            ))}
          </ul>
        )}

        {rattachables.length > 0 && (
          <form
            className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
            onSubmit={(evenement) => {
              evenement.preventDefault();
              if (!canalChoisi) return;
              const complement = choisiSurMeta && garderMeta;
              lancer(
                async () => {
                  const resultat = await rattacher({ canalId: canalChoisi, sessionId: session.id, complement });
                  if (resultat.ok) setCanalChoisi("");
                  return resultat;
                },
                complement
                  ? "Fenêtre rattachée en complément : le compte reste sur Meta, la fenêtre pose ce que Meta ne sait pas poser."
                  : "Canal rattaché : il publiera par cette fenêtre.",
              );
            }}
          >
            <div>
              <label htmlFor={`${id}-canal`} className={CLASSE_LIBELLE}>
                Rattacher un canal {nomReseau}
              </label>
              <select
                id={`${id}-canal`}
                className={CLASSE_LISTE}
                value={canalChoisi}
                onChange={(e) => setCanalChoisi(e.target.value)}
                disabled={enCours}
              >
                <option value="">Choisir un canal…</option>
                {rattachables.map((canal) => (
                  <option key={canal.id} value={canal.id}>
                    {canal.marqueNom} — {canal.libelle}
                    {canal.surMeta ? " (relié par Meta)" : ""}
                  </option>
                ))}
              </select>
              {choisiSurMeta && (
                <label className="mt-2 flex items-start gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={garderMeta}
                    onChange={(e) => setGarderMeta(e.target.checked)}
                    disabled={enCours}
                  />
                  <span>
                    <span className="font-bold">Garder la connexion Meta</span>
                    <span className="block text-muted-foreground">
                      La fenêtre vient en complément : elle ne publie que quand un réglage que Meta ne pose pas est
                      demandé (J’aime masqués…). Décoché : ce compte publiera toujours par la fenêtre.
                    </span>
                  </span>
                </label>
              )}
            </div>
            <Button type="submit" size="lg" variant="outline" disabled={enCours || !canalChoisi}>
              <Link2 aria-hidden /> Rattacher
            </Button>
          </form>
        )}
      </div>
    </CarteSection>
  );
}
