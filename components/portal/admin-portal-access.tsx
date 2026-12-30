"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import {
  ajouterPersonneAction,
  changerAccesPersonneAction,
  changerMarquesPersonneAction,
  inviterPersonnesAction,
  previewClientPortal,
  retirerPersonneAction,
  reunirEspacesAction,
  sortirEspaceAction,
  type PortalActionResult,
} from "@/app/(app)/prospects/portal-actions";
import { searchProspectsForAttach } from "@/app/(app)/emails/actions";
import type { EtatPersonne, PersonneEspace } from "@/lib/portal-personnes";
import type { ProspectSearchHit } from "@/lib/prospect-search";

const btn =
  "rounded-[10px] px-3 py-2 text-sm font-semibold disabled:opacity-60";
const btnPrimary = `${btn} bg-foreground text-background`;
const btnOutline = `${btn} border border-border hover:bg-muted`;
const lienDiscret = "text-xs font-semibold text-muted-foreground hover:text-foreground disabled:opacity-60";
const champ = "w-full min-w-0 rounded-[10px] border border-border bg-background px-3 py-2 text-sm";

const ETATS: Record<EtatPersonne, { libelle: string; style: string }> = {
  a_inviter: { libelle: "Pas encore invité(e)", style: "bg-amber-50 text-amber-800" },
  invitee: { libelle: "Invitation envoyée", style: "bg-muted text-foreground" },
  active: { libelle: "Accès actif", style: "bg-emerald-50 text-emerald-700" },
  desactivee: { libelle: "Accès désactivé", style: "bg-red-50 text-red-700" },
};

/** Ouvre l'espace du client en lecture seule (rien n'est envoyé). */
export function VoirEspaceClient({ prospectId }: { prospectId: string }) {
  const [enCours, demarrer] = useTransition();
  return (
    <button type="button" disabled={enCours} className={btnOutline} onClick={() => demarrer(() => previewClientPortal(prospectId))}>
      Voir son espace
    </button>
  );
}

/** Cases à cocher : les comptes qu'une personne verra. */
function ChoixDesComptes({
  marques,
  choisies,
  changer,
}: {
  marques: { id: string; nom: string }[];
  choisies: string[];
  changer: (ids: string[]) => void;
}) {
  return (
    <fieldset className="flex flex-wrap gap-x-4 gap-y-1.5">
      <legend className="mb-1 text-xs font-semibold text-muted-foreground">Publications et activité que cette personne verra</legend>
      {marques.map((m) => (
        <label key={m.id} className="flex items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            checked={choisies.includes(m.id)}
            onChange={(e) => changer(e.target.checked ? [...choisies, m.id] : choisies.filter((id) => id !== m.id))}
          />
          {m.nom}
        </label>
      ))}
    </fieldset>
  );
}

