"use server";

import { randomBytes } from "node:crypto";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/db";
import { type ProspectSearchHit, searchProspects } from "@/lib/prospect-search";
import {
  SPAM_LABEL,
  describeBlockRule,
  findAllBlockingRules,
  findBlockingRule,
} from "@/lib/email-block";
import { htmlToPlainText, sanitizeEmailHtml } from "@/lib/email-html";
import { resolveFromAddress, sendMail } from "@/lib/mailer";
import { put } from "@vercel/blob";

import {
  fetchResendInboundAttachments,
  fetchResendInboundContent,
  resolveInboundIdByMessageId,
  rewriteInlineImages,
} from "@/lib/resend-inbound";
import { requireUser } from "@/lib/session";

const AttachmentSchema = z.object({
  url: z.string().url(),
  filename: z.string().min(1),
  mimeType: z.string().min(1),
  size: z.number().int().nonnegative(),
});

const SendEmailSchema = z.object({
  prospectId: z.string().min(1),
  templateId: z.string().optional(),
  objet: z.string().min(1),
  contenu: z.string().min(1),
  /** Corps riche (gras/italique/…) — optionnel ; prime sur le texte brut. */
  contenuHtml: z.string().optional(),
  attachments: z.array(AttachmentSchema).optional(),
  /** CC / CCI (copie visible / cachée) — adresses séparées par , ou ; */
  cc: z.string().optional(),
  bcc: z.string().optional(),
  /** Signature email à ajouter (id d'une EmailSignature de l'utilisateur). */
  signatureId: z.string().optional(),
  /** Brouillon enregistré tout seul pendant la rédaction : retiré après l'envoi. */
  brouillonId: z.string().optional(),
});

const SendFreeFormEmailSchema = z.object({
  to: z.string().trim().toLowerCase().email("Adresse email invalide."),
  objet: z.string().min(1),
  contenu: z.string().min(1),
  /** Corps riche (gras/italique/…) — optionnel ; prime sur le texte brut. */
  contenuHtml: z.string().optional(),
  attachments: z.array(AttachmentSchema).optional(),
  /** CC / CCI (copie visible / cachée) — adresses séparées par , ou ; */
  cc: z.string().optional(),
  bcc: z.string().optional(),
  /** Brouillon enregistré tout seul pendant la rédaction : retiré après l'envoi. */
  brouillonId: z.string().optional(),
});

/**
 * Parse une saisie libre « a@x.ch, b@y.ch ; c@z.ch » en liste d'adresses
 * validées. Renvoie { emails } ou { error } si une adresse est invalide.
 */
function parseAddressList(raw: string | undefined | null): {
  emails: string[];
  error: string | null;
} {
  if (!raw || !raw.trim()) return { emails: [], error: null };
  const parts = raw
    .split(/[,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const p of parts) {
    if (!z.string().email().safeParse(p).success) {
      return { emails: [], error: `Adresse invalide : « ${p} »` };
    }
    if (!seen.has(p)) {
      seen.add(p);
      emails.push(p);
    }
  }
  return { emails, error: null };
}

/**
 * Marqueur de brouillon « vrai » (créé volontairement via « Enregistrer le
 * brouillon »), pour le distinguer d'un mail enregistré en BROUILLON par le
 * mode dry-run. Stocké dans Email.labels.
 */
const DRAFT_LABEL = "draft";

const SaveDraftSchema = z.object({
  /** Si fourni → on met à jour un brouillon existant au lieu d'en créer un. */
  draftId: z.string().optional(),
  /** Destinataire = client enregistré… */
  prospectId: z.string().optional(),
  /** …ou adresse libre. */
  to: z.string().optional(),
  objet: z.string().optional(),
  contenu: z.string().optional(),
  /** Corps riche (gras/italique/…) — optionnel. */
  contenuHtml: z.string().optional(),
  attachments: z.array(AttachmentSchema).optional(),
  /** CC / CCI conservés dans le brouillon (envoyés avec lui). */
  cc: z.string().optional(),
  bcc: z.string().optional(),
  /** Brouillon de RÉPONSE : id du mail auquel on répond (même fil, In-Reply-To). */
  replyToEmailId: z.string().optional(),
  /** Brouillon de TRANSFERT : id du mail transféré, cité sous le texte. */
  transfertDe: z.string().optional(),
  inclurePiecesJointes: z.boolean().optional(),
  /**
   * Identifiant choisi par la fenêtre de rédaction : crée le brouillon au premier
   * enregistrement, le met à jour ensuite.
   */
  cle: z.string().uuid().or(z.string().cuid()).optional(),
  /**
   * Enregistrement automatique : le mail n'est pas fini. Destinataire absent ou
   * adresse à moitié tapée sont gardés tels quels, contrôlés à l'envoi.
   */
  auto: z.boolean().optional(),
  /**
   * Copie de secours renvoyée par le navigateur : temps écoulé depuis la frappe.
   * Elle ne remplace pas un brouillon modifié ailleurs entre-temps.
   */
  ageMs: z.number().nonnegative().optional(),
});

/** Un enregistrement arrive quelques secondes après la frappe. */
const TOLERANCE_COPIE_MS = 30_000;

/** Retire le brouillon d'un mail qui vient de partir. N'annule jamais l'envoi. */
async function retirerBrouillon(brouillonId: string | undefined, userId: string): Promise<void> {
  if (typeof brouillonId !== "string" || !brouillonId) return;
  try {
    await prisma.email.deleteMany({
      where: {
        id: brouillonId,
        userId,
        statut: "BROUILLON",
        labels: { has: DRAFT_LABEL },
      },
    });
  } catch (err) {
    console.error("[emails] brouillon non retiré après l'envoi :", err);
  }
}

export interface SendEmailResult {
  ok: boolean;
  emailId?: string;
  error?: string;
  dryRun?: boolean;
}

/**
 * Envoie (ou simule en dry-run) un email à un prospect.
 *
 * En mode dry-run (EMAIL_MODE !== "live"), on enregistre juste l'email en
 * base avec statut ENVOYE et on log côté serveur — sans appeler Resend.
 * À l'étape 26 V2 : intégration réelle Resend + webhooks inbound.
 */
/**
 * Signature HTML par défaut de l'utilisateur — pour pré-remplir le corps du
 * composer (nouveau mail, réponse, transfert). Renvoie "" si aucune.
 */
export async function getMyDefaultSignatureHtml(): Promise<string> {
  const user = await requireUser();
  const sig = await prisma.emailSignature.findFirst({
    where: { userId: user.id, isDefault: true },
    select: { html: true },
  });
  return sig?.html ?? "";
}

/**
 * Signature par défaut d'un utilisateur, prête à être AJOUTÉE à un envoi
 * (HTML fidèle + version texte). Ajoutée côté serveur pour éviter que le
 * contentEditable du composer ne dégrade le tableau/logo de la signature.
 */
async function defaultSignatureParts(
  userId: string,
): Promise<{ html: string; text: string }> {
  const sig = await prisma.emailSignature.findFirst({
    where: { userId, isDefault: true },
    select: { html: true },
  });
  if (!sig?.html) return { html: "", text: "" };
  return {
    html: `<br /><br />${sig.html}`,
    text: `\n\n-- \n${sig.html
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()}`,
  };
}

export async function sendEmailToProspect(
  input: unknown,
): Promise<SendEmailResult> {
  const user = await requireUser();
  const parsed = SendEmailSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Formulaire invalide." };

  const prospect = await prisma.prospect.findUnique({
    where: { id: parsed.data.prospectId },
    select: {
      id: true,
      assigneAId: true,
      email: true,
      raisonSociale: true,
      contactPrenom: true,
      contactNom: true,
      ville: true,
    },
  });
  if (!prospect) return { ok: false, error: "Prospect introuvable." };
  if (!prospect.email) {
    return {
      ok: false,
      error: "Pas d'email connu pour ce prospect : ajoute-le d'abord.",
    };
  }
  if (user.role !== "ADMIN" && prospect.assigneAId !== user.id) {
    return { ok: false, error: "Pas d'accès à ce prospect." };
  }

  // Variables : remplit {{prenomContact}} etc.
  const vars: Record<string, string> = {
    prenomContact: prospect.contactPrenom ?? "",
    nomContact: prospect.contactNom ?? "",
    raisonSociale: prospect.raisonSociale,
    ville: prospect.ville ?? "",
    commerciale: user.name,
  };
  const apply = (s: string) =>
    s.replace(/\{\{(\w+)\}\}/g, (_m, k) => vars[k] ?? "");

  const objet = apply(parsed.data.objet);
  const contenuTexte = apply(parsed.data.contenu);
  // Corps riche fourni (gras/italique/…) → on l'utilise (nettoyé) ; sinon on
  // enveloppe le texte brut dans un <pre> comme historiquement.
  const richHtml = parsed.data.contenuHtml
    ? sanitizeEmailHtml(apply(parsed.data.contenuHtml))
    : "";
  const contenuHtmlBase = richHtml
    ? richHtml
    : `<pre style="font-family: sans-serif; white-space: pre-wrap;">${contenuTexte.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</pre>`;

  // Signature par défaut, ajoutée automatiquement au contenu.
  const sigParts = await defaultSignatureParts(user.id);
  const contenuHtml = contenuHtmlBase + sigParts.html;
  const contenuTexteFinal = contenuTexte + sigParts.text;

  // Récupère le from
  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true },
  });

  const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;
  const threadId = randomBytes(8).toString("hex");

  // Résout l'adresse From selon le user (Arthur → contact@, Sophie → sophie@)
  const { from, replyTo, fromName } = resolveFromAddress({
    email: userFull?.email ?? "contact@makeyourcom.ch",
    name: userFull?.name ?? null,
  });

  // CC / CCI (copie visible / cachée) — saisie libre validée.
  const ccParsed = parseAddressList(parsed.data.cc);
  if (ccParsed.error) return { ok: false, error: `CC - ${ccParsed.error}` };
  const bccParsed = parseAddressList(parsed.data.bcc);
  if (bccParsed.error) return { ok: false, error: `CCI - ${bccParsed.error}` };

  // Envoi réel via Resend (avec BCC auto vers expéditeur pour copie Gmail).
  // En dry-run, sendMail() log et renvoie ok=true sans envoyer.
  const attachments = parsed.data.attachments ?? [];
  const sendResult = await sendMail({
    from,
    fromName,
    to: prospect.email,
    subject: objet,
    html: contenuHtml,
    text: contenuTexteFinal,
    replyTo,
    messageId,
    cc: ccParsed.emails.length > 0 ? ccParsed.emails : undefined,
    bcc: bccParsed.emails.length > 0 ? bccParsed.emails : undefined,
    attachments:
      attachments.length > 0
        ? attachments.map((a) => ({
            filename: a.filename,
            path: a.url,
            contentType: a.mimeType,
          }))
        : undefined,
  });
  const isDryRun = sendResult.dryRun;

  if (!sendResult.ok && !isDryRun) {
    return {
      ok: false,
      error: sendResult.error ?? "Échec d'envoi via Resend.",
    };
  }

  // Crée l'enregistrement + les attachments persistés
  const created = await prisma.email.create({
    data: {
      prospectId: prospect.id,
      userId: user.id,
      direction: "SORTANT",
      threadId,
      messageId,
      expediteurEmail: from,
      expediteurNom: fromName,
      destinataireEmail: prospect.email,
      cc: ccParsed.emails.length > 0 ? ccParsed.emails.join(", ") : null,
      bcc: bccParsed.emails.length > 0 ? bccParsed.emails.join(", ") : null,
      objet,
      contenuHtml,
      contenuTexte: contenuTexteFinal,
      statut: isDryRun ? "BROUILLON" : "ENVOYE",
      envoyeLe: isDryRun ? null : new Date(),
      templateUtiliseId: parsed.data.templateId || null,
      labels: sendResult.resendId ? [`resend:${sendResult.resendId}`] : [],
      attachments:
        attachments.length > 0
          ? {
              create: attachments.map((a) => ({
                nom: a.filename,
                taille: a.size,
                mimeType: a.mimeType,
                url: a.url,
              })),
            }
          : undefined,
    },
  });

  // Crée aussi l'Activity correspondante
  await prisma.activity.create({
    data: {
      prospectId: prospect.id,
      userId: user.id,
      type: "EMAIL_ENVOYE",
      date: new Date(),
      sujet: objet,
      contenu: contenuTexte.slice(0, 200),
      statut: "FAIT",
      emailId: created.id,
    },
  });
  await retirerBrouillon(parsed.data.brouillonId, user.id);

  revalidatePath(`/prospects/${prospect.id}`);
  revalidatePath("/emails");
  revalidatePath("/activites");

  return { ok: true, emailId: created.id, dryRun: isDryRun };
}

