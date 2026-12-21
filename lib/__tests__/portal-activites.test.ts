import { describe, expect, it } from "vitest";

import { etatActivite, gestePrevu, incidentPourClient, signatureClient, type ActiviteBrute } from "../portal-activites-vue";
import { texteAvis } from "../../planner/lib/activites/regles";

const base: ActiviteBrute = {
  type: "COMMENTAIRE", aAimer: false, aimeLe: null, reponse: null, reponduLe: null,
  aSuivre: false, suiviLe: null, incident: null, classeeLe: null,
};
const le = "2026-12-21T08:00:00.000Z";

describe("Mon activité", () => {
  it("commentaire : question, prévu, manqué, ignoré, fait", () => {
    expect(etatActivite(base, true)).toBe("question");
    expect(etatActivite({ ...base, reponse: "Merci" }, true)).toBe("attente");
    expect(etatActivite({ ...base, reponse: "Merci", incident: "x" }, true)).toBe("incident");
    expect(etatActivite({ ...base, classeeLe: le }, true)).toBe("ignoree");
    expect(etatActivite({ ...base, reponse: "Merci", reponduLe: le, classeeLe: le }, true)).toBe("faite");
  });
  it("un commentaire seulement aimé peut encore recevoir une réponse", () => {
    expect(gestePrevu({ ...base, aAimer: true })).toBe(true);
    expect(etatActivite({ ...base, aAimer: true, aimeLe: le }, true)).toBe("question");
  });
  it("abonné : pas de question là où le réseau ne permet pas de suivre", () => {
    const abonne = { ...base, type: "ABONNE" as const };
    expect(etatActivite(abonne, true)).toBe("question");
    expect(etatActivite(abonne, false)).toBe("info");
    expect(etatActivite({ ...abonne, aSuivre: true }, true)).toBe("attente");
    expect(etatActivite({ ...abonne, suiviLe: le }, true)).toBe("faite");
  });
  it("aucun message technique n'arrive chez le client", () => {
    for (const i of ["Geste interrompu : locator.click: Timeout 8000ms exceeded.", "L'abonnement en retour posé par le Planner n'apparaît pas sur le réseau"]) {
      expect(incidentPourClient(i).texte).not.toMatch(/locator|Planner|Timeout/);
    }
    expect(incidentPourClient("Abonné introuvable dans les notifications récentes (trop ancien).").reessayer).toBe(false);
    expect(incidentPourClient("La réponse a peut-être été publiée : regarde l'avis").texte).toMatch(/peut-être déjà en ligne/);
  });
  it("le geste est signé « client »", () => {
    expect(signatureClient("  Anne   Test ")).toBe("Anne Test (client)");
    expect(signatureClient(null)).toBe("Espace client (client)");
  });
  it("un avis Google sans commentaire n'affiche pas une mention du profil", () => {
    for (const t of ["Local Guide • 12 avis • 1 204 photos", "1 avis • 3 photos", "7\u00a0avis", "Local Guide • 7\u00a0avis • 0\u00a0photo", "1\u00a0personne, 3\u20114\u00a0personnes", "Visité en décembre", "Visité en août 2025", "1 personne, 2 personnes, 3–4 personnes", "Peu élevé (on peut discuter facilement)"]) {
      expect(texteAvis(t), t).toBeNull();
    }
    for (const t of ["Visité en famille, un régal", "Très bon accueil", "Ponctualité, Propreté, Qualité", "5 personnes ravies !"]) {
      expect(texteAvis(t), t).toBe(t);
    }
  });
});
