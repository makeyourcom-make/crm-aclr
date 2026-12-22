"use client";

/**
 * Branche l'enregistrement automatique (lib/emails/enregistreur-brouillon.ts)
 * sur une fenêtre de rédaction.
 *
 * `session` change à chaque nouveau mail (fermeture, envoi, reprise d'un autre
 * brouillon) : l'ancien est alors enregistré une dernière fois, puis la page se
 * rafraîchit pour le montrer dans « Brouillons ».
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import type { PickedAttachment } from "@/components/emails/attachment-picker";
import {
  garderCopie,
  lireCopie,
  listerCopies,
  retirerCopie,
} from "@/lib/emails/brouillons-locaux";
import {
  creerEnregistreur,
  type Enregistreur,
  type EtatBrouillon,
  type ResultatEnvoi,
} from "@/lib/emails/enregistreur-brouillon";

/** Mêmes champs que saveEmailDraft. */
export interface ContenuBrouillon {
  prospectId?: string;
  to?: string;
  objet?: string;
  contenu?: string;
  contenuHtml?: string;
  attachments?: PickedAttachment[];
  cc?: string;
  bcc?: string;
  replyToEmailId?: string;
  transfertDe?: string;
  inclurePiecesJointes?: boolean;
}

/**
 * Dernière version écrite dans cet onglet, par brouillon : quitter un brouillon et
 * le rouvrir aussitôt ne doit pas montrer (puis réenregistrer) la version que la
 * page avait chargée avant.
 */
const versions = new Map<string, { contenu: ContenuBrouillon; le: number }>();

/** Personne connectée, posée par BrouillonsEnAttente (cadre du CRM). */
let proprietaire: string | null = null;

/** Un enregistrement arrive quelques secondes après la frappe : la même tolérance
 *  sert au serveur (TOLERANCE_COPIE_MS, app/(app)/emails/actions.ts). */
const TOLERANCE_MS = 30_000;

/** Version de ce navigateur, sauf si le brouillon a été modifié ailleurs depuis. */
export function versionPlusRecente(id: string, modifieLe: string): ContenuBrouillon | null {
  const copie = proprietaire
    ? lireCopie<ContenuBrouillon>(localStorage, proprietaire, id)
    : null;
  const onglet = versions.get(id);
  const v = copie && (!onglet || copie.le >= onglet.le) ? copie : onglet;
  return v && v.le + TOLERANCE_MS > new Date(modifieLe).getTime() ? v.contenu : null;
}

/**
 * Renvoie au serveur les copies restées sans confirmation (page fermée pendant
 * l'envoi, réseau coupé, session expirée). Rend le nombre de brouillons remis.
 */
export async function renvoyerCopies(userId: string): Promise<number> {
  proprietaire = userId;
  let remis = 0;
  for (const { id, contenu, le, cree } of listerCopies<ContenuBrouillon>(localStorage, userId)) {
    if (ouverts.has(id)) continue;
    const res = await poster(
      { ...contenu, ...(cree ? { draftId: id } : { cle: id }), ageMs: Date.now() - le },
      false,
    ).catch((): ResultatEnvoi => "echec");
    if (res === "echec") continue;
    if (res === "ok") {
      versions.set(id, { contenu, le });
      remis += 1;
    }
    retirerCopie(localStorage, userId, id, contenu);
  }
  return remis;
}

/** Brouillons en cours d'écriture dans cet onglet : ils s'enregistrent eux-mêmes. */
const ouverts = new Set<string>();
/** Brouillons que le serveur a confirmés au moins une fois. */
const confirmes = new Set<string>();

async function envoyer(
  cle: string,
  contenu: ContenuBrouillon,
  enQuittant: boolean,
): Promise<ResultatEnvoi> {
  const res = await poster({ ...contenu, cle }, enQuittant);
  if (res === "ok") {
    confirmes.add(cle);
    if (proprietaire) retirerCopie(localStorage, proprietaire, cle, contenu);
  }
  return res;
}