/**
 * Envoie un email à une adresse libre (pas forcément un prospect enregistré).
 *
 * Le mail est créé en DB avec prospectId=null. Si l'adresse correspond à
 * un prospect existant, on le rattache automatiquement (et on crée
 * l'activité EMAIL_ENVOYE associée).
 */
export async function sendFreeFormEmail(
  input: unknown,
): Promise<SendEmailResult> {
  const user = await requireUser();
  const parsed = SendFreeFormEmailSchema.safeParse(input);
  if (!parsed.success) {
    const firstErr = parsed.error.issues[0]?.message ?? "Formulaire invalide.";
    return { ok: false, error: firstErr };
  }

  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true },
  });

  const { from, replyTo, fromName } = resolveFromAddress({
    email: userFull?.email ?? "contact@makeyourcom.ch",
    name: userFull?.name ?? null,
  });

  // Auto-rattachement si l'adresse correspond à un prospect existant
  // (et que le user y a accès). Sinon on garde prospectId=null.
  let prospectId: string | null = null;
  const prospectMatch = await prisma.prospect.findFirst({
    where: { email: { equals: parsed.data.to, mode: "insensitive" } },
    select: { id: true, assigneAId: true },
  });
  if (prospectMatch) {
    if (user.role === "ADMIN" || prospectMatch.assigneAId === user.id) {
      prospectId = prospectMatch.id;
    }
    // Si la commerciale n'a pas accès, on n'auto-rattache PAS — admin
    // peut le faire manuellement plus tard via attachEmailToProspect.
  }

  const objet = parsed.data.objet.trim();
  const contenuTexte = parsed.data.contenu.trim();
  const richHtml = parsed.data.contenuHtml
    ? sanitizeEmailHtml(parsed.data.contenuHtml)
    : "";
  const sigParts = await defaultSignatureParts(user.id);
  const contenuHtml =
    (richHtml
      ? richHtml
      : `<pre style="font-family: sans-serif; white-space: pre-wrap;">${contenuTexte
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")}</pre>`) + sigParts.html;
  const contenuTexteFinal = contenuTexte + sigParts.text;

  const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;
  const threadId = randomBytes(8).toString("hex");

  const ccParsed = parseAddressList(parsed.data.cc);
  if (ccParsed.error) return { ok: false, error: `CC - ${ccParsed.error}` };
  const bccParsed = parseAddressList(parsed.data.bcc);
  if (bccParsed.error) return { ok: false, error: `CCI - ${bccParsed.error}` };

  const attachments = parsed.data.attachments ?? [];
  const sendResult = await sendMail({
    from,
    fromName,
    to: parsed.data.to,
    subject: objet,
    html: contenuHtml,
    text: contenuTexteFinal,
    replyTo,
    messageId,
    cc: ccParsed.emails.length > 0 ? ccParsed.emails : undefined,
    bcc: bccParsed.emails.length > 0 ? bccParsed.emails : undefined,
    attachments:
      attachments.length > 0
        ? attachments.map((a) => ({
            filename: a.filename,
            path: a.url,
            contentType: a.mimeType,
          }))
        : undefined,
  });
  const isDryRun = sendResult.dryRun;

  if (!sendResult.ok && !isDryRun) {
    return {
      ok: false,
      error: sendResult.error ?? "Échec d'envoi via Resend.",
    };
  }

  const created = await prisma.email.create({
    data: {
      prospectId,
      userId: user.id,
      direction: "SORTANT",
      threadId,
      messageId,
      expediteurEmail: from,
      expediteurNom: fromName,
      destinataireEmail: parsed.data.to,
      cc: ccParsed.emails.length > 0 ? ccParsed.emails.join(", ") : null,
      bcc: bccParsed.emails.length > 0 ? bccParsed.emails.join(", ") : null,
      objet,
      contenuHtml,
      contenuTexte: contenuTexteFinal,
      statut: isDryRun ? "BROUILLON" : "ENVOYE",
      envoyeLe: isDryRun ? null : new Date(),
      labels: sendResult.resendId ? [`resend:${sendResult.resendId}`] : [],
      attachments:
        attachments.length > 0
          ? {
              create: attachments.map((a) => ({
                nom: a.filename,
                taille: a.size,
                mimeType: a.mimeType,
                url: a.url,
              })),
            }
          : undefined,
    },
  });

  await retirerBrouillon(parsed.data.brouillonId, user.id);

  // Activity si rattaché à un prospect
  if (prospectId) {
    await prisma.activity.create({
      data: {
        prospectId,
        userId: user.id,
        type: "EMAIL_ENVOYE",
        date: new Date(),
        sujet: objet,
        contenu: contenuTexte.slice(0, 500),
        statut: "FAIT",
        emailId: created.id,
      },
    });
    revalidatePath(`/prospects/${prospectId}`);
  }

  revalidatePath("/emails");
  revalidatePath("/activites");

  return { ok: true, emailId: created.id, dryRun: isDryRun };
}

/**
 * Répond à un email existant (entrant ou sortant).
 * Reprend le thread et le destinataire approprié.
 */
