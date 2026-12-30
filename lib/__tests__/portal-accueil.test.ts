import { describe, expect, it } from "vitest";

import type { MarqueEspace, PublicationEspace } from "../planner-espace";
import { aRepondre, aValider, aVenir } from "../portal-accueil";
import type { PlanningBlog } from "../portal-blog";

const pub = (id: string, date: string | null, plus: Partial<PublicationEspace> = {}): PublicationEspace => ({
  id, marqueId: "m", texte: `Texte ${id}\nsuite`, dateProgrammee: date, fuseau: "Europe/Zurich", statut: "PROGRAMME", validation: "APPROUVEE",
  valideeParNom: null, publieLe: null, accordAutoLe: null, retour: null, medias: [], commentaires: [],
  reseaux: [{ reseau: "INSTAGRAM", compte: "a", format: "POST", texte: null, urlPublique: null }], ...plus,
});
const marque = (id: string, plus: Partial<MarqueEspace>): MarqueEspace => ({
  id, nom: `Marque ${id}`, couleur: "#000", logoUrl: null, validationRequise: false, validationTaciteHeures: null, accesCoupe: false, aValider: [], programmees: [], publiees: [], ...plus,
});
const planning: PlanningBlog = {
  marqueId: "m", marque: "Marque m", annees: "2027",
  lignes: [
    { id: "l1", date: "2027-01-01", titre: "Article programmé", etat: "programme", articleId: "art", adresse: null },
    { id: "l2", date: "2027-01-05", titre: "Article à venir", etat: "a_venir", articleId: null, adresse: null },
    { id: "l3", date: "2027-02-01", titre: "", etat: "a_definir", articleId: null, adresse: null },
    { id: "l0", date: "2026-12-01", titre: "Passé", etat: "a_venir", articleId: null, adresse: null },
  ],
};
const maintenant = new Date("2026-12-28T16:00:00Z");

describe("Accueil de l'espace client", () => {
  it("mêle publications et articles, dans l'ordre, sans doublon ni passé", () => {
    const article = pub("art", "2027-01-01T08:00:00.000Z", { reseaux: [{ reseau: "SITE_WEB", compte: "s", format: "ARTICLE", texte: null, urlPublique: null }] });
    const l = aVenir([marque("m", { programmees: [pub("b", "2027-01-09T16:00:00.000Z"), article, pub("vieux", "2026-12-20T16:00:00.000Z")] })], [planning], maintenant);
    expect(l.map((x) => x.id)).toEqual(["art", "l2", "b"]);
    expect(l[0]).toMatchObject({ href: "/espace-client/blog/art", detail: "Article de blog", titre: "Article programmé" });
    expect(l[1]).toMatchObject({ quand: "Mardi 5 janvier", href: "/espace-client/blog" });
    expect(l[2]).toMatchObject({ quand: "Samedi 9 janvier à 17h00", detail: "Instagram" });
  });
  it("met à part ce qui attend une réponse du client", () => {
    const l = aRepondre([marque("m", { programmees: [pub("a", "2027-01-09T16:00:00.000Z"), pub("b", "2027-01-10T16:00:00.000Z", { attendReponse: true, retour: "en_cours" })] })]);
    expect(l).toMatchObject([{ id: "b", note: "Votre réponse est attendue" }]);
  });
  it("nomme l'entité quand il y en a plusieurs, le plus pressé d'abord", () => {
    const l = aValider([marque("m", { aValider: [pub("tard", "2027-01-09T16:00:00.000Z"), pub("sans", null)] }), marque("n", { aValider: [pub("tot", "2026-12-30T16:00:00.000Z", { texte: "", retour: "en_cours" })] })], []);
    expect(l.map((x) => x.id)).toEqual(["tot", "tard", "sans"]);
    expect(l[0]).toMatchObject({ titre: "Publication", detail: "Marque n · Instagram", note: "Correction en cours", href: "/espace-client/publications?onglet=a-valider&marque=m" });
    expect(l[2].quand).toBe("Date à définir");
  });
});
