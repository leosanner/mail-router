import { describe, expect, it } from "vitest";
import { resolveLanguage } from "../shared/language";

describe("resolveLanguage", () => {
  it("uses the Owner's stored preference when there is one", () => {
    expect(resolveLanguage({ stored: "pt-BR", remembered: "en", browser: ["en-US"] })).toBe("pt-BR");
  });

  it("falls back to the choice remembered on this device", () => {
    expect(resolveLanguage({ stored: null, remembered: "pt-BR", browser: ["en-US"] })).toBe("pt-BR");
  });

  it.each([
    [["pt-BR"], "pt-BR"],
    [["pt"], "pt-BR"],
    [["PT-br", "en"], "pt-BR"],
    [["en-US", "pt-BR"], "en"],
    [["fr-FR"], "en"],
    [[], "en"],
  ])("follows the browser's first language %j → %s", (browser, expected) => {
    expect(resolveLanguage({ stored: null, remembered: null, browser })).toBe(expected);
  });

  it("ignores stored or remembered values that are not supported languages", () => {
    expect(resolveLanguage({ stored: "de", remembered: "xx", browser: ["pt-BR"] })).toBe("pt-BR");
  });
});
