import { PasswordForm } from "@/components/portal/password-form";

export default async function ResetPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="text-2xl font-bold">Nouveau mot de passe</h1>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">
        Choisissez un nouveau mot de passe pour votre espace client.
      </p>
      <PasswordForm token={token} kind="reset" />
    </div>
  );
}