export async function replyToEmail(
  emailId: string,
  contenu: string,
  objetOverride?: string,
  attachmentsInput?: Array<{ url: string; filename: string; mimeType: string; size: number }>,
  contenuHtmlInput?: string,
  ccInput?: string,
  bccInput?: string,
  brouillonId?: string,
): Promise<SendEmailResult> {
  const user = await requireUser();
  const original = await prisma.email.findUnique({
    where: { id: emailId },
    select: {
      id: true,
      threadId: true,
      messageId: true,
      direction: true,
      objet: true,
      userId: true,
      expediteurEmail: true,
      destinataireEmail: true,
      prospect: {
        select: {
          id: true,
          email: true,
          raisonSociale: true,
          contactPrenom: true,
          contactNom: true,
          ville: true,
          assigneAId: true,
        },
      },
    },
  });
  if (!original) return { ok: false, error: "Email original introuvable." };
  if (user.role !== "ADMIN" && original.userId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }

  // À qui on répond ?
  //   - Si l'original est ENTRANT (client → nous) : on répond au expediteurEmail
  //   - Si l'original est SORTANT (nous → client) : on répond au destinataireEmail
  const replyTo =
    original.direction === "ENTRANT"
      ? original.expediteurEmail
      : original.destinataireEmail;

  // Variables pour le template (si prospect lié)
  const vars: Record<string, string> = {
    prenomContact: original.prospect?.contactPrenom ?? "",
    nomContact: original.prospect?.contactNom ?? "",
    raisonSociale: original.prospect?.raisonSociale ?? "",
    ville: original.prospect?.ville ?? "",
    commerciale: user.name,
  };
  const apply = (s: string) =>
    s.replace(/\{\{(\w+)\}\}/g, (_m, k) => vars[k] ?? "");

  // Objet : prefix "Re: " si pas déjà présent
  const objetBase = objetOverride?.trim() || original.objet;
  const objet = apply(
    objetBase.toLowerCase().startsWith("re:")
      ? objetBase
      : `Re: ${objetBase}`,
  );

  const contenuTexte = apply(contenu);
  const richHtml = contenuHtmlInput
    ? sanitizeEmailHtml(apply(contenuHtmlInput))
    : "";
  const sigParts = await defaultSignatureParts(user.id);
  const contenuHtml =
    (richHtml
      ? richHtml
      : `<pre style="font-family: sans-serif; white-space: pre-wrap;">${contenuTexte
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")}</pre>`) + sigParts.html;
  const contenuTexteFinal = contenuTexte + sigParts.text;

  // Adresse expéditeur (Arthur ou Sophie selon user connecté)
  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true },
  });
  const { from, replyTo: replyToHeader, fromName } = resolveFromAddress({
    email: userFull?.email ?? "contact@makeyourcom.ch",
    name: userFull?.name ?? null,
  });

  const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;

  const attachmentsValidated = (attachmentsInput ?? []).filter((a) => a.url && a.filename);

  const ccParsed = parseAddressList(ccInput);
  if (ccParsed.error) return { ok: false, error: `CC - ${ccParsed.error}` };
  const bccParsed = parseAddressList(bccInput);
  if (bccParsed.error) return { ok: false, error: `CCI - ${bccParsed.error}` };

  const sendResult = await sendMail({
    from,
    fromName,
    to: replyTo,
    subject: objet,
    html: contenuHtml,
    text: contenuTexteFinal,
    replyTo: replyToHeader,
    messageId,
    inReplyTo: original.messageId,
    cc: ccParsed.emails.length > 0 ? ccParsed.emails : undefined,
    bcc: bccParsed.emails.length > 0 ? bccParsed.emails : undefined,
    attachments:
      attachmentsValidated.length > 0
        ? attachmentsValidated.map((a) => ({
            filename: a.filename,
            path: a.url,
            contentType: a.mimeType,
          }))
        : undefined,
  });
  const isDryRun = sendResult.dryRun;

  if (!sendResult.ok && !isDryRun) {
    return {
      ok: false,
      error: sendResult.error ?? "Échec d'envoi via Resend.",
    };
  }

  // Crée l'email de réponse dans le même thread (+ attachments si fournis)
  const created = await prisma.email.create({
    data: {
      prospectId: original.prospect?.id ?? null,
      userId: user.id,
      direction: "SORTANT",
      threadId: original.threadId, // même thread !
      messageId,
      inReplyTo: original.messageId,
      expediteurEmail: from,
      expediteurNom: fromName,
      destinataireEmail: replyTo,
      cc: ccParsed.emails.length > 0 ? ccParsed.emails.join(", ") : null,
      bcc: bccParsed.emails.length > 0 ? bccParsed.emails.join(", ") : null,
      objet,
      contenuHtml,
      contenuTexte: contenuTexteFinal,
      statut: isDryRun ? "BROUILLON" : "ENVOYE",
      envoyeLe: isDryRun ? null : new Date(),
      labels: sendResult.resendId ? [`resend:${sendResult.resendId}`] : [],
      attachments:
        attachmentsValidated.length > 0
          ? {
              create: attachmentsValidated.map((a) => ({
                nom: a.filename,
                taille: a.size,
                mimeType: a.mimeType,
                url: a.url,
              })),
            }
          : undefined,
    },
  });

  await retirerBrouillon(brouillonId, user.id);

  // Activity
  if (original.prospect) {
    await prisma.activity.create({
      data: {
        prospectId: original.prospect.id,
        userId: user.id,
        type: "EMAIL_ENVOYE",
        date: new Date(),
        sujet: objet,
        contenu: contenuTexte.slice(0, 200),
        statut: "FAIT",
        emailId: created.id,
      },
    });
  }

  revalidatePath("/emails");
  if (original.prospect) {
    revalidatePath(`/prospects/${original.prospect.id}`);
  }

  return { ok: true, emailId: created.id, dryRun: isDryRun };
}

const ForwardEmailSchema = z.object({
  emailId: z.string().min(1),
  to: z.string().trim().toLowerCase().email("Adresse email invalide."),
  /** Mot d'accompagnement, facultatif — un transfert peut être « nu ». */
  contenu: z.string().optional(),
  contenuHtml: z.string().optional(),
  /** Réexpédier les pièces jointes de l'original (coché par défaut côté UI). */
  inclurePiecesJointes: z.boolean().default(true),
  /** Pièces jointes AJOUTÉES au transfert (en plus de celles de l'original). */
  attachments: z.array(AttachmentSchema).optional(),
  /** CC / CCI — adresses séparées par , ou ; */
  cc: z.string().optional(),
  bcc: z.string().optional(),
  /** Brouillon enregistré tout seul pendant la rédaction : retiré après l'envoi. */
  brouillonId: z.string().optional(),
});

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Objet et citation d'un mail transféré (envoi et brouillon de transfert). */
function citationTransfert(original: {
  objet: string;
  expediteurEmail: string;
  expediteurNom: string | null;
  destinataireEmail: string;
  contenuHtml: string;
  contenuTexte: string;
  envoyeLe: Date | null;
  createdAt: Date;
}): { objet: string; html: string; texte: string } {
  // Objet : "Tr: " sauf s'il en porte déjà un (un mail transféré deux fois ne
  // doit pas devenir "Tr: Tr: …").
  const base = original.objet.trim();
  // Un mail entrant n'a pas d'envoyeLe : sa date d'arrivée est le createdAt.
  const dateOrig = original.envoyeLe ?? original.createdAt;
  const entete = [
    `De : ${original.expediteurNom ? `${original.expediteurNom} <${original.expediteurEmail}>` : original.expediteurEmail}`,
    `Date : ${dateOrig.toLocaleString("fr-CH", { dateStyle: "long", timeStyle: "short" })}`,
    `Objet : ${original.objet}`,
    `À : ${original.destinataireEmail}`,
  ];
  const corps =
    sanitizeEmailHtml(original.contenuHtml) ||
    `<pre style="font-family: sans-serif; white-space: pre-wrap;">${escapeHtml(
      original.contenuTexte ?? "",
    )}</pre>`;
  return {
    objet: /^(tr|fwd?|re)\s*:/i.test(base) ? base : `Tr: ${base}`,
    html: [
      `<p style="font-family: sans-serif; color: #666;">---------- Message transféré ----------<br>${entete
        .map(escapeHtml)
        .join("<br>")}</p>`,
      corps,
    ].join("\n"),
    texte: [
      "---------- Message transféré ----------",
      entete.join("\n"),
      original.contenuTexte ?? htmlToPlainText(original.contenuHtml ?? ""),
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

/**
 * Transfère un email existant à une adresse quelconque.
 *
 * Différences avec `replyToEmail` :
 *  - le destinataire est libre (pas déduit de l'original) ;
 *  - le corps original est cité sous le mot d'accompagnement ;
 *  - le transfert ouvre un NOUVEAU thread : le destinataire n'est pas dans la
 *    conversation d'origine, l'y agréger mélangerait deux échanges distincts ;
 *  - pas d'en-tête `inReplyTo` (ce n'est pas une réponse au client).
 *
 * Le lien vers le client est conservé (`prospectId`) : le transfert reste
 * tracé dans la fiche, et reste ré-attribuable via « Changer ».
 */
export async function forwardEmail(input: unknown): Promise<SendEmailResult> {
  const user = await requireUser();
  const parsed = ForwardEmailSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Formulaire invalide.",
    };
  }
  const { emailId, to, inclurePiecesJointes } = parsed.data;

  const original = await prisma.email.findUnique({
    where: { id: emailId },
    select: {
      id: true,
      objet: true,
      userId: true,
      direction: true,
      expediteurEmail: true,
      expediteurNom: true,
      destinataireEmail: true,
      contenuHtml: true,
      contenuTexte: true,
      envoyeLe: true,
      createdAt: true,
      attachments: {
        select: { nom: true, taille: true, mimeType: true, url: true },
      },
      prospect: { select: { id: true } },
    },
  });
  if (!original) return { ok: false, error: "Email introuvable." };
  if (user.role !== "ADMIN" && original.userId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }

  const motTexte = (parsed.data.contenu ?? "").trim();
  const motHtml = parsed.data.contenuHtml
    ? sanitizeEmailHtml(parsed.data.contenuHtml)
    : "";

  const citation = citationTransfert(original);
  const { objet } = citation;

  const sigParts = await defaultSignatureParts(user.id);

  const contenuHtml = [
    motHtml ||
      (motTexte
        ? `<pre style="font-family: sans-serif; white-space: pre-wrap;">${escapeHtml(motTexte)}</pre>`
        : ""),
    sigParts.html, // signature après le mot, avant la citation
    citation.html,
  ]
    .filter(Boolean)
    .join("\n");

  const contenuTexte = [
    motTexte,
    sigParts.text.trim(),
    citation.texte,
  ]
    .filter(Boolean)
    .join("\n\n");

  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true },
  });
  const { from, replyTo, fromName } = resolveFromAddress({
    email: userFull?.email ?? "contact@makeyourcom.ch",
    name: userFull?.name ?? null,
  });

  const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;
  // Pièces jointes de l'original (réexpédiées si coché) + celles ajoutées au
  // transfert. Normalisées en une liste unique {nom, taille, mimeType, url}.
  const addedPjs = (parsed.data.attachments ?? []).map((a) => ({
    nom: a.filename,
    taille: a.size,
    mimeType: a.mimeType,
    url: a.url,
  }));
  const pjs = [
    ...(inclurePiecesJointes ? original.attachments : []),
    ...addedPjs,
  ];

  const ccParsed = parseAddressList(parsed.data.cc);
  if (ccParsed.error) return { ok: false, error: `CC - ${ccParsed.error}` };
  const bccParsed = parseAddressList(parsed.data.bcc);
  if (bccParsed.error) return { ok: false, error: `CCI - ${bccParsed.error}` };

  const sendResult = await sendMail({
    from,
    fromName,
    to,
    subject: objet,
    html: contenuHtml,
    text: contenuTexte,
    replyTo,
    messageId,
    cc: ccParsed.emails.length > 0 ? ccParsed.emails : undefined,
    bcc: bccParsed.emails.length > 0 ? bccParsed.emails : undefined,
    attachments:
      pjs.length > 0
        ? pjs.map((a) => ({
            filename: a.nom,
            path: a.url,
            contentType: a.mimeType,
          }))
        : undefined,
  });
  const isDryRun = sendResult.dryRun;
  if (!sendResult.ok && !isDryRun) {
    return { ok: false, error: sendResult.error ?? "Échec d'envoi via Resend." };
  }

  const created = await prisma.email.create({
    data: {
      prospectId: original.prospect?.id ?? null,
      userId: user.id,
      direction: "SORTANT",
      // Nouveau thread : le transfert est une conversation distincte.
      threadId: randomBytes(12).toString("hex"),
      messageId,
      expediteurEmail: from,
      expediteurNom: fromName,
      destinataireEmail: to,
      cc: ccParsed.emails.length > 0 ? ccParsed.emails.join(", ") : null,
      bcc: bccParsed.emails.length > 0 ? bccParsed.emails.join(", ") : null,
      objet,
      contenuHtml,
      contenuTexte,
      statut: isDryRun ? "BROUILLON" : "ENVOYE",
      envoyeLe: isDryRun ? null : new Date(),
      labels: sendResult.resendId ? [`resend:${sendResult.resendId}`] : [],
      attachments:
        pjs.length > 0
          ? {
              create: pjs.map((a) => ({
                nom: a.nom,
                taille: a.taille,
                mimeType: a.mimeType,
                url: a.url,
              })),
            }
          : undefined,
    },
  });

  await retirerBrouillon(parsed.data.brouillonId, user.id);

  if (original.prospect) {
    await prisma.activity.create({
      data: {
        prospectId: original.prospect.id,
        userId: user.id,
        type: "EMAIL_ENVOYE",
        date: new Date(),
        sujet: objet,
        contenu: `Transféré à ${to}`,
        statut: "FAIT",
        emailId: created.id,
      },
    });
    revalidatePath(`/prospects/${original.prospect.id}`);
  }
  revalidatePath("/emails");

  return { ok: true, emailId: created.id, dryRun: isDryRun };
}

