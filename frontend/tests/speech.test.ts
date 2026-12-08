import { afterEach, describe, expect, test } from "bun:test";

import {
  buildExplanationSpeechText,
  isReadAloudSupported,
  speechLocaleForLanguage,
  splitSpeechChunks,
} from "../src/lib/speech";

describe("read aloud speech helpers", () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

  afterEach(() => {
    if (originalWindow)
      Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  });

  test("reports unsupported when browser has no speechSynthesis", () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {},
    });
    expect(isReadAloudSupported()).toBe(false);
  });

  test("reports supported when speechSynthesis and SpeechSynthesisUtterance exist", () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        speechSynthesis: { speak: () => {}, cancel: () => {} },
        SpeechSynthesisUtterance: class {},
      },
    });
    expect(isReadAloudSupported()).toBe(true);
  });

  test("maps app languages to speech synthesis locales", () => {
    expect(speechLocaleForLanguage("pl")).toBe("pl-PL");
    expect(speechLocaleForLanguage("en")).toBe("en-US");
    expect(speechLocaleForLanguage("uk")).toBe("uk-UA");
    expect(speechLocaleForLanguage(undefined)).toBe("pl-PL");
  });

  test("splits long text cleanly into sentence chunks", () => {
    const longText =
      "First short sentence. Second sentence with more detail about the letter. Third sentence explaining the exact deadline and amount to pay.";
    const chunks = splitSpeechChunks(longText, 75);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 75)).toBe(true);
    expect(chunks.join(" ")).toBe(longText);
  });

  test("builds structured speech script skipping missing placeholders", () => {
    const script = buildExplanationSpeechText(
      {
        summary: "Urząd prosi o wpłatę.",
        explanation: "Masz zapłacić zaległy podatek.",
        amount: "1200 zł",
        deadlines: ["30.11.2026"],
        action_checklist: ["Wpłać 1200 zł na konto."],
        source_passages: [],
        disclaimer: "",
      },
      {
        summary: "Podsumowanie",
        explanation: "Proste wyjaśnienie",
        actions: "Co zrobić",
        deadlines: "Terminy",
        amount: "Kwota",
      },
    );

    expect(script).toContain("Podsumowanie. Urząd prosi o wpłatę.");
    expect(script).toContain("Proste wyjaśnienie. Masz zapłacić zaległy podatek.");
    expect(script).toContain("Kwota: 1200 zł.");
    expect(script).toContain("Terminy: 30.11.2026.");
    expect(script).toContain("Co zrobić: 1. Wpłać 1200 zł na konto.");
  });
});
