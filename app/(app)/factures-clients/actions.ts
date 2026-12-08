"use server";

/**
 * Server actions des factures clients.
 *
 * sendClientInvoiceByEmail : build PDF → upload Vercel Blob → envoi via
 * Resend depuis l'adresse de l'utilisateur connecté → marque la facture
 * EMISE + crée une activité EMAIL_ENVOYE liée au prospect.
 */
import { randomBytes } from "node:crypto";

import { put } from "@vercel/blob";
import { revalidatePath } from "next/cache";

import { FACTURE_CLIENT_ECHEANCE_JOURS_DEFAULT } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { resolveFromAddress, sendMail } from "@/lib/mailer";
import { buildClientInvoicePdf } from "@/lib/pdf/build-client-invoice-pdf";
import { requireAdmin, requireUser } from "@/lib/session";
import { isCronContext } from "@/lib/cron-context";

interface SendInvoiceResult {
  ok: boolean;
  error?: string;
  dryRun?: boolean;
  recipient?: string;
}

/**
 * Les emails de FACTURATION partent au nom de l'entreprise, pas de la personne
 * (décision Arthur) : une facture est émise par ACLR / Make Your Com, pas par
 * un individu. Les emails de PROSPECTION (module Emails) gardent volontairement
 * le nom de la commerciale — un mail de prospection doit rester personnel.
 *
 * Le Reply-To continue de pointer sur l'adresse de l'utilisateur : les réponses
 * du client lui arrivent bien directement.
 */
const EXPEDITEUR_FACTURATION = "Make Your Com";
const SIGNATURE_FACTURATION = "L'équipe Make Your Com";

/**
 * Démarrage de l'ENVOI AUTOMATIQUE : seules les factures GÉNÉRÉES à partir de
 * cette date partent en auto. Les brouillons antérieurs (décembre 2026 et
 * retards Oct/Nov) restent gérés MANUELLEMENT par l'admin et ne sont jamais
 * envoyés automatiquement. Décision Arthur (02.12.2026).
 */
const AUTO_SEND_START = new Date("2027-01-01T00:00:00+01:00");

/**
 * Construit le sujet et le corps par défaut. Exporté pour pouvoir les
 * pré-remplir côté UI (dialog d'envoi) avant validation de l'utilisateur.
 */
