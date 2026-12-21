import { Toaster } from "@/components/ui/sonner";

/** Lien de validation sans compte (/p/[jeton], recopié du Planner) : le CRM n'a pas de messages « toast » hors de son menu. */
export default function LayoutLien({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Toaster richColors position="top-right" />
    </>
  );
}