/**
 * Marque un email comme lu côté CRM.
 * Appelé quand l'utilisateur ouvre un thread dans la boîte de réception.
 * No-op si l'email est déjà lu.
 */
export async function markEmailRead(
  emailId: string,
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const email = await prisma.email.findUnique({
    where: { id: emailId },
    select: { userId: true, lu: true },
  });
  if (!email) return { ok: false, error: "Email introuvable." };
  // Mailbox privée : seul le propriétaire du mail peut agir dessus,
  // même un admin n'a pas le droit (cf. confidentialité commerciale).
  if (email.userId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }
  if (email.lu) return { ok: true }; // no-op
  await prisma.email.update({
    where: { id: emailId },
    data: { lu: true, luALe: new Date() },
  });
  revalidatePath("/emails");
  return { ok: true };
}

/**
 * Marque tous les threads d'un thread (par threadId) comme lus.
 * Utile quand on ouvre un thread qui contient plusieurs messages non lus.
 */
export async function markThreadRead(
  threadId: string,
): Promise<{ ok: boolean; count?: number; error?: string }> {
  const user = await requireUser();
  const result = await prisma.email.updateMany({
    where: {
      threadId,
      lu: false,
      userId: user.id, // mailbox privée, même pour admin
    },
    data: { lu: true, luALe: new Date() },
  });
  if (result.count > 0) revalidatePath("/emails");
  return { ok: true, count: result.count };
}

/**
 * Rattache un email à un prospect (manuellement) ou détache (prospectId=null).
 *
 * Utile pour les emails entrants qui arrivent sans match automatique : le
 * commercial peut les associer à un client après coup. Crée aussi une
 * activité EMAIL_RECU/EMAIL_ENVOYE rétrospective sur la fiche prospect.
 */
export async function attachEmailToProspect(
  emailId: string,
  prospectId: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const email = await prisma.email.findUnique({
    where: { id: emailId },
    select: {
      id: true,
      userId: true,
      prospectId: true,
      direction: true,
      objet: true,
      contenuTexte: true,
      envoyeLe: true,
      createdAt: true,
    },
  });
  if (!email) return { ok: false, error: "Email introuvable." };
  // Mailbox privée : seul le propriétaire du mail peut agir dessus,
  // même un admin n'a pas le droit (cf. confidentialité commerciale).
  if (email.userId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }

  // Si on rattache (prospectId fourni), vérifie qu'il existe et qu'on y a accès
  if (prospectId) {
    const prospect = await prisma.prospect.findUnique({
      where: { id: prospectId },
      select: { id: true, assigneAId: true },
    });
    if (!prospect) return { ok: false, error: "Client introuvable." };
    if (user.role !== "ADMIN" && prospect.assigneAId !== user.id) {
      return { ok: false, error: "Pas d'accès à ce client." };
    }
  }

  await prisma.$transaction(async (tx) => {
    // Met à jour le prospectId de l'email
    await tx.email.update({
      where: { id: emailId },
      data: { prospectId },
    });

    // Si on détache (null), supprime l'activity liée s'il y en a une
    if (prospectId === null) {
      await tx.activity.deleteMany({ where: { emailId } });
    } else {
      // Sinon : crée l'activity rétrospective si elle n'existe pas
      const existingAct = await tx.activity.findFirst({ where: { emailId } });
      if (!existingAct) {
        await tx.activity.create({
          data: {
            prospectId,
            userId: email.userId ?? user.id,
            type: email.direction === "ENTRANT" ? "EMAIL_RECU" : "EMAIL_ENVOYE",
            date: email.envoyeLe ?? email.createdAt,
            sujet: email.objet,
            contenu: email.contenuTexte.slice(0, 500),
            statut: "FAIT",
            emailId,
          },
        });
      } else {
        // Si elle existe mais pointait sur un autre prospect, on la déplace
        await tx.activity.updateMany({
          where: { emailId },
          data: { prospectId },
        });
      }
    }
  });

  revalidatePath("/emails");
  if (email.prospectId) revalidatePath(`/prospects/${email.prospectId}`);
  if (prospectId) revalidatePath(`/prospects/${prospectId}`);
  return { ok: true };
}

/**
 * Recherche prospects pour le sélecteur d'attribution.
 * Renvoie max 20 résultats, scope user (commercial ne voit que ses prospects).
 */
export async function searchProspectsForAttach(
  query: string,
): Promise<ProspectSearchHit[]> {
  const user = await requireUser();
  // Recherche multi-mots, sans accents, clients d'abord, + contacts avec qui
  // on a échangé des mails, + repli tolérant aux fautes (lib/prospect-search).
  return searchProspects(query, {
    userId: user.id,
    isAdmin: user.role === "ADMIN",
  });
}

/**
 * Recherche collaboratrices (users actifs) pour le sélecteur d'archivage d'un
 * mail sous une collaboratrice. Réservé à l'admin.
 */
export async function searchCollaborateursForAttach(
  query: string,
): Promise<Array<{ id: string; name: string; email: string }>> {
  const user = await requireUser();
  if (user.role !== "ADMIN") return [];
  const q = query.trim();
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      ...(q.length >= 1
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
    take: 20,
  });
  return users;
}

/**
 * Archive un mail SOUS une collaboratrice pour garder la trace des échanges
 * (ex. historique de recrutement), sans changer le propriétaire de la boîte
 * (`userId`) ni le client lié (`prospectId`). Visible sur la fiche RH.
 * Passe `collaborateurId=null` pour détacher. Réservé à l'admin ou au
 * propriétaire du mail.
 */
export async function attachEmailToCollaborateur(
  emailId: string,
  collaborateurId: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const email = await prisma.email.findUnique({
    where: { id: emailId },
    select: { id: true, userId: true, collaborateurId: true },
  });
  if (!email) return { ok: false, error: "Email introuvable." };
  if (user.role !== "ADMIN" && email.userId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }
  if (collaborateurId) {
    const collab = await prisma.user.findUnique({
      where: { id: collaborateurId },
      select: { id: true, isActive: true },
    });
    if (!collab) return { ok: false, error: "Collaboratrice introuvable." };
  }

  await prisma.email.update({
    where: { id: emailId },
    data: { collaborateurId },
  });

  revalidatePath("/emails");
  if (email.collaborateurId) revalidatePath(`/rh/${email.collaborateurId}`);
  if (collaborateurId) revalidatePath(`/rh/${collaborateurId}`);
  return { ok: true };
}

/**
 * Rattrapage : re-récupère le corps d'un mail ENTRANT dont le contenu est vide
 * (ex. 1er fetch échoué pendant un incident Resend). Utilise `resendInboundId`
 * et l'API Receiving (avec réessais). Admin ou propriétaire du mail.
 */
