/**
 * Envoi des e-mails (contrat, section 8).
 *
 *   await envoyerEmail({ a: "client@exemple.ch", sujet: "…", html: "<p>…</p>" });
 *
 * - EMAIL_MODE=essai (défaut) : rien ne sort. L'e-mail est écrit dans
 *   `EmailLog`, où l'équipe le relit depuis les réglages (les liens de
 *   connexion s'y retrouvent).
 * - EMAIL_MODE=reel : envoi par Resend (RESEND_API_KEY, expéditeur
 *   EMAIL_EXPEDITEUR), puis ligne dans `EmailLog` avec l'identifiant Resend ou
 *   l'erreur. Dans ce mode, les jetons des liens (connexion, invitation,
 *   partage) sont masqués dans le journal : la base ne garde que leur
 *   hachage, le journal ne doit pas les garder en clair.
 *
 * Règle d'or : un e-mail qui ne part pas ne fait JAMAIS échouer l'action qui
 * l'a déclenché. Cette fonction ne lève donc jamais d'erreur : elle renvoie
 * `{ ok: false, erreur }`.
 */
import { Resend } from "resend";

import { resolveFromAddress } from "@/lib/mailer";
import type { ModeEmailActif } from "@planner/lib/config";
import { prisma } from "@planner/lib/db";
import { modeEmailActif } from "@planner/lib/reglages";

export interface EmailAEnvoyer {
  /** Adresse du destinataire. */
  a: string;
  sujet: string;
  html: string;
}

export interface ResultatEnvoi {
  ok: boolean;
  mode: ModeEmailActif;
  /** Identifiant de la ligne `EmailLog`, si elle a pu être écrite. */
  journalId: string | null;
  /** Identifiant Resend (mode réel, envoi réussi). */
  resendId?: string;
  /** Raison de l'échec, en clair. */
  erreur?: string;
}

/** Ce qui expédie réellement un e-mail (Resend, ou un double dans les tests). */
export type Transport = (email: {
  de: string;
  a: string;
  sujet: string;
  html: string;
  texte: string;
}) => Promise<{ id?: string; erreur?: string }>;

export interface OptionsEnvoi {
  /** Remplace Resend (tests). */
  transport?: Transport;
}

const ADRESSE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** Version texte d'un e-mail HTML, pour les messageries sans affichage enrichi. */
export function htmlVersTexte(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, lien: string, libelle: string) => {
      const texte = libelle.replace(/<[^>]+>/g, "").trim();
      return texte && texte !== lien ? `${texte} : ${lien}` : lien;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6]|li|table)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Masque les jetons des liens d'un e-mail (`?jeton=…`, `/p/…`) avant de
 * l'écrire dans le journal en mode réel : un lien de connexion ou d'invitation
 * encore valable ne doit pas pouvoir être relu dans la base.
 */
export function masquerJetons(html: string): string {
  return html
    .replace(/([?&](?:amp;)?jeton=)[A-Za-z0-9_%-]{16,}/g, "$1(masqué)")
    .replace(/(\/p\/)[A-Za-z0-9_-]{16,}/g, "$1(masqué)");
}

function transportResend(cle: string): Transport {
  return async ({ de, a, sujet, html, texte }) => {
    const resend = new Resend(cle);
    const resultat = await resend.emails.send({
      from: de,
      to: [a],
      subject: sujet,
      html,
      text: texte,
    });
    if (resultat.error) {
      return { erreur: resultat.error.message || "Le service d'envoi a refusé l'e-mail." };
    }
    return { id: resultat.data?.id };
  };
}

async function journaliser(ligne: {
  destinataire: string;
  sujet: string;
  html: string;
  mode: ModeEmailActif;
  ok: boolean;
  erreur?: string;
  resendId?: string;
}): Promise<string | null> {
  try {
    const cree = await prisma.emailLog.create({
      data: {
        destinataire: ligne.destinataire,
        sujet: ligne.sujet,
        // Mode essai : le journal EST la boîte de réception, les liens restent
        // entiers. Mode réel : les jetons sont masqués.
        html: ligne.mode === "reel" ? masquerJetons(ligne.html) : ligne.html,
        mode: ligne.mode === "reel" ? "REEL" : "ESSAI",
        ok: ligne.ok,
        erreur: ligne.erreur ? ligne.erreur.slice(0, 500) : null,
        resendId: ligne.resendId ?? null,
      },
      select: { id: true },
    });
    return cree.id;
  } catch {
    // Le journal est un confort : son échec ne doit rien casser.
    return null;
  }
}

/** Envoie (ou simule) un e-mail. Ne lève jamais d'erreur. */
export async function envoyerEmail(
  email: EmailAEnvoyer,
  options: OptionsEnvoi = {},
): Promise<ResultatEnvoi> {
  const mode = await modeEmailActif();
  const destinataire = (email.a ?? "").trim();
  const sujet = (email.sujet ?? "").replace(/[\r\n]+/g, " ").trim();
  const html = email.html ?? "";

  try {
    if (!ADRESSE.test(destinataire)) {
      const erreur = "L'adresse du destinataire n'est pas valide.";
      const journalId = await journaliser({ destinataire, sujet, html, mode, ok: false, erreur });
      return { ok: false, mode, journalId, erreur };
    }

    if (mode === "essai") {
      const journalId = await journaliser({ destinataire, sujet, html, mode, ok: true });
      return { ok: true, mode, journalId };
    }

    // Mode réel.
    let transport = options.transport;
    if (!transport) {
      const cle = (process.env.RESEND_API_KEY ?? "").trim();
      if (!cle) {
        const erreur =
          "L'envoi réel est activé, mais la clé du service d'envoi (RESEND_API_KEY) n'est pas renseignée.";
        const journalId = await journaliser({ destinataire, sujet, html, mode, ok: false, erreur });
        return { ok: false, mode, journalId, erreur };
      }
      transport = transportResend(cle);
    }

    let envoi: { id?: string; erreur?: string };
    try {
      envoi = await transport({
        de: `MakeYourCom <${resolveFromAddress({ email: "" }).from}>`,
        a: destinataire,
        sujet,
        html,
        texte: htmlVersTexte(html),
      });
    } catch (e) {
      envoi = { erreur: e instanceof Error ? e.message : "Le service d'envoi ne répond pas." };
    }

    if (envoi.erreur) {
      const journalId = await journaliser({
        destinataire,
        sujet,
        html,
        mode,
        ok: false,
        erreur: envoi.erreur,
      });
      return { ok: false, mode, journalId, erreur: envoi.erreur };
    }

    const journalId = await journaliser({
      destinataire,
      sujet,
      html,
      mode,
      ok: true,
      resendId: envoi.id,
    });
    return { ok: true, mode, journalId, resendId: envoi.id };
  } catch (e) {
    return {
      ok: false,
      mode,
      journalId: null,
      erreur: e instanceof Error ? e.message : "L'e-mail n'a pas pu être envoyé.",
    };
  }
}
