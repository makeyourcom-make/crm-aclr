import { describe, expect, it } from "vitest";

import { estRapportOpenAI } from "../chatgpt-expediteur";

const bon = "amazonses.com; spf=pass (spfCheck: ok) client-ip=1.2.3.4; dkim=pass header.i=@tm.openai.com; dmarc=pass header.from=tm.openai.com;";

describe("estRapportOpenAI", () => {
  it("accepte un vrai mail d'OpenAI, quelle que soit la forme des en-têtes", () => {
    expect(estRapportOpenAI("noreply@tm.openai.com", { "Authentication-Results": bon })).toBe(true);
    expect(estRapportOpenAI("noreply@tm.openai.com", [{ name: "authentication-results", value: bon }])).toBe(true);
  });
  it("refuse une imitation", () => {
    expect(estRapportOpenAI("noreply@tm.openai.com", undefined)).toBe(false);
    expect(estRapportOpenAI("noreply@tm.openai.com", { "authentication-results": bon.replace("dmarc=pass", "dmarc=fail") })).toBe(false);
    expect(estRapportOpenAI("noreply@tm.openai.com", { "authentication-results": bon.replace("header.from=tm.openai.com", "header.from=tm.openai.com.pirate.ch") })).toBe(false);
    expect(estRapportOpenAI("noreply@tm.openai.com", [{ name: "authentication-results", value: "amazonses.com; dmarc=fail" }, { name: "Authentication-Results", value: bon }])).toBe(false);
    expect(estRapportOpenAI("noreply@tm.openai.com.pirate.ch", { "authentication-results": bon })).toBe(false);
  });
});
