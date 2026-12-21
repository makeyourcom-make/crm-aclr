import { TotpManager } from "@/components/portal/totp-manager";
import { prisma } from "@/lib/db";
import { requirePortalClient } from "@/lib/portal-session";

export default async function SecuritePage() {
  const client = await requirePortalClient();
  const acc = await prisma.clientAccount.findUnique({
    where: { id: client.id },
    select: { totpEnabled: true },
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Ma sécurité</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Double authentification (2FA) — optionnelle, pour protéger davantage
          votre accès.
        </p>
      </div>
      <TotpManager enabled={!!acc?.totpEnabled} readOnly={client.preview} />
    </div>
  );
}