export async function refetchEmailBody(
  emailId: string,
): Promise<{ ok: boolean; filled?: boolean; error?: string }> {
  const user = await requireUser();
  const email = await prisma.email.findUnique({
    where: { id: emailId },
    select: {
      id: true,
      userId: true,
      direction: true,
      resendInboundId: true,
      messageId: true,
      contenuHtml: true,
      contenuTexte: true,
      prospectId: true,
      attachments: { select: { id: true, mimeType: true, url: true } },
    },
  });
  if (!email) return { ok: false, error: "Email introuvable." };
  if (user.role !== "ADMIN" && email.userId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }
  if (email.direction !== "ENTRANT") {
    return { ok: false, error: "Seuls les mails reçus peuvent être récupérés." };
  }

  const bodyEmpty = !email.contenuHtml && !email.contenuTexte;
  // Image inline cassée = <img> dont le src n'est ni http(s) ni data (cid: ou
  // URL interne webmail inaccessible).
  const hasBrokenInlineImg =
    /<img\b[^>]*\bsrc\s*=\s*["'](?!\s*(?:https?:|data:))/i.test(email.contenuHtml);
  const hasImageAttachment = email.attachments.some((a) =>
    a.mimeType.startsWith("image/"),
  );
  const needAttachments = hasBrokenInlineImg && !hasImageAttachment;

  if (!bodyEmpty && !hasBrokenInlineImg) {
    return { ok: true, filled: true }; // déjà complet
  }

  // Identifiant Resend requis dès qu'on doit rappeler l'API (corps manquant ou
  // pièces jointes à récupérer). Retrouvé via le Message-ID si pas stocké.
  let inboundId = email.resendInboundId;
  const needResend = bodyEmpty || needAttachments;
  if (needResend && !inboundId) {
    inboundId = await resolveInboundIdByMessageId(email.messageId);
    if (inboundId) {
      await prisma.email.update({
        where: { id: emailId },
        data: { resendInboundId: inboundId },
      });
    }
  }
  if (needResend && !inboundId) {
    return {
      ok: false,
      error:
        "Impossible de retrouver ce mail côté Resend (peut-être trop ancien). Le contenu reste consultable dans le tableau de bord Resend.",
    };
  }

  // 1) Corps si vide
  let html = email.contenuHtml;
  let text = email.contenuTexte;
  if (bodyEmpty && inboundId) {
    const fetched = await fetchResendInboundContent(inboundId);
    if (!fetched || (!fetched.html && !fetched.text)) {
      return {
        ok: false,
        error:
          "Resend n'a pas renvoyé le contenu (API peut-être encore indisponible). Réessaie dans quelques minutes.",
      };
    }
    html = fetched.html || "";
    text = fetched.text || (html ? htmlToPlainText(html).slice(0, 5000) : "");
  }

  // 2) Pièces jointes (dont l'image inline) si besoin
  const imageUrls: string[] = email.attachments
    .filter((a) => a.mimeType.startsWith("image/"))
    .map((a) => a.url);
  if (needAttachments && inboundId) {
    const atts = await fetchResendInboundAttachments(inboundId);
    for (const att of atts) {
      if (att.content_type === "text/x-amp-html") continue;
      if (!att.download_url) continue;
      try {
        const fileRes = await fetch(att.download_url);
        if (!fileRes.ok) continue;
        const buffer = await fileRes.arrayBuffer();
        const filename = att.filename ?? `attachment-${att.id}`;
        const safeName = filename.replace(/[^\w.\-]/g, "_");
        const stored = await put(
          `email-attachments/inbound/${email.id}/${safeName}`,
          Buffer.from(buffer),
          {
            access: "public",
            contentType: att.content_type ?? "application/octet-stream",
            addRandomSuffix: true,
          },
        );
        await prisma.emailAttachment.create({
          data: {
            emailId: email.id,
            nom: filename,
            taille: att.size ?? buffer.byteLength,
            mimeType: att.content_type ?? "application/octet-stream",
            url: stored.url,
          },
        });
        if ((att.content_type ?? "").startsWith("image/")) {
          imageUrls.push(stored.url);
        }
      } catch {
        // on continue : une PJ ratée ne bloque pas le reste
      }
    }
  }

  // 3) Recâble les images inline cassées vers les images stockées
  if (hasBrokenInlineImg && imageUrls.length > 0) {
    html = rewriteInlineImages(html, imageUrls);
  }

  await prisma.email.update({
    where: { id: emailId },
    data: { contenuHtml: html, contenuTexte: text },
  });

  revalidatePath("/emails");
  revalidatePath(`/emails/${emailId}`);
  if (email.prospectId) revalidatePath(`/prospects/${email.prospectId}`);
  return { ok: true, filled: true };
}

/**
 * Archive un email : le retire de la boîte de réception (/emails) tout en
 * conservant l'enregistrement en DB et son lien avec le prospect (visible
 * sur la fiche client). Utile pour nettoyer son inbox sans perdre
 * l'historique commercial.
 *
 * Toggle `archive` : si true, on annule l'archivage (renvoie dans l'inbox).
 */
export async function setEmailArchive(
  id: string,
  archive: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const email = await prisma.email.findUnique({
    where: { id },
    select: { userId: true, prospectId: true },
  });
  if (!email) return { ok: false, error: "Email introuvable." };
  if (email.userId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }
  await prisma.email.update({
    where: { id },
    data: {
      archive,
      archiveALe: archive ? new Date() : null,
    },
  });
  revalidatePath("/emails");
  if (email.prospectId) revalidatePath(`/prospects/${email.prospectId}`);
  return { ok: true };
}

/**
 * Marque (ou démarque) une conversation comme TRAITÉE sans la sortir de la
 * boîte de réception : pose `traiteLe` sur ses mails reçus et les passe en lus.
 * Un nouveau mail reçu ensuite dans le fil n'est pas traité (traiteLe null).
 */
export async function setThreadTraite(
  threadId: string,
  traite: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const now = new Date();
  if (traite) {
    await prisma.email.updateMany({
      where: { threadId, userId: user.id, direction: "ENTRANT", traiteLe: null },
      data: { traiteLe: now },
    });
    await prisma.email.updateMany({
      where: { threadId, userId: user.id, direction: "ENTRANT", lu: false },
      data: { lu: true, luALe: now },
    });
  } else {
    await prisma.email.updateMany({
      where: { threadId, userId: user.id, direction: "ENTRANT" },
      data: { traiteLe: null },
    });
  }
  revalidatePath("/emails");
  return { ok: true };
}

/**
 * Archive tous les mails d'un thread en une fois.
 */
export async function archiveThread(
  threadId: string,
): Promise<{ ok: boolean; count?: number; error?: string }> {
  const user = await requireUser();
  const result = await prisma.email.updateMany({
    where: { threadId, userId: user.id },
    data: { archive: true, archiveALe: new Date() },
  });
  revalidatePath("/emails");
  return { ok: true, count: result.count };
}

/**
 * Met un email à la corbeille (soft-delete) : il disparaît de la boîte de
 * réception mais reste restaurable depuis la Corbeille. Aucune destruction —
 * la purge définitive se fait via `purgeEmail`.
 * RLS : uniquement le propriétaire du mail (mailbox privée).
 */
export async function deleteEmail(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const email = await prisma.email.findUnique({
    where: { id },
    select: { userId: true, prospectId: true },
  });
  if (!email) return { ok: false, error: "Email introuvable." };
  // Mailbox privée : seul le propriétaire du mail peut agir dessus,
  // même un admin n'a pas le droit (cf. confidentialité commerciale).
  if (email.userId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }
  await prisma.email.update({
    where: { id },
    data: { supprime: true, supprimeeLe: new Date() },
  });
  revalidatePath("/emails");
  if (email.prospectId) revalidatePath(`/prospects/${email.prospectId}`);
  return { ok: true };
}

/**
 * Restaure un email depuis la corbeille (il repart dans son dossier d'origine).
 * RLS : propriétaire uniquement.
 */
export async function restoreEmail(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const email = await prisma.email.findUnique({
    where: { id },
    select: { userId: true, prospectId: true },
  });
  if (!email) return { ok: false, error: "Email introuvable." };
  if (email.userId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }
  await prisma.email.update({
    where: { id },
    data: { supprime: false, supprimeeLe: null },
  });
  revalidatePath("/emails");
  if (email.prospectId) revalidatePath(`/prospects/${email.prospectId}`);
  return { ok: true };
}

/**
 * Restaure en masse tous les emails d'une liste de threads (scopé user).
 */
export async function restoreThreadsBulk(
  threadIds: string[],
): Promise<{ ok: boolean; count?: number; error?: string }> {
  const user = await requireUser();
  if (threadIds.length === 0) return { ok: true, count: 0 };
  const result = await prisma.email.updateMany({
    where: { threadId: { in: threadIds }, userId: user.id, supprime: true },
    data: { supprime: false, supprimeeLe: null },
  });
  revalidatePath("/emails");
  return { ok: true, count: result.count };
}

/**
 * Supprime DÉFINITIVEMENT un email — uniquement s'il est déjà à la corbeille.
 * Vrai delete en base (irréversible).
 */
export async function purgeEmail(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const email = await prisma.email.findUnique({
    where: { id },
    select: { userId: true, prospectId: true, supprime: true },
  });
  if (!email) return { ok: false, error: "Email introuvable." };
  if (email.userId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }
  if (!email.supprime) {
    return {
      ok: false,
      error: "Mets d'abord l'email à la corbeille avant de le purger.",
    };
  }
  await prisma.email.delete({ where: { id } });
  revalidatePath("/emails");
  if (email.prospectId) revalidatePath(`/prospects/${email.prospectId}`);
  return { ok: true };
}

/**
 * Vide la corbeille : supprime définitivement tous les emails déjà à la
 * corbeille de l'utilisateur. Renvoie le nombre purgé.
 */
export async function emptyTrash(): Promise<{
  ok: boolean;
  count?: number;
  error?: string;
}> {
  const user = await requireUser();
  // Corbeille = supprimés HORS spam : le spam a son propre dossier et ne doit
  // jamais être purgé par erreur en vidant la corbeille.
  return purgeWhere({
    userId: user.id,
    supprime: true,
    NOT: { labels: { has: SPAM_LABEL } },
  });
}

/** Vide le dossier Spam (suppression définitive des mails filtrés). */
export async function emptySpam(): Promise<{
  ok: boolean;
  count?: number;
  error?: string;
}> {
  const user = await requireUser();
  return purgeWhere({
    userId: user.id,
    supprime: true,
    labels: { has: SPAM_LABEL },
  });
}

async function purgeWhere(where: {
  userId: string;
  supprime: true;
  labels?: { has: string };
  NOT?: { labels: { has: string } };
}): Promise<{ ok: boolean; count?: number }> {
  const impacted = await prisma.email.findMany({
    where,
    select: { prospectId: true },
  });
  const result = await prisma.email.deleteMany({ where });
  revalidatePath("/emails");
  for (const pid of new Set(impacted.map((e) => e.prospectId).filter(Boolean))) {
    revalidatePath(`/prospects/${pid}`);
  }
  return { ok: true, count: result.count };
}

// ===========================================================================
// SPAM — « Pas un spam » / « Spam » (sélection multiple)
// ===========================================================================

export interface SpamActionResult {
  ok: boolean;
  error?: string;
  /** Nb de mails déplacés (vers Reçus ou vers Spam). */
  moved?: number;
  /** Règles anti-spam désactivées (libellés lisibles). */
  rulesDisabled?: string[];
  /** Conversations ignorées (ex. rattachées à un client). */
  skipped?: number;
}

/**
 * « Pas un spam » : sort du dossier Spam les fils donnés ET tous les mails
 * filtrés des mêmes expéditeurs, les remet en Reçus (non lus), et désactive
 * les règles qui les avaient bloqués — sinon le prochain mail repartirait en
 * spam. Les règles restent visibles (et réactivables) dans « Filtres anti-spam ».
 */
export async function markThreadsNotSpam(
  threadIds: string[],
): Promise<SpamActionResult> {
  const user = await requireUser();
  if (threadIds.length === 0) return { ok: true, moved: 0, rulesDisabled: [] };

  const seeds = await prisma.email.findMany({
    where: {
      userId: user.id,
      threadId: { in: threadIds },
      supprime: true,
      labels: { has: SPAM_LABEL },
    },
    select: { expediteurEmail: true, objet: true, direction: true },
  });
  if (seeds.length === 0) {
    return { ok: false, error: "Aucun mail en spam dans la sélection." };
  }
  const senders = [
    ...new Set(
      seeds
        .filter((s) => s.direction === "ENTRANT")
        .map((s) => s.expediteurEmail.toLowerCase().trim()),
    ),
  ];

  // Mails à repêcher : les fils sélectionnés + tout le spam des mêmes expéditeurs.
  const toRestore = await prisma.email.findMany({
    where: {
      userId: user.id,
      supprime: true,
      labels: { has: SPAM_LABEL },
      OR: [
        { threadId: { in: threadIds } },
        ...senders.map((s) => ({
          expediteurEmail: { equals: s, mode: "insensitive" as const },
        })),
      ],
    },
    select: { id: true, labels: true, direction: true, prospectId: true },
  });

  // Règles fautives (adresse, domaine ou mot-clé de l'objet).
  const activeRules = await prisma.emailBlockRule.findMany({
    where: { actif: true },
    select: { id: true, type: true, value: true },
  });
  const fautives = new Map<string, (typeof activeRules)[number]>();
  for (const s of seeds) {
    if (s.direction !== "ENTRANT") continue;
    for (const r of findAllBlockingRules(s.expediteurEmail, s.objet, activeRules)) {
      fautives.set(r.id, r);
    }
  }

  await prisma.$transaction([
    ...toRestore.map((e) =>
      prisma.email.update({
        where: { id: e.id },
        data: {
          supprime: false,
          supprimeeLe: null,
          // Un mail reçu repêché redevient « non lu » pour être vu en Reçus.
          lu: e.direction === "ENTRANT" ? false : true,
          labels: e.labels.filter((l) => l !== SPAM_LABEL),
        },
      }),
    ),
    ...(fautives.size > 0
      ? [
          prisma.emailBlockRule.updateMany({
            where: { id: { in: [...fautives.keys()] } },
            data: { actif: false },
          }),
        ]
      : []),
  ]);

  revalidatePath("/emails");
  revalidatePath("/emails/filtres");
  for (const pid of new Set(toRestore.map((e) => e.prospectId).filter(Boolean))) {
    revalidatePath(`/prospects/${pid}`);
  }
  return {
    ok: true,
    moved: toRestore.length,
    rulesDisabled: [...fautives.values()].map((r) => describeBlockRule(r)),
  };
}

/**
 * « Spam » depuis la sélection multiple de la boîte : pour chaque fil, bloque
 * l'expéditeur (règle SENDER, comme « Marquer comme spam » sur un mail) et
 * envoie dans le dossier Spam le fil + tous les mails de ces expéditeurs.
 * Un fil rattaché à un client est ignoré (un client prime toujours).
 */
export async function markThreadsAsSpam(
  threadIds: string[],
): Promise<SpamActionResult> {
  const user = await requireUser();
  if (threadIds.length === 0) return { ok: true, moved: 0, skipped: 0 };

  const msgs = await prisma.email.findMany({
    where: { userId: user.id, threadId: { in: threadIds }, supprime: false },
    select: {
      threadId: true,
      direction: true,
      expediteurEmail: true,
      prospectId: true,
    },
  });
  const byThread = new Map<string, typeof msgs>();
  for (const m of msgs) {
    byThread.set(m.threadId, [...(byThread.get(m.threadId) ?? []), m]);
  }

  const okThreads: string[] = [];
  const senders = new Set<string>();
  let skipped = 0;
  for (const [tid, list] of byThread) {
    const entrants = list.filter((m) => m.direction === "ENTRANT");
    if (entrants.length === 0 || list.some((m) => m.prospectId)) {
      skipped++;
      continue;
    }
    okThreads.push(tid);
    for (const m of entrants) senders.add(m.expediteurEmail.toLowerCase().trim());
  }
  if (okThreads.length === 0) {
    return {
      ok: false,
      error:
        "Rien à classer en spam : les conversations sélectionnées sont liées à un client ou ne contiennent aucun mail reçu.",
      skipped,
    };
  }

  const now = new Date();
  const [, moved] = await prisma.$transaction([
    ...[...senders].map((value) =>
      prisma.emailBlockRule.upsert({
        where: { type_value: { type: "SENDER", value } },
        create: { type: "SENDER", value, creeParId: user.id },
        update: { actif: true },
      }),
    ),
    prisma.email.updateMany({
      where: {
        userId: user.id,
        supprime: false,
        prospectId: null,
        OR: [
          { threadId: { in: okThreads } },
          ...[...senders].map((s) => ({
            direction: "ENTRANT" as const,
            expediteurEmail: { equals: s, mode: "insensitive" as const },
          })),
        ],
      },
      data: {
        supprime: true,
        supprimeeLe: now,
        lu: true,
        labels: { push: SPAM_LABEL },
      },
    }),
  ]).then((res) => [res, res[res.length - 1] as { count: number }] as const);

  revalidatePath("/emails");
  revalidatePath("/emails/filtres");
  return { ok: true, moved: moved.count, skipped };
}

/**
 * Archive en masse tous les emails d'une liste de threads (mailbox privée :
 * scopé sur l'utilisateur connecté). Utilisé par la sélection multiple de
 * l'inbox. Renvoie le nombre de messages archivés.
 */
export async function archiveThreadsBulk(
  threadIds: string[],
): Promise<{ ok: boolean; count?: number; error?: string }> {
  const user = await requireUser();
  if (threadIds.length === 0) return { ok: true, count: 0 };
  const result = await prisma.email.updateMany({
    where: { threadId: { in: threadIds }, userId: user.id },
    data: { archive: true, archiveALe: new Date() },
  });
  revalidatePath("/emails");
  return { ok: true, count: result.count };
}

/**
 * Met à la corbeille (soft-delete) tous les emails d'une liste de threads
 * (scopé sur l'utilisateur connecté). Utilisé par la sélection multiple de
 * l'inbox. Réversible via la Corbeille.
 */
export async function deleteThreadsBulk(
  threadIds: string[],
): Promise<{ ok: boolean; count?: number; error?: string }> {
  const user = await requireUser();
  if (threadIds.length === 0) return { ok: true, count: 0 };
  // Récupère les prospectIds impactés pour revalider leurs fiches.
  const impacted = await prisma.email.findMany({
    where: { threadId: { in: threadIds }, userId: user.id },
    select: { prospectId: true },
  });
  const result = await prisma.email.updateMany({
    where: { threadId: { in: threadIds }, userId: user.id, supprime: false },
    data: { supprime: true, supprimeeLe: new Date() },
  });
  revalidatePath("/emails");
  for (const pid of new Set(impacted.map((e) => e.prospectId).filter(Boolean))) {
    revalidatePath(`/prospects/${pid}`);
  }
  return { ok: true, count: result.count };
}

const PRE_HTML = (txt: string) =>
  `<pre style="font-family: sans-serif; white-space: pre-wrap;">${txt
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")}</pre>`;

/**
 * Enregistre un message en brouillon (sans l'envoyer) pour le terminer/l'envoyer
 * plus tard. Crée un nouvel Email BROUILLON, ou met à jour un brouillon existant
 * si `draftId` est fourni. Le destinataire peut être un client (`prospectId`) ou
 * une adresse libre (`to`). Les pièces jointes sont persistées.
 */
export async function saveEmailDraft(input: unknown): Promise<SendEmailResult> {
  const user = await requireUser();
  const parsed = SaveDraftSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Formulaire invalide." };

  const { draftId, cle, auto, prospectId, to, replyToEmailId, transfertDe, ageMs } = parsed.data;
  if (auto && !draftId && !cle) return { ok: false, error: "Formulaire invalide." };
  let attachments = parsed.data.attachments;
  let objet = (parsed.data.objet ?? "").trim();
  const richHtml = parsed.data.contenuHtml
    ? sanitizeEmailHtml(parsed.data.contenuHtml)
    : "";
  // Texte brut : fourni, sinon dérivé du HTML riche (pour la partie text/plain).
  let contenu = ((parsed.data.contenu ?? "") || htmlToPlainText(richHtml)).trim();

  if (!auto && !objet && !contenu) {
    return { ok: false, error: "Rien à enregistrer (sujet et contenu vides)." };
  }

  // CC / CCI : validés ; `undefined` = non fourni (on ne touche pas l'existant).
  // Enregistrement automatique : une adresse à moitié tapée est gardée telle quelle.
  const ccParsed = auto ? null : parseAddressList(parsed.data.cc);
  if (ccParsed?.error) return { ok: false, error: `CC - ${ccParsed.error}` };
  const bccParsed = auto ? null : parseAddressList(parsed.data.bcc);
  if (bccParsed?.error) return { ok: false, error: `CCI - ${bccParsed.error}` };
  const ccValue =
    parsed.data.cc === undefined
      ? undefined
      : !ccParsed
        ? parsed.data.cc.trim() || null
      : ccParsed.emails.length > 0
        ? ccParsed.emails.join(", ")
        : null;
  const bccValue =
    parsed.data.bcc === undefined
      ? undefined
      : !bccParsed
        ? parsed.data.bcc.trim() || null
      : bccParsed.emails.length > 0
        ? bccParsed.emails.join(", ")
        : null;

  // Brouillon existant (mise à jour) : chargé d'abord — un brouillon de RÉPONSE
  // garde son destinataire et son client (fixés par le fil), sinon reprendre le
  // brouillon le renverrait à l'adresse principale du client.
  const brouillonId = draftId ?? cle;
  const existing = brouillonId
    ? await prisma.email.findUnique({
        where: { id: brouillonId },
        select: {
          userId: true,
          statut: true,
          labels: true,
          inReplyTo: true,
          destinataireEmail: true,
          prospectId: true,
          updatedAt: true,
        },
      })
    : null;
  if (draftId && !existing) return { ok: false, error: "Brouillon introuvable." };
  if (existing) {
    if (existing.userId !== user.id) return { ok: false, error: "Accès refusé." };
    if (existing.statut !== "BROUILLON") {
      return { ok: false, error: "Ce message a déjà été envoyé." };
    }
    if (
      ageMs !== undefined &&
      existing.updatedAt.getTime() > Date.now() - ageMs + TOLERANCE_COPIE_MS
    ) {
      return { ok: false, error: "Ce brouillon a été modifié depuis." };
    }
  }

  // Résout le destinataire : réponse (même fil), client enregistré ou adresse libre.
  let destinataireEmail = "";
  let contenuHtmlFinal: string | null = null;
  let resolvedProspectId: string | null = null;
  let replyThread: { threadId: string; inReplyTo: string } | null = null;
  if (existing?.inReplyTo) {
    destinataireEmail = existing.destinataireEmail;
    resolvedProspectId = existing.prospectId;
  } else if (transfertDe) {
    // Transfert : nouveau fil et destinataire libre, jamais rattaché au client du
    // mail d'origine (sinon le brouillon partirait à l'adresse de ce client).
    const original = await prisma.email.findUnique({
      where: { id: transfertDe },
      include: { attachments: true },
    });
    if (!original) return { ok: false, error: "Email original introuvable." };
    if (user.role !== "ADMIN" && original.userId !== user.id) {
      return { ok: false, error: "Accès refusé." };
    }
    destinataireEmail = (to ?? "").trim();
    const citation = citationTransfert(original);
    if (!objet) objet = citation.objet;
    contenuHtmlFinal = `${richHtml || PRE_HTML(contenu)}<br>${citation.html}`;
    contenu = [contenu, citation.texte].filter(Boolean).join("\n\n");
    attachments = [
      ...(parsed.data.inclurePiecesJointes === false
        ? []
        : original.attachments.map((a) => ({
            url: a.url,
            filename: a.nom,
            mimeType: a.mimeType,
            size: a.taille,
          }))),
      ...(attachments ?? []),
    ];
  } else if (replyToEmailId && !draftId) {
    const original = await prisma.email.findUnique({
      where: { id: replyToEmailId },
      select: {
        userId: true,
        threadId: true,
        messageId: true,
        direction: true,
        expediteurEmail: true,
        destinataireEmail: true,
        objet: true,
        prospectId: true,
      },
    });
    if (!original) return { ok: false, error: "Email original introuvable." };
    if (user.role !== "ADMIN" && original.userId !== user.id) {
      return { ok: false, error: "Accès refusé." };
    }
    destinataireEmail =
      original.direction === "ENTRANT"
        ? original.expediteurEmail
        : original.destinataireEmail;
    resolvedProspectId = original.prospectId;
    replyThread = { threadId: original.threadId, inReplyTo: original.messageId };
    if (!objet) {
      const base = original.objet.trim();
      objet = /^re\s*:/i.test(base) ? base : `Re: ${base}`;
    }
  } else if (prospectId) {
    const prospect = await prisma.prospect.findUnique({
      where: { id: prospectId },
      select: { id: true, email: true, assigneAId: true },
    });
    if (!prospect) return { ok: false, error: "Client introuvable." };
    if (user.role !== "ADMIN" && prospect.assigneAId !== user.id) {
      return { ok: false, error: "Pas d'accès à ce client." };
    }
    destinataireEmail = prospect.email ?? "";
    resolvedProspectId = prospect.id;
  } else if (to && /^\S+@\S+\.\S+$/.test(to.trim())) {
    destinataireEmail = to.trim();
  } else if (auto) {
    destinataireEmail = (to ?? "").trim();
  } else {
    return { ok: false, error: "Choisis un destinataire." };
  }

  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true },
  });
  const { from, fromName } = resolveFromAddress({
    email: userFull?.email ?? "contact@makeyourcom.ch",
    name: userFull?.name ?? null,
  });

  const objetStored = objet || "(brouillon sans objet)";
  const contenuHtml = contenuHtmlFinal ?? (richHtml || (contenu ? PRE_HTML(contenu) : ""));
  const attachmentsCreate =
    attachments && attachments.length > 0
      ? {
          create: attachments.map((a) => ({
            nom: a.filename,
            taille: a.size,
            mimeType: a.mimeType,
            url: a.url,
          })),
        }
      : undefined;

  // --- Mise à jour d'un brouillon existant ---
  if (brouillonId && existing) {
    await prisma.$transaction(async (tx) => {
      // Le mail d'abord : deux enregistrements qui se croisent passent l'un après
      // l'autre, sinon les pièces jointes seraient créées deux fois.
      await tx.email.update({
        where: { id: brouillonId },
        data: {
          prospectId: resolvedProspectId,
          destinataireEmail,
          ...(ccValue !== undefined ? { cc: ccValue } : {}),
          ...(bccValue !== undefined ? { bcc: bccValue } : {}),
          objet: objetStored,
          contenuTexte: contenu,
          contenuHtml,
          labels: existing.labels.includes(DRAFT_LABEL)
            ? existing.labels
            : [...existing.labels, DRAFT_LABEL],
        },
      });
      await tx.emailAttachment.deleteMany({ where: { emailId: brouillonId } });
      if (attachments && attachments.length > 0) {
        await tx.emailAttachment.createMany({
          data: attachments.map((a) => ({
            emailId: brouillonId,
            nom: a.filename,
            taille: a.size,
            mimeType: a.mimeType,
            url: a.url,
          })),
        });
      }
    });
    revalidatePath("/emails");
    return { ok: true, emailId: brouillonId };
  }

  // --- Nouveau brouillon ---
  // Brouillon de réponse : rattaché au fil d'origine (In-Reply-To) pour que
  // l'envoi tombe dans la même conversation, chez nous comme chez le client.
  const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;
  const threadId = replyThread?.threadId ?? randomBytes(8).toString("hex");
  const creation = prisma.email.create({
    data: {
      ...(cle ? { id: cle } : {}),
      prospectId: resolvedProspectId,
      userId: user.id,
      direction: "SORTANT",
      threadId,
      messageId,
      inReplyTo: replyThread?.inReplyTo ?? null,
      expediteurEmail: from,
      expediteurNom: fromName,
      destinataireEmail,
      cc: ccValue ?? null,
      bcc: bccValue ?? null,
      objet: objetStored,
      contenuHtml,
      contenuTexte: contenu,
      statut: "BROUILLON",
      envoyeLe: null,
      labels: [DRAFT_LABEL],
      attachments: attachmentsCreate,
    },
  });
  let created: { id: string };
  try {
    created = await creation;
  } catch (err) {
    // Deux premiers enregistrements qui se croisent : l'autre a créé le brouillon.
    const dejaCree = (err as { code?: string }).code === "P2002";
    if (cle && dejaCree && (await prisma.email.count({ where: { id: cle } })) > 0) {
      return saveEmailDraft(input);
    }
    throw err;
  }
  revalidatePath("/emails");
  return { ok: true, emailId: created.id };
}

