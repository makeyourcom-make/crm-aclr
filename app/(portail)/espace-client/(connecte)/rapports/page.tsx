import { redirect } from "next/navigation";

/** Rubrique retirée le 21.12.2026 : « Mes statistiques » donne tout, mois par mois. */
export default function PortalRapports() {
  redirect("/espace-client/statistiques");
}
