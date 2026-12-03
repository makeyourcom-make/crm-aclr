/**
 * Contexte « cron » (serveur uniquement).
 *
 * Problème : certaines fonctions lourdes (génération/envoi de factures en lot)
 * vivent dans des fichiers `"use server"` et sont donc, par construction Next,
 * enregistrées comme Server Actions appelables en POST. Elles ne doivent JAMAIS
 * être déclenchées par un commercial depuis l'app — seulement par le cron
 * nocturne (authentifié par CRON_SECRET), ou à la rigueur par un admin.
 *
 * On ne peut pas simplement y mettre `requireAdmin()` : le cron les appelle en
 * import direct serveur, sans session → ça casserait le cron. Et on ne peut pas
 * se fier à un argument-drapeau : les arguments d'une Server Action sont fournis
 * par le client (donc falsifiables).
 *
 * Solution : un AsyncLocalStorage posé UNIQUEMENT par la route cron (après la
 * vérif CRON_SECRET). Le client ne peut pas entrer dans ce contexte. Les
 * fonctions testent `isCronContext()` ; hors contexte cron, elles exigent un
 * admin.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage<true>();

/** Exécute `fn` dans le contexte cron (réservé aux routes /api/cron/*). */
export function runInCronContext<T>(fn: () => Promise<T>): Promise<T> {
  return storage.run(true, fn);
}

/** Vrai si l'on exécute à l'intérieur d'un `runInCronContext`. */
export function isCronContext(): boolean {
  return storage.getStore() === true;
}