/**
 * Envoie un brouillon précédemment enregistré. Reprend le contenu/les PJ stockés,
 * substitue les variables {{…}} si un client est lié, envoie via Resend, puis
 * bascule le mail en ENVOYE (ou le laisse en brouillon en mode dry-run).
 */
export async function sendDraft(draftId: string): Promise<SendEmailResult> {
  const user = await requireUser();
  const draft = await prisma.email.findUnique({
    where: { id: draftId },
    include: {
      attachments: true,
      prospect: {
        select: {
          id: true,
          email: true,
          contactPrenom: true,
          contactNom: true,
          raisonSociale: true,
          ville: true,
        },
      },
    },
  });
  if (!draft) return { ok: false, error: "Brouillon introuvable." };
  if (draft.userId !== user.id) return { ok: false, error: "Accès refusé." };
  if (draft.statut !== "BROUILLON") {
    return { ok: false, error: "Ce message a déjà été envoyé." };
  }
  const destinataire = draft.destinataireEmail?.trim();
  if (!destinataire || !/^\S+@\S+\.\S+$/.test(destinataire)) {
    return { ok: false, error: "Destinataire manquant ou invalide." };
  }
  if (!draft.contenuTexte.trim()) {
    return { ok: false, error: "Le brouillon est vide." };
  }

  const vars: Record<string, string> = {
    prenomContact: draft.prospect?.contactPrenom ?? "",
    nomContact: draft.prospect?.contactNom ?? "",
    raisonSociale: draft.prospect?.raisonSociale ?? "",
    ville: draft.prospect?.ville ?? "",
    commerciale: user.name,
  };
  const apply = (s: string) =>
    s.replace(/\{\{(\w+)\}\}/g, (_m, k) => vars[k] ?? "");

  const objet = apply(draft.objet);
  const contenuTexte = apply(draft.contenuTexte);
  // Le brouillon stocke déjà le HTML (riche si mis en forme, sinon <pre>) ;
  // on applique juste les variables {{…}}. Repli sur <pre> si vide.
  const contenuHtml = draft.contenuHtml
    ? apply(draft.contenuHtml)
    : PRE_HTML(contenuTexte);

  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true },
  });
  const { from, replyTo, fromName } = resolveFromAddress({
    email: userFull?.email ?? "contact@makeyourcom.ch",
    name: userFull?.name ?? null,
  });

  // Signature ajoutée À L'ENVOI (comme pour un mail direct) — le brouillon
  // stocke le corps nu, sinon elle serait dupliquée à chaque ré-enregistrement.
  const sigParts = await defaultSignatureParts(user.id);
  const htmlFinal = contenuHtml + sigParts.html;
  const texteFinal = contenuTexte + sigParts.text;

  const splitAddresses = (s: string | null) =>
    (s ?? "")
      .split(/[,;]+/)
      .map((x) => x.trim())
      .filter(Boolean);
  const cc = splitAddresses(draft.cc);
  const bcc = splitAddresses(draft.bcc);

  const sendResult = await sendMail({
    from,
    fromName,
    to: destinataire,
    subject: objet,
    html: htmlFinal,
    text: texteFinal,
    replyTo,
    messageId: draft.messageId,
    inReplyTo: draft.inReplyTo ?? undefined,
    cc: cc.length > 0 ? cc : undefined,
    bcc: bcc.length > 0 ? bcc : undefined,
    attachments:
      draft.attachments.length > 0
        ? draft.attachments.map((a) => ({
            filename: a.nom,
            path: a.url,
            contentType: a.mimeType,
          }))
        : undefined,
  });
  const isDryRun = sendResult.dryRun;
  if (!sendResult.ok && !isDryRun) {
    return { ok: false, error: sendResult.error ?? "Échec d'envoi via Resend." };
  }

  // En envoi réel : retire le marqueur draft + passe en ENVOYE.
  // En dry-run : on garde le brouillon tel quel (pas de vrai envoi).
  const labels = isDryRun
    ? draft.labels
    : draft.labels.filter((l) => l !== DRAFT_LABEL);
  if (!isDryRun && sendResult.resendId) labels.push(`resend:${sendResult.resendId}`);

  await prisma.email.update({
    where: { id: draftId },
    data: {
      objet,
      // Envoi réel : on archive le message tel qu'il est parti (avec signature).
      // Dry-run : on garde le corps nu (le brouillon reste éditable).
      contenuTexte: isDryRun ? contenuTexte : texteFinal,
      contenuHtml: isDryRun ? contenuHtml : htmlFinal,
      statut: isDryRun ? "BROUILLON" : "ENVOYE",
      envoyeLe: isDryRun ? null : new Date(),
      labels,
    },
  });

  if (!isDryRun && draft.prospect) {
    await prisma.activity.create({
      data: {
        prospectId: draft.prospect.id,
        userId: user.id,
        type: "EMAIL_ENVOYE",
        date: new Date(),
        sujet: objet,
        contenu: contenuTexte.slice(0, 200),
        statut: "FAIT",
        emailId: draft.id,
      },
    });
    revalidatePath(`/prospects/${draft.prospect.id}`);
  }

  revalidatePath("/emails");
  revalidatePath("/activites");
  return { ok: true, emailId: draft.id, dryRun: isDryRun };
}

