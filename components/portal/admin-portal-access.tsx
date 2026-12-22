"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import {
  inviteClientAccount,
  previewClientPortal,
  reactivateClientAccess,
  reunirEspacesAction,
  revokeClientAccess,
  sortirEspaceAction,
  type PortalActionResult,
} from "@/app/(app)/prospects/portal-actions";
import { searchProspectsForAttach } from "@/app/(app)/emails/actions";
import type { ProspectSearchHit } from "@/lib/prospect-search";

export type PortalStatus = "none" | "invited" | "active" | "disabled";

const btn =
  "rounded-[10px] px-3 py-2 text-sm font-semibold disabled:opacity-60";
const btnPrimary = `${btn} bg-foreground text-background`;
const btnOutline = `${btn} border border-border hover:bg-muted`;
const btnDanger = `${btn} border border-red-200 bg-red-50 text-red-700 hover:bg-red-100`;

export function AdminPortalAccess({
  prospectId,
  status,
  email,
  autres,
  accesPar,
}: {
  prospectId: string;
  status: PortalStatus;
  email: string | null;
  /** Les autres sociétés du même client, réunies dans cet espace. */
  autres: { id: string; nom: string }[];
  /** L'accès déjà ouvert depuis une autre de ses sociétés : il suffit pour toutes. */
  accesPar: { id: string; nom: string; email: string } | null;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: (id: string) => Promise<PortalActionResult>) =>
    start(async () => {
      setMsg(null);
      const r = await fn(prospectId);
      setMsg(r.error ?? "✓ Fait.");
    });

  const label: Record<PortalStatus, string> = {
    none: "Aucun accès ouvert",
    invited: "Invitation envoyée — en attente d'activation",
    active: "Accès actif",
    disabled: "Accès désactivé",
  };

  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-border p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">Espace client</h3>
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
          {label[status]}
        </span>
      </div>
      {accesPar && status === "none" ? (
        <p className="text-sm text-muted-foreground">
          Rien à envoyer ici : l&apos;accès passe par{" "}
          <Link href={`/prospects/${accesPar.id}`} className="font-medium underline underline-offset-2">
            {accesPar.nom}
          </Link>{" "}
          ({accesPar.email}).
        </p>
      ) : email ? (
        <p className="text-sm text-muted-foreground">
          Identifiant de connexion : <span className="font-medium">{email}</span>
        </p>
      ) : (
        <p className="text-sm text-amber-700">
          Renseignez un e-mail sur la fiche pour pouvoir inviter ce client.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending}
          className={btnOutline}
          onClick={() => start(() => previewClientPortal(prospectId))}
        >
          Voir son espace
        </button>
        {status === "none" && email && !accesPar && (
          <button
            type="button"
            disabled={pending}
            className={btnPrimary}
            onClick={() => run(inviteClientAccount)}
          >
            {pending ? "Envoi…" : "Inviter au portail"}
          </button>
        )}
        {(status === "invited" || status === "active") && (
          <>
            <button
              type="button"
              disabled={pending || !email}
              className={btnOutline}
              onClick={() => run(inviteClientAccount)}
            >
              {status === "invited" ? "Renvoyer l'invitation" : "Renvoyer un lien d'accès"}
            </button>
            <button
              type="button"
              disabled={pending}
              className={btnDanger}
              onClick={() => run(revokeClientAccess)}
            >
              Désactiver l&apos;accès
            </button>
          </>
        )}
        {status === "disabled" && (
          <button
            type="button"
            disabled={pending}
            className={btnOutline}
            onClick={() => run(reactivateClientAccess)}
          >
            Réactiver l&apos;accès
          </button>
        )}
      </div>

      <Societes prospectId={prospectId} autres={autres} />

      {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
    </div>
  );
}

/** Un client qui a plusieurs sociétés les retrouve toutes dans le même espace. */
function Societes({ prospectId, autres }: { prospectId: string; autres: { id: string; nom: string }[] }) {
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
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      <h4 className="text-sm font-semibold">Autres sociétés du même client</h4>
      <p className="text-xs text-muted-foreground">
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
