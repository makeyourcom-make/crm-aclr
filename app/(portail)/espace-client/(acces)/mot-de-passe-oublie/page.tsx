import { ResetRequestForm } from "@/components/portal/reset-request-form";

export default function ForgotPage() {
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="text-2xl font-bold">Mot de passe oublié</h1>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">
        Indiquez votre e-mail, nous vous envoyons un lien de réinitialisation.
      </p>
      <ResetRequestForm />
    </div>
  );
}