// ===========================================================================
// FILTRES ANTI-SPAM (règles de blocage des emails entrants)
// ===========================================================================

export interface BlockRuleResult {
  ok: boolean;
  error?: string;
  /** Nombre de mails déplacés à la corbeille par l'opération. */
  moved?: number;
}

/**
 * « Marquer comme spam » depuis un mail : crée une règle SENDER (adresse exacte
 * — le plus sûr, ne bloque pas tout un domaine par erreur) et envoie à la
 * corbeille TOUS les mails entrants existants de cet expéditeur (non liés à un
 * client). Les futurs seront filtrés à la réception.
 */
export async function markEmailAsSpam(emailId: string): Promise<BlockRuleResult> {
  const user = await requireUser();
  const email = await prisma.email.findFirst({
    where: { id: emailId, userId: user.id },
    select: { expediteurEmail: true },
  });
  if (!email?.expediteurEmail) {
    return { ok: false, error: "Expéditeur introuvable." };
  }
  const value = email.expediteurEmail.toLowerCase().trim();

  await prisma.emailBlockRule.upsert({
    where: { type_value: { type: "SENDER", value } },
    create: { type: "SENDER", value, creeParId: user.id },
    update: { actif: true },
  });

  // Corbeille pour tous les mails existants de cet expéditeur (les miens, non
  // déjà supprimés, non rattachés à un client — un client prime toujours).
  const res = await prisma.email.updateMany({
    where: {
      userId: user.id,
      direction: "ENTRANT",
      supprime: false,
      prospectId: null,
      expediteurEmail: { equals: value, mode: "insensitive" },
    },
    data: { supprime: true, supprimeeLe: new Date(), lu: true, labels: { push: "spam" } },
  });

  revalidatePath("/emails");
  return { ok: true, moved: res.count };
}

