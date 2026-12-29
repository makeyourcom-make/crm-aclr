/**
 * Le mail vient-il vraiment d'OpenAI ? L'adresse affichée s'imite facilement (arnaque au faux
 * abonnement reçue le 29.12.2026) : seul compte le contrôle fait par le serveur de réception.
 */
export function estRapportOpenAI(
  expediteur: string,
  entetes: Record<string, string> | Array<{ name: string; value: string }> | undefined,
): boolean {
  if (!/@tm\.openai\.com$/i.test(expediteur.trim())) return false;
  const paires = Array.isArray(entetes) ? entetes.map((e) => [e.name, e.value] as const) : Object.entries(entetes ?? {});
  const controles = paires.filter(([nom]) => nom.toLowerCase() === "authentication-results").map(([, valeur]) => String(valeur));
  // Un seul contrôle, celui d'Amazon : un en-tête ajouté par l'expéditeur ne suffit pas.
  return controles.length === 1 && /^\s*amazonses\.com\s*;/i.test(controles[0]) && /\bdmarc=pass\s+header\.from=tm\.openai\.com\s*(;|$)/i.test(controles[0]);
}
