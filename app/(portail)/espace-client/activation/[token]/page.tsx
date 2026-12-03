import { PasswordForm } from "@/components/portal/password-form";

export default async function ActivationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="text-2xl font-bold">Activer votre espace client</h1>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">
        Choisissez votre mot de passe pour accéder à votre espace.
      </p>
      <PasswordForm token={token} kind="activate" />
    </div>
  );
}