async function poster(corps: object, enQuittant: boolean): Promise<ResultatEnvoi> {
  const requete = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  };
  // `keepalive` est limité à 64 Ko : au-delà le navigateur refuse, on tente sans.
  const reponse = enQuittant
    ? await fetch("/api/emails/brouillon", { ...requete, keepalive: true }).catch(() =>
        fetch("/api/emails/brouillon", requete),
      )
    : await fetch("/api/emails/brouillon", requete);
  // Session expirée : la réponse est la page de connexion, pas du JSON.
  const json = (await reponse.json().catch(() => null)) as { ok?: boolean } | null;
  if (json?.ok) return "ok";
  return reponse.status === 422 ? "refus" : "echec";
}

export function useBrouillonAuto(
  contenu: ContenuBrouillon,
  { session, draftId = null, vide }: { session: number; draftId?: string | null; vide: boolean },
) {
  const router = useRouter();
  const [etat, setEtat] = useState<{ session: number; valeur: EtatBrouillon }>({
    session,
    valeur: "rien",
  });
  const ouvert = useRef<{ session: number; enr: Enregistreur<ContenuBrouillon> } | null>(null);
  const json = JSON.stringify(contenu);

  const clore = useCallback(() => {
    const enr = ouvert.current?.enr;
    ouvert.current = null;
    if (!enr) return;
    ouverts.delete(enr.id);
    void enr.vider().then(() => {
      if (enr.aServi()) router.refresh();
    });
  }, [router]);

  useEffect(() => {
    const valeur = JSON.parse(json) as ContenuBrouillon;
    if (ouvert.current?.session !== session) {
      clore();
      ouvert.current = {
        session,
        enr: creerEnregistreur<ContenuBrouillon>({
          id: draftId,
          initial: valeur,
          envoyer,
          surEtat: (v) => setEtat({ session, valeur: v }),
        }),
      };
      ouverts.add(ouvert.current.enr.id);
      if (draftId) confirmes.add(draftId);
      return;
    }
    const { enr } = ouvert.current;
    enr.ecrire(valeur, vide);
    if (!vide) versions.set(enr.id, { contenu: valeur, le: Date.now() });
    if (!proprietaire) return;
    if (enr.enAttente()) {
      garderCopie(localStorage, proprietaire, enr.id, {
        contenu: valeur,
        le: Date.now(),
        cree: confirmes.has(enr.id),
      });
    } else {
      retirerCopie(localStorage, proprietaire, enr.id);
    }
  }, [json, vide, session, draftId, clore]);

  // Changement de page dans le CRM.
  useEffect(() => clore, [clore]);

  // Onglet fermé, page rechargée, téléphone qui passe à une autre application.
  useEffect(() => {
    const quitter = () => ouvert.current?.enr.quitter();
    const cacher = () => {
      if (document.visibilityState === "hidden") quitter();
    };
    window.addEventListener("pagehide", quitter);
    document.addEventListener("visibilitychange", cacher);
    return () => {
      window.removeEventListener("pagehide", quitter);
      document.removeEventListener("visibilitychange", cacher);
    };
  }, []);

  return {
    etat: etat.session === session ? etat.valeur : ("rien" as EtatBrouillon),
    /** Enregistre maintenant. Vrai si tout est dans les brouillons. */
    enregistrer: useCallback(async () => (await ouvert.current?.enr.vider()) ?? true, []),
    /** À appeler avant un envoi ou une suppression ; rend le brouillon existant. */
    arreter: useCallback(async () => {
      const enr = ouvert.current?.enr;
      if (!enr) return null;
      const id = await enr.arreter();
      // Envoyé ou supprimé : la copie de secours ne doit pas le faire revenir.
      if (proprietaire) retirerCopie(localStorage, proprietaire, enr.id);
      return id;
    }, []),
    /** L'envoi ou la suppression a échoué : on recommence à enregistrer. */
    reprendre: useCallback(() => ouvert.current?.enr.reprendre(), []),
  };
}