export async function getInvoiceEmailDefaults(
  invoiceId: string,
): Promise<{
  ok: boolean;
  error?: string;
  recipient?: string;
  subject?: string;
  body?: string;
}> {
  const user = await requireUser();
  const invoice = await prisma.clientInvoice.findUnique({
    where: { id: invoiceId },
    select: {
      numero: true,
      total: true,
      devise: true,
      dateEcheance: true,
      contract: {
        select: {
          assigneAId: true,
          prospect: {
            select: {
              raisonSociale: true,
              email: true,
              emailFacturation: true,
              contactPrenom: true,
            },
          },
        },
      },
    },
  });
  if (!invoice) return { ok: false, error: "Facture introuvable." };
  if (user.role !== "ADMIN" && invoice.contract.assigneAId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }

  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { name: true },
  });

  const formatMontant = (n: number, devise: string) =>
    new Intl.NumberFormat("fr-CH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n) + " " + devise;

  const prenom = invoice.contract.prospect.contactPrenom?.trim() || "";
  const echeanceStr = invoice.dateEcheance.toLocaleDateString("fr-CH", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const totalLabel = formatMontant(
    Number(invoice.total),
    invoice.devise,
  );
  const greeting = prenom ? `Bonjour ${prenom},` : "Bonjour,";

  const subject = `Facture ${invoice.numero} - ${invoice.contract.prospect.raisonSociale}`;
  const body = [
    greeting,
    "",
    `Veuillez trouver ci-joint la facture ${invoice.numero} d'un montant de ${totalLabel}, échéance au ${echeanceStr}.`,
    "",
    `Le règlement peut être effectué par virement bancaire (coordonnées en bas du PDF) ou via le QR-bill suisse en page 2 si applicable.`,
    "",
    "Pour toute question, n'hésitez pas à nous répondre directement.",
    "",
    "Cordialement,",
    SIGNATURE_FACTURATION,
  ].join("\n");

  return {
    ok: true,
    // Priorité à l'email de facturation dédié du client (ex. boîte compta/Odoo),
    // sinon l'email général.
    recipient:
      invoice.contract.prospect.emailFacturation ??
      invoice.contract.prospect.email ??
      "",
    subject,
    body,
  };
}

export async function sendClientInvoiceByEmail(
  invoiceId: string,
  customSubject?: string,
  customBody?: string,
  /** Pièces jointes supplémentaires (déjà uploadées sur Blob) à joindre EN PLUS
   * du PDF de la facture — ex. justificatifs de frais de déplacement. */
  extraAttachments?: Array<{ url: string; filename: string; mimeType: string }>,
): Promise<SendInvoiceResult> {
  const user = await requireUser();

  // RLS : un commercial ne peut envoyer que les factures de ses contrats
  const invoice = await prisma.clientInvoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      numero: true,
      statut: true,
      total: true,
      devise: true,
      dateEcheance: true,
      contract: {
        select: {
          id: true,
          numero: true,
          assigneAId: true,
          prospect: {
            select: {
              id: true,
              raisonSociale: true,
              email: true,
              emailFacturation: true,
              contactPrenom: true,
            },
          },
        },
      },
    },
  });
  if (!invoice) return { ok: false, error: "Facture introuvable." };
  if (user.role !== "ADMIN" && invoice.contract.assigneAId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }
  // Destinataire = email de facturation dédié si renseigné, sinon email général.
  const factureRecipient =
    invoice.contract.prospect.emailFacturation ??
    invoice.contract.prospect.email;
  if (!factureRecipient) {
    return {
      ok: false,
      error: "Pas d'email client : renseigne-le sur la fiche prospect d'abord.",
    };
  }

  // RÈGLE MÉTIER : la date de la facture est celle de l'ENVOI. Au 1er envoi
  // (facture encore en BROUILLON), on (re)date à aujourd'hui, échéance à +30 j,
  // AVANT de générer le PDF pour qu'il porte les bonnes dates. Évite qu'une
  // facture générée à l'avance parte avec une date d'émission passée / déjà
  // échue. Un renvoi d'une facture déjà envoyée ne re-date pas (échéance figée).
  let effEcheance = invoice.dateEcheance;
  if (invoice.statut === "BROUILLON") {
    const emission = new Date();
    const echeance = new Date(emission);
    echeance.setDate(
      echeance.getDate() + FACTURE_CLIENT_ECHEANCE_JOURS_DEFAULT,
    );
    await prisma.clientInvoice.update({
      where: { id: invoice.id },
      data: { dateEmission: emission, dateEcheance: echeance },
    });
    effEcheance = echeance;
  }

  // 1. Build PDF complet (facture + QR-bill + CGV)
  const built = await buildClientInvoicePdf(invoiceId);
  if (!built) return { ok: false, error: "Échec de génération PDF." };

  // 2. Upload sur Vercel Blob → URL signée pour Resend attachment
  const blob = await put(
    `client-invoices/${invoice.numero}-${Date.now()}.pdf`,
    built.buffer,
    {
      access: "public",
      contentType: "application/pdf",
      addRandomSuffix: true,
    },
  );

  // 3. Email
  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true },
  });
  const { from, replyTo } = resolveFromAddress({
    email: userFull?.email ?? "contact@makeyourcom.ch",
    name: userFull?.name ?? null,
  });
  // Expéditeur = l'entreprise (et non la personne) : alimente le nom affiché
  // dans le mail envoyé ET `expediteurNom` de la copie archivée dans le CRM.
  const fromName = EXPEDITEUR_FACTURATION;

  const formatMontant = (n: number, devise: string) =>
    new Intl.NumberFormat("fr-CH", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n) + " " + devise;

  const prenom = invoice.contract.prospect.contactPrenom?.trim() || "";
  const echeanceStr = effEcheance.toLocaleDateString("fr-CH", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const totalLabel = formatMontant(Number(invoice.total), invoice.devise);

  // Sujet et corps : utilise les versions personnalisées si fournies
  // par l'UI (dialog "Envoyer"), sinon les valeurs par défaut.
  const subject =
    customSubject?.trim() ||
    `Facture ${invoice.numero} - ${invoice.contract.prospect.raisonSociale}`;

  const greeting = prenom ? `Bonjour ${prenom},` : "Bonjour,";
  const defaultText = [
    greeting,
    "",
    `Veuillez trouver ci-joint la facture ${invoice.numero} d'un montant de ${totalLabel}, échéance au ${echeanceStr}.`,
    "",
    `Le règlement peut être effectué par virement bancaire (coordonnées en bas du PDF) ou via le QR-bill suisse en page 2 si applicable.`,
    "",
    "Pour toute question, n'hésitez pas à nous répondre directement.",
    "",
    "Cordialement,",
    SIGNATURE_FACTURATION,
  ].join("\n");
  const text = customBody?.trim() || defaultText;

  // HTML = texte échappé avec <br/> + <p> par paragraphe (double saut de ligne)
  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  const paragraphs = text.split(/\n{2,}/).map(
    (p) =>
      `<p>${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`,
  );
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#0f172a">${paragraphs.join(
    "",
  )}</div>`;

  const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;
  const threadId = randomBytes(8).toString("hex");

  const sendResult = await sendMail({
    from,
    fromName,
    to: factureRecipient,
    subject,
    html,
    text,
    replyTo,
    messageId,
    attachments: [
      {
        filename: `${invoice.numero}.pdf`,
        path: blob.url,
        contentType: "application/pdf",
      },
      ...(extraAttachments ?? []).map((a) => ({
        filename: a.filename,
        path: a.url,
        contentType: a.mimeType || "application/octet-stream",
      })),
    ],
  });
  const isDryRun = sendResult.dryRun;
  if (!sendResult.ok && !isDryRun) {
    return {
      ok: false,
      error: sendResult.error ?? "Échec d'envoi via Resend.",
    };
  }

  // 4. Crée l'enregistrement Email + Activity, marque facture EMISE
  await prisma.$transaction(async (tx) => {
    const email = await tx.email.create({
      data: {
        prospectId: invoice.contract.prospect.id,
        contractId: invoice.contract.id,
        userId: user.id,
        direction: "SORTANT",
        threadId,
        messageId,
        expediteurEmail: from,
        expediteurNom: fromName,
        destinataireEmail: factureRecipient,
        objet: subject,
        contenuHtml: html,
        contenuTexte: text,
        statut: isDryRun ? "BROUILLON" : "ENVOYE",
        envoyeLe: isDryRun ? null : new Date(),
        labels: sendResult.resendId ? [`resend:${sendResult.resendId}`] : [],
        attachments: {
          create: [
            {
              nom: `${invoice.numero}.pdf`,
              taille: built.buffer.length,
              mimeType: "application/pdf",
              url: blob.url,
            },
          ],
        },
      },
    });

    await tx.activity.create({
      data: {
        prospectId: invoice.contract.prospect.id,
        userId: user.id,
        type: "EMAIL_ENVOYE",
        date: new Date(),
        sujet: `Facture ${invoice.numero} envoyée`,
        contenu: `Facture ${invoice.numero} (${totalLabel}, échéance ${echeanceStr}) envoyée par email à ${factureRecipient}.`,
        statut: "FAIT",
        emailId: email.id,
      },
    });

    // Marque ENVOYEE (si encore BROUILLON) et, sur envoi RÉEL uniquement,
    // horodate l'envoi client. Ce timestamp — et non le statut — conditionne
    // les relances : une facture jamais réellement envoyée n'est jamais
    // relancée (un envoi dry-run ne pose pas d'horodatage).
    const invUpdate: { statut?: "ENVOYEE"; envoiClientLe?: Date } = {};
    if (invoice.statut === "BROUILLON") invUpdate.statut = "ENVOYEE";
    if (!isDryRun) invUpdate.envoiClientLe = new Date();
    if (Object.keys(invUpdate).length > 0) {
      await tx.clientInvoice.update({
        where: { id: invoice.id },
        data: invUpdate,
      });
    }
  });

  revalidatePath("/factures-clients");
  revalidatePath("/emails");
  revalidatePath(`/prospects/${invoice.contract.prospect.id}`);

  return {
    ok: true,
    dryRun: isDryRun,
    recipient: factureRecipient,
  };
}

/**
 * Relance automatique "J+30" — appelée par le cron nocturne.
 *
 * Pour chaque facture impayée (ENVOYEE ou EN_RETARD, sans date de paiement)
 * réellement envoyée au client il y a 30 à 45 jours, on envoie UNE fois un
 * email de rappel courtois + PDF. Jamais avant J+30 après l'envoi (décision
 * Arthur du 08.12.2026 : à J+20, des clients ayant déjà payé recevaient le
 * rappel avant que leur paiement soit pointé). Le nom du champ
 * `rappelJ20EnvoyeLe` est historique.
 *
 * Idempotent : le champ `rappelJ20EnvoyeLe` empêche tout second envoi. Envoi
 * au nom de la commerciale assignée. Respecte EMAIL_MODE (dry-run tant que
 * ≠ live). Au-delà de 45 jours, pas de rappel automatique (relance manuelle).
 */
export async function sendDueSoonReminders(): Promise<{
  ok: boolean;
  sent: number;
  errors: number;
}> {
  // Envoi d'e-mails clients en lot : cron ou admin uniquement.
  if (!isCronContext()) await requireAdmin();
  const now = new Date();
  // Décision Arthur (08.12.2026) : jamais de rappel avant 30 jours pleins après
  // l'envoi réel de la facture au client (à J+20, trop de clients avaient déjà
  // payé sans que le paiement soit encore pointé dans le CRM). La borne basse
  // (45 j) évite d'envoyer d'un coup des rappels sur de vieilles factures au
  // moment du déploiement : une facture plus ancienne relève d'une relance de
  // retard manuelle, pas de ce rappel automatique.
  const RAPPEL_MIN_JOURS = 30;
  const RAPPEL_MAX_JOURS = 45;
  const envoyeeAvant = new Date(now.getTime() - RAPPEL_MIN_JOURS * 86_400_000);
  const envoyeeApres = new Date(now.getTime() - RAPPEL_MAX_JOURS * 86_400_000);

  const invoices = await prisma.clientInvoice.findMany({
    where: {
      // À J+30 l'échéance est en général atteinte : le cron a pu basculer la
      // facture en EN_RETARD, elle reste donc éligible tant qu'elle est impayée.
      statut: { in: ["ENVOYEE", "EN_RETARD"] },
      datePaiement: null,
      envoiClientLe: { not: null, lte: envoyeeAvant, gte: envoyeeApres },
      rappelJ20EnvoyeLe: null,
      contract: { prospect: { email: { not: null } } },
    },
    select: {
      id: true,
      numero: true,
      total: true,
      devise: true,
      dateEcheance: true,
      contract: {
        select: {
          id: true,
          assigneAId: true,
          assigneA: { select: { email: true, name: true } },
          prospect: {
            select: {
              id: true,
              raisonSociale: true,
              email: true,
              contactPrenom: true,
            },
          },
        },
      },
    },
  });

  let sent = 0;
  let errors = 0;

  for (const inv of invoices) {
    const email = inv.contract.prospect.email;
    if (!email) continue;
    try {
      const built = await buildClientInvoicePdf(inv.id);
      if (!built) {
        errors++;
        continue;
      }
      const blob = await put(
        `client-invoices/${inv.numero}-rappel-${Date.now()}.pdf`,
        built.buffer,
        {
          access: "public",
          contentType: "application/pdf",
          addRandomSuffix: true,
        },
      );

      const { from, replyTo } = resolveFromAddress({
        email: inv.contract.assigneA?.email ?? "contact@makeyourcom.ch",
        name: inv.contract.assigneA?.name ?? null,
      });
      const fromName = EXPEDITEUR_FACTURATION;

      const prenom = inv.contract.prospect.contactPrenom?.trim() || "";
      const echeanceStr = inv.dateEcheance.toLocaleDateString("fr-CH", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      });
      const totalLabel =
        new Intl.NumberFormat("fr-CH", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(Number(inv.total)) +
        " " +
        inv.devise;

      const greeting = prenom ? `Bonjour ${prenom},` : "Bonjour,";
      const subject = `Rappel - facture ${inv.numero}`;
      const text = [
        greeting,
        "",
        `Nous nous permettons un petit rappel concernant la facture ${inv.numero}, d'un montant de ${totalLabel}, arrivée à échéance le ${echeanceStr}.`,
        "",
        `Sauf erreur de notre part, son règlement ne nous est pas encore parvenu. Nous vous remercions de bien vouloir procéder au paiement dès que possible.`,
        "",
        `Le règlement peut être effectué par virement bancaire (coordonnées en bas du PDF ci-joint) ou via le QR-bill suisse. Si le paiement a déjà été effectué entre-temps, merci de ne pas tenir compte de ce message.`,
        "",
        "Pour toute question, n'hésitez pas à nous répondre directement.",
        "",
        "Cordialement,",
        SIGNATURE_FACTURATION,
      ].join("\n");

      const escapeHtml = (s: string) =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#0f172a">${text
        .split(/\n{2,}/)
        .map((pp) => `<p>${escapeHtml(pp).replace(/\n/g, "<br/>")}</p>`)
        .join("")}</div>`;

      const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;
      const threadId = randomBytes(8).toString("hex");

      const sendResult = await sendMail({
        from,
        fromName,
        to: email,
        subject,
        html,
        text,
        replyTo,
        messageId,
        attachments: [
          {
            filename: `${inv.numero}.pdf`,
            path: blob.url,
            contentType: "application/pdf",
          },
        ],
      });
      const isDryRun = sendResult.dryRun;
      if (!sendResult.ok && !isDryRun) {
        errors++;
        continue;
      }

      await prisma.$transaction(async (tx) => {
        const emailRec = await tx.email.create({
          data: {
            prospectId: inv.contract.prospect.id,
            contractId: inv.contract.id,
            userId: inv.contract.assigneAId,
            direction: "SORTANT",
            threadId,
            messageId,
            expediteurEmail: from,
            expediteurNom: fromName,
            destinataireEmail: email,
            objet: subject,
            contenuHtml: html,
            contenuTexte: text,
            statut: isDryRun ? "BROUILLON" : "ENVOYE",
            envoyeLe: isDryRun ? null : new Date(),
            labels: sendResult.resendId
              ? [`resend:${sendResult.resendId}`, "rappel-j20"]
              : ["rappel-j20"],
            attachments: {
              create: [
                {
                  nom: `${inv.numero}.pdf`,
                  taille: built.buffer.length,
                  mimeType: "application/pdf",
                  url: blob.url,
                },
              ],
            },
          },
        });

        await tx.activity.create({
          data: {
            prospectId: inv.contract.prospect.id,
            userId: inv.contract.assigneAId,
            type: "EMAIL_ENVOYE",
            date: new Date(),
            sujet: `Relance J+30 - facture ${inv.numero}`,
            contenu: `Relance automatique (échéance ${echeanceStr}) envoyée à ${email} pour la facture ${inv.numero} (${totalLabel}).`,
            statut: "FAIT",
            emailId: emailRec.id,
          },
        });

        // Marque comme relancée pour ne jamais renvoyer (idempotence).
        await tx.clientInvoice.update({
          where: { id: inv.id },
          data: { rappelJ20EnvoyeLe: new Date() },
        });
      });
      sent++;
    } catch (e) {
      console.error("[sendDueSoonReminders]", inv.numero, e);
      errors++;
    }
  }

  return { ok: true, sent, errors };
}

/**
 * Envoi AUTOMATIQUE des factures des contrats marqués `factureEnvoiAuto` —
 * appelée par le cron nocturne APRÈS la génération des factures du mois.
 *
 * Pour chaque facture encore en BROUILLON d'un contrat opt-in, on fait le même
 * travail que le bouton « Envoyer » (date = jour d'envoi, échéance +30 j, PDF +
 * QR-bill, email au client, archivage CRM, passage ENVOYEE), mais sans
 * utilisateur connecté : expéditeur = commerciale assignée (sinon contact@),
 * et la copie archivée est rattachée au propriétaire du contrat.
 *
 * Idempotent : une fois ENVOYEE, la facture n'est plus BROUILLON donc jamais
 * renvoyée. Respecte EMAIL_MODE (dry-run tant que ≠ live).
 */
export async function autoSendDueClientInvoices(): Promise<{
  ok: boolean;
  sent: number;
  errors: number;
  detail?: string[];
}> {
  // Envoi automatique des factures en lot : cron ou admin uniquement.
  if (!isCronContext()) await requireAdmin();
  const invoices = await prisma.clientInvoice.findMany({
    where: {
      statut: "BROUILLON",
      contract: { factureEnvoiAuto: true },
      // Démarrage 01.01.2027 basé sur la PÉRIODE facturée (pas la date de
      // création) : on envoie les factures dont la période ≥ janvier 2027.
      // → le backlog de décembre 2026 (et retards) reste bloqué (géré à la
      //   main par l'admin),
      // → mais une facture ANTICIPÉE de janvier créée en décembre (ex. La Dent
      //   Byantse facturée le 20 pour le mois suivant) part bien.
      // Les factures sans période (annuelles/ponctuelles) retombent sur la date
      // de création.
      OR: [
        { periodeMoisDebut: { gte: AUTO_SEND_START } },
        { periodeMoisDebut: null, createdAt: { gte: AUTO_SEND_START } },
        // Démarrage anticipé par contrat (ex. Thorens, 1re facture auto le
        // 27 décembre) : bypass du démarrage global. jourEnvoiAuto gère le jour.
        { contract: { autoSendDesLe: { lte: new Date() } } },
      ],
    },
    select: {
      id: true,
      numero: true,
      total: true,
      devise: true,
      statut: true,
      contract: {
        select: {
          id: true,
          jourEnvoiAuto: true,
          assigneAId: true,
          assigneA: { select: { email: true, name: true } },
          prospect: {
            select: {
              id: true,
              raisonSociale: true,
              email: true,
              emailFacturation: true,
              contactPrenom: true,
            },
          },
        },
      },
    },
  });

  // Jour d'envoi PAR CONTRAT : si `jourEnvoiAuto` est renseigné (ex. Unleash
  // Lab = 15), on attend ce jour du mois pour envoyer. Par défaut (null), la
  // facture part dès qu'elle est générée (début de mois / date d'anniversaire).
  const dayOfMonth = new Date().getDate();

  let sent = 0;
  let errors = 0;
  const detail: string[] = [];

  for (const inv of invoices) {
    const jour = inv.contract.jourEnvoiAuto;
    if (jour != null && dayOfMonth < jour) {
      // Pas encore le jour d'envoi configuré : on attend le prochain cron.
      continue;
    }

    const recipient =
      inv.contract.prospect.emailFacturation ?? inv.contract.prospect.email;
    if (!recipient) {
      errors++;
      detail.push(`${inv.numero}: pas d'email client`);
      continue;
    }
    try {
      // Date de la facture = jour d'envoi, échéance +30 j (comme l'envoi manuel),
      // AVANT de générer le PDF pour qu'il porte les bonnes dates.
      const emission = new Date();
      const echeance = new Date(emission);
      echeance.setDate(
        echeance.getDate() + FACTURE_CLIENT_ECHEANCE_JOURS_DEFAULT,
      );
      await prisma.clientInvoice.update({
        where: { id: inv.id },
        data: { dateEmission: emission, dateEcheance: echeance },
      });

      const built = await buildClientInvoicePdf(inv.id);
      if (!built) {
        errors++;
        detail.push(`${inv.numero}: échec PDF`);
        continue;
      }
      const blob = await put(
        `client-invoices/${inv.numero}-auto-${Date.now()}.pdf`,
        built.buffer,
        { access: "public", contentType: "application/pdf", addRandomSuffix: true },
      );

      const { from, replyTo } = resolveFromAddress({
        email: inv.contract.assigneA?.email ?? "contact@makeyourcom.ch",
        name: inv.contract.assigneA?.name ?? null,
      });
      const fromName = EXPEDITEUR_FACTURATION;

      const prenom = inv.contract.prospect.contactPrenom?.trim() || "";
      const echeanceStr = echeance.toLocaleDateString("fr-CH", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      });
      const totalLabel =
        new Intl.NumberFormat("fr-CH", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(Number(inv.total)) +
        " " +
        inv.devise;

      const greeting = prenom ? `Bonjour ${prenom},` : "Bonjour,";
      const subject = `Facture ${inv.numero} - ${inv.contract.prospect.raisonSociale}`;
      const text = [
        greeting,
        "",
        `Veuillez trouver ci-joint la facture ${inv.numero} d'un montant de ${totalLabel}, échéance au ${echeanceStr}.`,
        "",
        `Le règlement peut être effectué par virement bancaire (coordonnées en bas du PDF) ou via le QR-bill suisse en page 2 si applicable.`,
        "",
        "Pour toute question, n'hésitez pas à nous répondre directement.",
        "",
        "Cordialement,",
        SIGNATURE_FACTURATION,
      ].join("\n");

      const escapeHtml = (s: string) =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#0f172a">${text
        .split(/\n{2,}/)
        .map((pp) => `<p>${escapeHtml(pp).replace(/\n/g, "<br/>")}</p>`)
        .join("")}</div>`;

      const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;
      const threadId = randomBytes(8).toString("hex");

      const sendResult = await sendMail({
        from,
        fromName,
        to: recipient,
        subject,
        html,
        text,
        replyTo,
        messageId,
        attachments: [
          {
            filename: `${inv.numero}.pdf`,
            path: blob.url,
            contentType: "application/pdf",
          },
        ],
      });
      const isDryRun = sendResult.dryRun;
      if (!sendResult.ok && !isDryRun) {
        errors++;
        detail.push(`${inv.numero}: ${sendResult.error ?? "échec Resend"}`);
        continue;
      }

      await prisma.$transaction(async (tx) => {
        const emailRec = await tx.email.create({
          data: {
            prospectId: inv.contract.prospect.id,
            contractId: inv.contract.id,
            userId: inv.contract.assigneAId,
            direction: "SORTANT",
            threadId,
            messageId,
            expediteurEmail: from,
            expediteurNom: fromName,
            destinataireEmail: recipient,
            objet: subject,
            contenuHtml: html,
            contenuTexte: text,
            statut: isDryRun ? "BROUILLON" : "ENVOYE",
            envoyeLe: isDryRun ? null : new Date(),
            labels: sendResult.resendId
              ? [`resend:${sendResult.resendId}`, "facture-auto"]
              : ["facture-auto"],
            attachments: {
              create: [
                {
                  nom: `${inv.numero}.pdf`,
                  taille: built.buffer.length,
                  mimeType: "application/pdf",
                  url: blob.url,
                },
              ],
            },
          },
        });

        await tx.activity.create({
          data: {
            prospectId: inv.contract.prospect.id,
            userId: inv.contract.assigneAId,
            type: "EMAIL_ENVOYE",
            date: new Date(),
            sujet: `Facture ${inv.numero} envoyée (auto)`,
            contenu: `Envoi automatique de la facture ${inv.numero} (${totalLabel}, échéance ${echeanceStr}) à ${recipient}.`,
            statut: "FAIT",
            emailId: emailRec.id,
          },
        });

        const invUpdate: { statut: "ENVOYEE"; envoiClientLe?: Date } = {
          statut: "ENVOYEE",
        };
        if (!isDryRun) invUpdate.envoiClientLe = new Date();
        await tx.clientInvoice.update({
          where: { id: inv.id },
          data: invUpdate,
        });
      });
      sent++;
      detail.push(`${inv.numero}: envoyée à ${recipient}${isDryRun ? " (dry-run)" : ""}`);
    } catch (e) {
      console.error("[autoSendDueClientInvoices]", inv.numero, e);
      errors++;
      detail.push(`${inv.numero}: exception`);
    }
  }

  revalidatePath("/factures-clients");
  return { ok: true, sent, errors, detail };
}
