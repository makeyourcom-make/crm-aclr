"use server";

/**
 * Publication des rapports clients (espace client).
 *
 * Accès : admin, commercial·e assigné·e à l'entreprise, ou (publication
 * depuis le planning) propriétaire / personne assignée de la tâche.
 * Le PDF est envoyé directement du navigateur vers Vercel Blob
 * (/api/blob/upload, préfixe client-reports/) ; seule l'URL arrive ici.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  REPORT_SERVICE_LABEL,
  isReportService,
  moisLabel,
  resumePoints,
} from "@/lib/client-reports";
import { prisma } from "@/lib/db";
import { deleteFile } from "@/lib/file-storage";
import { appBaseUrl } from "@/lib/google-calendar";
import { sendMail } from "@/lib/mailer";
import { requireUser } from "@/lib/session";

type Result = { ok: boolean; error?: string; notified?: boolean };

const PORTAL_FROM = "contact@makeyourcom.ch";

const PublishSchema = z.object({
  prospectId: z.string().min(1),
  service: z.string().refine(isReportService, "Service inconnu."),
  /** AAAA-MM */
  mois: z.string().regex(/^\d{4}-\d{2}$/, "Mois invalide."),
  titre: z.string().trim().min(3).max(120),
  resume: z.string().trim().max(1200).optional().nullable(),
  fileUrl: z.string().url().optional().nullable(),
  fileName: z.string().max(200).optional().nullable(),
  fileSize: z.number().int().nonnegative().optional().nullable(),
  planningTacheId: z.string().optional().nullable(),
  notifier: z.boolean().default(true),
});

async function canPublish(
  user: { id: string; role: string },
  prospectId: string,
  tacheId?: string | null,
): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  const p = await prisma.prospect.findUnique({
    where: { id: prospectId },
    select: { assigneAId: true },
  });
  if (p?.assigneAId === user.id) return true;
  if (tacheId) {
    const t = await prisma.planningTache.findUnique({
      where: { id: tacheId },
      select: { ownerId: true, assigneeId: true },
    });
    if (t && (t.ownerId === user.id || t.assigneeId === user.id)) return true;
  }
  return false;
}

/** Le fichier doit venir de notre stockage (pas d'URL arbitraire). */
function isOurFile(url: string): boolean {
  return (
    /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/client-reports\//i.test(url) ||
    url.startsWith("/client-reports/")
  );
}

export async function publishClientReport(input: unknown): Promise<Result> {
  const user = await requireUser();
  const parsed = PublishSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Formulaire invalide." };
  }
  const d = parsed.data;
  if (!(await canPublish(user, d.prospectId, d.planningTacheId))) {
    return { ok: false, error: "Ce client ne t'est pas attribué." };
  }
  if (!d.fileUrl && !d.resume?.trim()) {
    return { ok: false, error: "Joins le rapport (PDF) ou écris au moins un point clé." };
  }
  if (d.fileUrl && !isOurFile(d.fileUrl)) {
    return { ok: false, error: "Fichier non reconnu." };
  }

  // La tâche (si fournie) doit concerner ce même client.
  if (d.planningTacheId) {
    const t = await prisma.planningTache.findUnique({
      where: { id: d.planningTacheId },
      select: { ligne: { select: { prospectId: true } }, clientReport: { select: { id: true } } },
    });
    if (!t || t.ligne.prospectId !== d.prospectId) {
      return { ok: false, error: "Tâche introuvable pour ce client." };
    }
    if (t.clientReport) {
      return { ok: false, error: "Un rapport est déjà publié pour cette tâche." };
    }
  }

  const [y, m] = d.mois.split("-").map(Number);
  const periode = new Date(Date.UTC(y, m - 1, 1));

  const report = await prisma.$transaction(async (tx) => {
    const r = await tx.clientReport.create({
      data: {
        prospectId: d.prospectId,
        service: d.service,
        periode,
        titre: d.titre,
        resume: resumePoints(d.resume).join("\n") || null,
        fileUrl: d.fileUrl ?? null,
        fileName: d.fileName ?? null,
        fileSize: d.fileSize ?? null,
        publieParId: user.id,
        planningTacheId: d.planningTacheId ?? null,
      },
    });
    if (d.planningTacheId) {
      await tx.planningTache.update({
        where: { id: d.planningTacheId },
        data: { statut: "FAIT", faitLe: new Date() },
      });
    }
    return r;
  });

  // E-mail au client : seulement s'il a un espace client activé.
  let notified = false;
  if (d.notifier) {
    const acc = await prisma.clientAccount.findUnique({
      where: { prospectId: d.prospectId },
      select: { email: true, isActive: true, passwordHash: true },
    });
    if (acc?.isActive && acc.passwordHash) {
      const service = REPORT_SERVICE_LABEL[d.service as keyof typeof REPORT_SERVICE_LABEL];
      const mois = moisLabel(periode);
      const url = `${appBaseUrl()}/espace-client/rapports`;
      const points = resumePoints(report.resume);
      const res = await sendMail({
        from: PORTAL_FROM,
        fromName: "MakeYourCom",
        to: acc.email,
        subject: `Votre rapport ${service} - ${mois}`,
        html:
          `<p>Bonjour,</p><p>Votre rapport <strong>${escapeHtml(service)}</strong> de ${mois} est disponible dans votre espace client.</p>` +
          (points.length
            ? `<p><strong>En bref :</strong></p><ul>${points.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ul>`
            : "") +
          `<p><a href="${url}">Consulter mon rapport</a></p><p>À bientôt,<br/>L'équipe MakeYourCom</p>`,
        text:
          `Votre rapport ${service} de ${mois} est disponible dans votre espace client : ${url}` +
          (points.length ? `\n\nEn bref :\n- ${points.join("\n- ")}` : ""),
      });
      if (res.ok) {
        notified = true;
        await prisma.clientReport.update({
          where: { id: report.id },
          data: { notifieLe: new Date() },
        });
      }
    }
  }

  revalidatePath(`/prospects/${d.prospectId}`);
  revalidatePath("/dossiers/planning");
  return { ok: true, notified };
}

export async function deleteClientReport(id: string): Promise<Result> {
  const user = await requireUser();
  const r = await prisma.clientReport.findUnique({
    where: { id },
    select: { prospectId: true, fileUrl: true, planningTacheId: true },
  });
  if (!r) return { ok: false, error: "Rapport introuvable." };
  if (!(await canPublish(user, r.prospectId, r.planningTacheId))) {
    return { ok: false, error: "Ce client ne t'est pas attribué." };
  }
  await prisma.clientReport.delete({ where: { id } });
  if (r.fileUrl) await deleteFile(r.fileUrl);
  revalidatePath(`/prospects/${r.prospectId}`);
  return { ok: true };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
