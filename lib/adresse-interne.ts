/**
 * Adresses « à étiquette » : contact+mind@makeyourcom.ch est la même boîte que
 * contact@makeyourcom.ch. Elles servent à ouvrir plusieurs comptes (TikTok...)
 * avec une seule boîte : sans ce repli, leurs codes de connexion étaient perdus.
 *
 * Renvoie l'adresse de la boîte, ou null si l'adresse n'a pas d'étiquette.
 */
export function adresseSansEtiquette(adresse: string): string | null {
  const m = adresse.trim().toLowerCase().match(/^([^@+\s]+)\+[^@\s]*@([^@\s]+)$/);
  return m ? `${m[1]}@${m[2]}` : null;
}
