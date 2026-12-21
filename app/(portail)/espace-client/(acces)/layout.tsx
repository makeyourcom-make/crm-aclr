import type { ReactNode } from "react";

/** Connexion, activation, mot de passe : une page simple, sans menu. */
export default function LayoutAcces({ children }: { children: ReactNode }) {
  return <main className="mx-auto w-full max-w-3xl px-4 py-10">{children}</main>;
}
