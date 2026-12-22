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

/** Version de cet onglet si elle est plus récente que celle de la page. */
export function versionPlusRecente(id: string, modifieLe: string): ContenuBrouillon | null {
  const v = versions.get(id);
  return v && v.le > new Date(modifieLe).getTime() ? v.contenu : null;
}

async function envoyer(
  cle: string,
  contenu: ContenuBrouillon,
  enQuittant: boolean,
): Promise<ResultatEnvoi> {
  const requete = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...contenu, cle }),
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
      return;
    }
    const { enr } = ouvert.current;
    enr.ecrire(valeur, vide);
    if (!vide) versions.set(enr.id, { contenu: valeur, le: Date.now() });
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
    arreter: useCallback(async () => (await ouvert.current?.enr.arreter()) ?? null, []),
    /** L'envoi ou la suppression a échoué : on recommence à enregistrer. */
    reprendre: useCallback(() => ouvert.current?.enr.reprendre(), []),
  };
}
