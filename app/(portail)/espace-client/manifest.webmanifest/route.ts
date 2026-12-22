import type { MetadataRoute } from "next";

export const dynamic = "force-static";

/**
 * L'application du client : la même adresse que le CRM, mais son icône ouvre
 * l'espace client (le manifest de la racine, lui, ouvre le CRM).
 */
export function GET() {
  const manifest: MetadataRoute.Manifest = {
    id: "/espace-client",
    name: "Espace client Make Your Com",
    short_name: "MakeYourCom",
    description: "Vos publications, votre blog, vos statistiques, vos factures et vos demandes.",
    lang: "fr",
    start_url: "/espace-client",
    scope: "/espace-client",
    display: "standalone",
    background_color: "#0E1936",
    theme_color: "#0E1936",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json" } });
}
