import { describe, expect, it } from "vitest";
import { catalogues } from "../src/i18n/catalogues";

describe("UI catalogues", () => {
  it("English and pt-BR define exactly the same keys", () => {
    expect(Object.keys(catalogues["pt-BR"]).sort()).toEqual(Object.keys(catalogues.en).sort());
  });

  it("have no empty strings", () => {
    for (const catalogue of Object.values(catalogues)) {
      for (const [key, text] of Object.entries(catalogue)) {
        expect(text.trim(), key).not.toBe("");
      }
    }
  });
});
