"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { renvoyerCopies } from "@/components/emails/use-brouillon-auto";

/**
 * Monté dans le cadre du CRM : à l'affichage et au retour du réseau, renvoie ce
 * qui a été écrit dans un mail et que le serveur n'a pas confirmé.
 */
export function BrouillonsEnAttente({ userId }: { userId: string }) {
  const router = useRouter();
  useEffect(() => {
    const renvoyer = () =>
      void renvoyerCopies(userId).then((n) => {
        if (n > 0) router.refresh();
      });
    renvoyer();
    window.addEventListener("online", renvoyer);
    return () => window.removeEventListener("online", renvoyer);
  }, [userId, router]);
  return null;
}