/** Liste les règles anti-spam (admin + commerciaux — filtre partagé). */
export async function listBlockRules() {
  await requireUser();
  return prisma.emailBlockRule.findMany({
    orderBy: [{ actif: "desc" }, { nbBloques: "desc" }, { createdAt: "desc" }],
    select: { id: true, type: true, value: true, actif: true, nbBloques: true },
  });
}

/** Ajoute une règle manuelle (l'admin ou une commerciale saisit domaine/mot). */
export async function addBlockRule(
  type: "SENDER" | "DOMAIN" | "SUBJECT",
  rawValue: string,
): Promise<BlockRuleResult> {
  const user = await requireUser();
  const value = rawValue.toLowerCase().trim();
  if (value.length < 2) return { ok: false, error: "Valeur trop courte." };
  if (type === "DOMAIN" && value.includes("@"))
    return { ok: false, error: "Un domaine ne contient pas de @ (ex. spam.com)." };

  await prisma.emailBlockRule.upsert({
    where: { type_value: { type, value } },
    create: { type, value, creeParId: user.id },
    update: { actif: true },
  });

  // Applique rétroactivement aux mails déjà reçus (hors clients).
  const existing = await prisma.email.findMany({
    where: { userId: user.id, direction: "ENTRANT", supprime: false, prospectId: null },
    select: { id: true, expediteurEmail: true, objet: true },
  });
  const toMove = existing
    .filter((e) => findBlockingRule(e.expediteurEmail, e.objet, [{ id: "x", type, value }]))
    .map((e) => e.id);
  if (toMove.length > 0) {
    await prisma.email.updateMany({
      where: { id: { in: toMove } },
      data: { supprime: true, supprimeeLe: new Date(), lu: true },
    });
  }
  revalidatePath("/emails");
  return { ok: true, moved: toMove.length };
}

/** Active/désactive ou supprime une règle. */
export async function toggleBlockRule(id: string, actif: boolean): Promise<BlockRuleResult> {
  await requireUser();
  await prisma.emailBlockRule.update({ where: { id }, data: { actif } });
  revalidatePath("/emails");
  return { ok: true };
}

export async function deleteBlockRule(id: string): Promise<BlockRuleResult> {
  await requireUser();
  await prisma.emailBlockRule.delete({ where: { id } });
  revalidatePath("/emails");
  return { ok: true };
}
