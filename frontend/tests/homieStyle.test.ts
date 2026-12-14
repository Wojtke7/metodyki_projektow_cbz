import { describe, expect, test } from "bun:test";

import {
  styleAnswerAsHomie,
  styleExplanationAsHomie,
} from "../src/lib/homieStyle";

describe("client-side homie style", () => {
  const sampleExplanation = {
    summary: "Urząd prosi o wpłatę podatku.",
    explanation: "Musisz zapłacić 1200 zł na konto urzędu.",
    amount: "1200 zł",
    deadlines: ["30.11.2026"],
    action_checklist: ["Wpłać 1200 zł do 30.11.2026."],
    source_passages: ["wzywamy do zapłaty 1200 zł do dnia 30.11.2026"],
    disclaimer: "Informacja pomocnicza.",
  };

  test("adds Polish GTA SA / homie phrases while preserving exact dates, amounts, and verbatim quotes", () => {
    const styled = styleExplanationAsHomie(sampleExplanation, "pl", 0);
    expect(styled.summary).toContain("Ah shit, here we go again");
    expect(styled.summary).toContain("Urząd prosi o wpłatę podatku.");
    expect(styled.explanation).toContain("1200 zł");
    expect(styled.explanation).toContain("Ogarniesz to na miękko, szefie");
    expect(styled.explanation).toContain("Grove Street!");
    expect(styled.amount).toBe("1200 zł");
    expect(styled.deadlines).toEqual(["30.11.2026"]);
    expect(styled.source_passages).toEqual([
      "wzywamy do zapłaty 1200 zł do dnia 30.11.2026",
    ]);
  });

  test("supports English GTA San Andreas / Grove Street phrases", () => {
    const styled = styleExplanationAsHomie(
      {
        ...sampleExplanation,
        summary: "Tax office asks for a payment.",
        explanation: "You must pay 1200 PLN.",
      },
      "en",
      0,
    );
    expect(styled.summary).toContain("What's crackin', homie?");
    expect(styled.explanation).toContain("You got this, king.");
    expect(styled.explanation).toContain("Grove Street!");
  });

  test("rotates chat Q&A responses across turns for both found and missing cases", () => {
    const turn0 = styleAnswerAsHomie("Masz zapłacić 1200 zł.", true, "pl", 0);
    const turn1 = styleAnswerAsHomie("Termin to 30.11.2026.", true, "pl", 1);
    expect(turn0).toContain("Co tam, ziomuś?");
    expect(turn0).toContain("Masz zapłacić 1200 zł.");
    expect(turn1).toContain("Grove Street melduje!");
    expect(turn1).not.toBe(turn0);

    const missing0 = styleAnswerAsHomie("Not in the letter", false, "en", 0);
    const missing1 = styleAnswerAsHomie("Not in the letter", false, "en", 1);
    expect(missing0).toContain("You picked the wrong letter, fool!");
    expect(missing1).toContain("Ah shit, here we go again");
  });
});