/** Les personnes qui ouvrent cet espace. On les prépare d'abord ; l'envoi des mails est toujours confirmé. */
export function PersonnesEspaceClient({
  prospectId,
  personnes,
  marques,
  contact,
}: {
  prospectId: string;
  /** Tous ceux qui ouvrent cet espace, chacun avec son adresse et son mot de passe. */
  personnes: PersonneEspace[];
  /** Les comptes de cet espace : à choisir par personne dès qu'il y en a plusieurs. */
  marques: { id: string; nom: string }[];
  /** Le contact de la fiche : proposé pour la première personne. */
  contact: { nom: string; email: string };
}) {
  const premiere = personnes.length === 0;
  const [nom, setNom] = useState(premiere ? contact.nom : "");
  const [email, setEmail] = useState(premiere ? contact.email : "");
  const toutes = marques.map((m) => m.id);
  const plusieurs = marques.length > 1;
  const [choixAjout, setChoixAjout] = useState(toutes);
  const [reglage, setReglage] = useState<{ id: string; marques: string[] } | null>(null);
  const [aEnvoyer, setAEnvoyer] = useState<PersonneEspace[] | null>(null);
  const [message, setMessage] = useState<{ texte: string; erreur: boolean } | null>(null);
  const [enCours, demarrer] = useTransition();
  const attente = personnes.filter((p) => p.etat === "a_inviter");

  const lancer = (geste: () => Promise<PortalActionResult>, reussi: string, ensuite?: () => void) =>
    demarrer(async () => {
      setMessage(null);
      const r = await geste();
      setMessage(r.error ? { texte: r.error, erreur: true } : { texte: reussi, erreur: false });
      if (!r.error) ensuite?.();
    });

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-semibold text-muted-foreground">
        {premiere
          ? "Personne n'a encore accès. Ajouter une personne n'envoie aucun mail."
          : plusieurs
            ? "Publications et activité : à choisir par personne. Statistiques, contrat, factures, coordonnées et demandes sont communs."
            : "Toutes ouvrent le même espace, contrat et factures compris."}
      </p>

      {personnes.map((p) => (
        <div key={p.id} className="flex flex-col gap-2 rounded-[10px] border border-border px-3 py-2.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="min-w-0 font-medium break-words">
              {p.nom ?? p.email}
              {p.societe && <span className="font-normal text-muted-foreground"> · {p.societe}</span>}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${ETATS[p.etat].style}`}>{ETATS[p.etat].libelle}</span>
          </div>
          {(p.nom || p.derniereConnexion) && (
            <p className="text-xs break-all text-muted-foreground">
              {[p.nom && p.email, p.derniereConnexion && `dernière connexion le ${jour(p.derniereConnexion)}`].filter(Boolean).join(" · ")}
            </p>
          )}
          {plusieurs && reglage?.id !== p.id && (
            <p className="text-xs">
              <span className="font-semibold">Publications et activité : </span>
              {p.marqueIds.length === 0
                ? "tous les comptes"
                : marques.filter((m) => p.marqueIds.includes(m.id)).map((m) => m.nom).join(", ") || "aucun compte actif"}
            </p>
          )}
          {reglage?.id === p.id && (
            <div className="flex flex-col gap-2 rounded-[10px] bg-muted p-3">
              <ChoixDesComptes marques={marques} choisies={reglage.marques} changer={(ids) => setReglage({ id: p.id, marques: ids })} />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={enCours || reglage.marques.length === 0}
                  className={btnPrimary}
                  onClick={() =>
                    lancer(() => changerMarquesPersonneAction(prospectId, p.id, reglage.marques), "Comptes enregistrés.", () => setReglage(null))
                  }
                >
                  Enregistrer
                </button>
                <button type="button" disabled={enCours} className={btnOutline} onClick={() => setReglage(null)}>
                  Annuler
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <button type="button" disabled={enCours} className={lienDiscret} onClick={() => demarrer(() => previewClientPortal(prospectId, p.id))}>
              Aperçu de sa vue
            </button>
            {plusieurs && reglage?.id !== p.id && (
              <button
                type="button"
                disabled={enCours}
                className={lienDiscret}
                onClick={() => setReglage({ id: p.id, marques: p.marqueIds.length === 0 ? toutes : p.marqueIds })}
              >
                Choisir ses comptes
              </button>
            )}
            {p.etat !== "desactivee" && (
              <button type="button" disabled={enCours} className={lienDiscret} onClick={() => setAEnvoyer([p])}>
                {p.etat === "a_inviter" ? "Inviter" : p.etat === "invitee" ? "Renvoyer l'invitation" : "Envoyer un nouveau lien"}
              </button>
            )}
            {p.etat === "active" && (
              <button
                type="button"
                disabled={enCours}
                className={lienDiscret}
                onClick={() => lancer(() => changerAccesPersonneAction(prospectId, p.id, false), "Accès désactivé.")}
              >
                Désactiver
              </button>
            )}
            {p.etat === "desactivee" && (
              <button
                type="button"
                disabled={enCours}
                className={lienDiscret}
                onClick={() => lancer(() => changerAccesPersonneAction(prospectId, p.id, true), "Accès réactivé.")}
              >
                Réactiver
              </button>
            )}
            {(p.etat === "a_inviter" || p.etat === "invitee") && (
              <button
                type="button"
                disabled={enCours}
                className={lienDiscret}
                onClick={() => lancer(() => retirerPersonneAction(prospectId, p.id), "Personne retirée.", () => setAEnvoyer(null))}
              >
                Retirer
              </button>
            )}
          </div>
        </div>
      ))}

      {aEnvoyer ? (
        <div className="flex flex-col gap-2 rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            {aEnvoyer.length > 1 ? "Un mail différent part tout de suite à chacun :" : "Le mail part tout de suite à :"}{" "}
            <strong className="break-words">{aEnvoyer.map((p) => p.email).join(", ")}</strong>
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={enCours}
              className={btnPrimary}
              onClick={() =>
                lancer(
                  () => inviterPersonnesAction(prospectId, aEnvoyer.map((p) => p.id)),
                  aEnvoyer.length > 1 ? "Invitations envoyées." : "Mail envoyé.",
                  () => setAEnvoyer(null),
                )
              }
            >
              {enCours ? "Envoi..." : "Oui, envoyer"}
            </button>
            <button type="button" disabled={enCours} className={btnOutline} onClick={() => setAEnvoyer(null)}>
              Annuler
            </button>
          </div>
        </div>
      ) : (
        attente.length > 1 && (
          <button type="button" disabled={enCours} className={`${btnPrimary} self-start`} onClick={() => setAEnvoyer(attente)}>
            Inviter les {attente.length} personnes
          </button>
        )
      )}

      <form
        className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          lancer(() => ajouterPersonneAction(prospectId, nom, email, choixAjout), "Personne ajoutée. Aucun mail n'est parti.", () => {
            setChoixAjout(toutes);
            setNom("");
            setEmail("");
          });
        }}
      >
        <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Prénom et nom" aria-label="Prénom et nom" autoComplete="off" className={champ} />
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Adresse e-mail"
          aria-label="Adresse e-mail"
          autoComplete="off"
          className={champ}
        />
        <button
          type="submit"
          disabled={enCours || !nom.trim() || !email.trim() || (plusieurs && choixAjout.length === 0)}
          className={btnOutline}
        >
          Ajouter
        </button>
        {plusieurs && (
          <div className="sm:col-span-3">
            <ChoixDesComptes marques={marques} choisies={choixAjout} changer={setChoixAjout} />
          </div>
        )}
      </form>
      {message && (
        <p role={message.erreur ? "alert" : "status"} className={message.erreur ? "text-sm text-red-600" : "text-sm text-muted-foreground"}>
          {message.texte}
        </p>
      )}
    </div>
  );
}

function jour(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-CH", { timeZone: "Europe/Zurich" });
}

/** Un client qui a plusieurs sociétés les retrouve toutes dans le même espace. */
export function SocietesDuClient({ prospectId, autres }: { prospectId: string; autres: { id: string; nom: string }[] }) {
  const [recherche, setRecherche] = useState("");
  const [trouves, setTrouves] = useState<ProspectSearchHit[] | null>(null);
  const [choisie, setChoisie] = useState<ProspectSearchHit | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  const chercher = () =>
    demarrer(async () => {
      setErreur(null);
      setChoisie(null);
      const connues = new Set([prospectId, ...autres.map((a) => a.id)]);
      setTrouves((await searchProspectsForAttach(recherche.trim())).filter((h) => !connues.has(h.id)));
    });
  const lancer = (geste: () => Promise<PortalActionResult>) =>
    demarrer(async () => {
      setErreur(null);
      const r = await geste();
      if (r.error) return setErreur(r.error);
      setRecherche("");
      setTrouves(null);
      setChoisie(null);
    });

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-semibold text-muted-foreground">
        Il les retrouve toutes dans un seul espace : contrats, factures, demandes, publications et statistiques.
      </p>
      {autres.map((a) => (
        <div key={a.id} className="flex items-center justify-between gap-3 rounded-[10px] border border-border px-3 py-2 text-sm">
          <Link href={`/prospects/${a.id}`} className="min-w-0 truncate font-medium hover:underline">
            {a.nom}
          </Link>
          <button
            type="button"
            disabled={enCours}
            onClick={() => lancer(() => sortirEspaceAction(prospectId, a.id))}
            className="shrink-0 text-xs font-semibold text-muted-foreground hover:text-foreground disabled:opacity-60"
          >
            Séparer
          </button>
        </div>
      ))}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (recherche.trim().length >= 2) chercher();
        }}
      >
        <input
          type="search"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Nom de l'autre société"
          aria-label="Nom de l'autre société"
          className="min-w-0 flex-1 rounded-[10px] border border-border bg-background px-3 py-2 text-sm"
        />
        <button type="submit" disabled={enCours || recherche.trim().length < 2} className={btnOutline}>
          Chercher
        </button>
      </form>
      {trouves?.length === 0 && <p className="text-sm text-muted-foreground">Aucune autre entreprise à ce nom.</p>}
      {trouves && trouves.length > 0 && !choisie && (
        <ul className="flex flex-col gap-1">
          {trouves.slice(0, 8).map((h) => (
            <li key={h.id}>
              <button
                type="button"
                onClick={() => setChoisie(h)}
                className="w-full rounded-[10px] border border-border px-3 py-2 text-left text-sm hover:bg-muted"
              >
                {h.raisonSociale}
              </button>
            </li>
          ))}
        </ul>
      )}
      {choisie && (
        <div className="flex flex-col gap-2 rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            Le client verra aussi les contrats et les factures de <strong>{choisie.raisonSociale}</strong>. C&apos;est
            bien le même client ?
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={enCours}
              className={btnPrimary}
              onClick={() => lancer(() => reunirEspacesAction(prospectId, choisie.id))}
            >
              Oui, réunir
            </button>
            <button type="button" disabled={enCours} className={btnOutline} onClick={() => setChoisie(null)}>
              Annuler
            </button>
          </div>
        </div>
      )}
      {erreur && <p role="alert" className="text-sm text-red-600">{erreur}</p>}
    </div>
  );
}
