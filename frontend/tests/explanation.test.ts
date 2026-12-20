import { describe, expect, test } from "bun:test";

import {
  extractActionSteps,
  extractKeyFacts,
  extractMaskedDataInfo,
  isMissingLetterValue,
  normalizeConsequences,
  normalizeQuestionAnswer,
  splitTextByPlaceholders,
} from "../src/lib/explanation";
import i18n from "../src/translations";

describe("key facts extraction", () => {
  test("normalizes checklist steps and omits the no-action placeholder", () => {
    expect(
      extractActionSteps([
        "  Zapłać wskazaną kwotę. ",
        "Brak wymaganych działań",
        " ",
        "Zachowaj potwierdzenie.",
      ]),
    ).toEqual(["Zapłać wskazaną kwotę.", "Zachowaj potwierdzenie."]);
  });

  test("extracts trimmed deadlines, amount, and summary when present", () => {
    expect(
      extractKeyFacts({
        deadlines: ["  30.11.2026  ", "7 dni od doręczenia"],
        amount: " 1 308,00 zł ",
        summary: " Urząd Skarbowy wzywa do zapłaty zaległości. ",
      }),
    ).toEqual({
      deadlines: ["30.11.2026", "7 dni od doręczenia"],
      amount: "1 308,00 zł",
      summary: "Urząd Skarbowy wzywa do zapłaty zaległości.",
    });
  });

  test("treats empty values and Polish, English, and Ukrainian missing sentinels as missing", () => {
    expect(
      extractKeyFacts({
        deadlines: ["Brak terminu w piśmie.", "   ", "Missing in the letter"],
        amount: "Brak kwoty w piśmie",
        summary: "Brak informacji w piśmie.",
      }),
    ).toEqual({
      deadlines: [],
      amount: null,
      summary: null,
    });

    expect(isMissingLetterValue("Немає в листі")).toBe(true);
    expect(isMissingLetterValue("No amount in the letter.")).toBe(true);
    expect(isMissingLetterValue("")).toBe(true);
    expect(isMissingLetterValue(null)).toBe(true);
  });

  test("preserves real values even when they contain words like brak", () => {
    expect(
      extractKeyFacts({
        deadlines: [
          "Brak terminu w piśmie",
          "Brak wpłaty do 20.11.2026 oznacza odsetki",
        ],
        amount: "0 zł",
        summary: "Pismo dotyczy braku potwierdzenia wpłaty.",
      }),
    ).toEqual({
      deadlines: ["Brak wpłaty do 20.11.2026 oznacza odsetki"],
      amount: "0 zł",
      summary: "Pismo dotyczy braku potwierdzenia wpłaty.",
    });
  });

  test("filters no-action sentinels from action checklist", () => {
    expect(
      extractActionSteps([
        "Brak wymaganych działań.",
        "  ",
        "No action required",
        "Немає необхідних дій",
      ]),
    ).toEqual([]);
    expect(
      extractActionSteps([
        "  Zapłać zaległość do 30.11.2026. ",
        "Brak wymaganych działań",
      ]),
    ).toEqual(["Zapłać zaległość do 30.11.2026."]);
  });
});

describe("consequence disclosure value", () => {
  test("shows consequences explicitly stated in the letter", () => {
    expect(
      normalizeConsequences(
        "Jeśli nie zapłacisz, urząd naliczy odsetki.",
        "Brak informacji w piśmie",
      ),
    ).toBe("Jeśli nie zapłacisz, urząd naliczy odsetki.");
  });

  test("shows a localized fallback when the letter states no consequences", () => {
    expect(
      normalizeConsequences(
        "Brak informacji w piśmie",
        "Brak informacji w piśmie",
      ),
    ).toBe("Brak informacji w piśmie");
    expect(normalizeConsequences(undefined, "Missing in the letter")).toBe(
      "Missing in the letter",
    );
  });
});

describe("key facts and disclaimer translations", () => {
  test("provides localized key facts labels, missing fallback, and disclaimer in PL, EN, and UK", async () => {
    if (!i18n.isInitialized) await i18n.init();

    const keys = [
      "explain.keyFacts",
      "explain.stepByStepAction",
      "explain.stepByStep",
      "explain.stepProgress",
      "explain.back",
      "explain.next",
      "explain.summary",
      "explain.deadline",
      "explain.downloadReminder",
      "explain.downloadReminderFor",
      "explain.reminderHeading",
      "explain.reminderAlertBefore",
      "explain.reminderDownloaded",
      "explain.reminderActionCount",
      "explain.amount",
      "explain.showConsequences",
      "explain.hideConsequences",
      "explain.consequencesTitle",
      "explain.consequencesMissing",
      "explain.missingInLetter",
      "explain.notInLetter",
      "explain.qaTitle",
      "explain.asking",
      "explain.startListening",
      "explain.stopListening",
      "explain.listening",
      "explain.audioNotSaved",
      "explain.speechError",
      "explain.speechPermissionDenied",
      "explain.speechNoMicrophone",
      "explain.speechNetworkError",
      "explain.speechNoSpeech",
      "explain.answerSource",
      "explain.disclaimerTitle",
      "explain.disclaimer",
      "errors.askFailed",
      "document.previewAction",
      "document.openPreview",
      "preview.heading",
      "preview.tabOriginal",
      "preview.tabRedacted",
      "privacy.bannerLabel",
      "privacy.title",
      "privacy.description",
      "privacy.viewRedacted",
      "privacy.redactedPreviewTitle",
      "privacy.redactedPreviewDescription",
      "privacy.entities.PESEL",
      "privacy.entities.NIP",
      "privacy.entities.REGON",
      "privacy.entities.PERSON",
      "privacy.entities.ADDRESS",
      "privacy.entities.ID_CARD",
      "privacy.entities.PASSPORT",
      "privacy.entities.CREDIT_CARD",
      "privacy.entities.IP_ADDRESS",
      "privacy.entities.MAC_ADDRESS",
      "privacy.entities.CRYPTO",
    ] as const;

    try {
      for (const language of ["pl", "en", "uk"] as const) {
        await i18n.changeLanguage(language);
        for (const key of keys) {
          const translated = i18n.t(key);
          expect(translated).not.toBe(key);
          expect(translated.trim().length).toBeGreaterThan(0);
        }
      }

      await i18n.changeLanguage("pl");
      expect(i18n.t("explain.consequencesMissing")).toBe(
        "Brak informacji w piśmie",
      );
      expect(i18n.t("explain.missingInLetter")).toBe("Brak w piśmie");
      expect(i18n.t("explain.notInLetter")).toBe("Nie ma w piśmie");
      await i18n.changeLanguage("en");
      expect(i18n.t("explain.consequencesMissing")).toBe("Missing in the letter");
      expect(i18n.t("explain.missingInLetter")).toBe("Missing in the letter");
      expect(i18n.t("explain.notInLetter")).toBe("Not in the letter");
      await i18n.changeLanguage("uk");
      expect(i18n.t("explain.consequencesMissing")).toBe("Немає інформації в листі");
      expect(i18n.t("explain.missingInLetter")).toBe("Немає в листі");
      expect(i18n.t("explain.notInLetter")).toBe("Немає в листі");
    } finally {
      await i18n.changeLanguage("pl");
    }
  });
});

describe("letter Q&A normalization", () => {
  test("returns trimmed answer and passages when answer is found", () => {
    expect(
      normalizeQuestionAnswer(
        {
          answer: "  Masz zapłacić 1200 zł.  ",
          found_in_letter: true,
          source_passages: ["  wzywamy do zapłaty 1200 zł ", ""],
        },
        "Nie ma w piśmie",
      ),
    ).toEqual({
      answer: "Masz zapłacić 1200 zł.",
      foundInLetter: true,
      sourcePassages: ["wzywamy do zapłaty 1200 zł"],
    });
  });

  test("falls back to localized 'not in the letter' message when not found and answer is bare sentinel", () => {
    expect(
      normalizeQuestionAnswer(
        {
          answer: "Nie ma w piśmie.",
          found_in_letter: false,
          source_passages: ["ignored"],
        },
        "Not in the letter",
      ),
    ).toEqual({
      answer: "Not in the letter",
      foundInLetter: false,
      sourcePassages: [],
    });
  });

  test("preserves helpful general guidance when answer is not in the letter", () => {
    expect(
      normalizeQuestionAnswer(
        {
          answer:
            "  W tym piśmie nie ma informacji o ratach. Ogólnie możesz zapytać urząd o rozłożenie na raty.  ",
          found_in_letter: false,
          source_passages: ["ignored"],
        },
        "Nie ma w piśmie",
      ),
    ).toEqual({
      answer:
        "W tym piśmie nie ma informacji o ratach. Ogólnie możesz zapytać urząd o rozłożenie na raty.",
      foundInLetter: false,
      sourcePassages: [],
    });
  });
});

describe("masked personal data notice", () => {
  test("returns null when nothing was hidden so the notice is not shown", () => {
    expect(extractMaskedDataInfo(undefined)).toBeNull();
    expect(extractMaskedDataInfo(null)).toBeNull();
    expect(
      extractMaskedDataInfo({
        hidden: false,
        entities: [],
        placeholders: [],
        count: 0,
        redacted_text: null,
      }),
    ).toBeNull();
    expect(
      extractMaskedDataInfo({
        hidden: true,
        entities: [],
        placeholders: [],
        count: 0,
        redacted_text: "No placeholders here",
      }),
    ).toBeNull();
  });

  test("returns normalized masking details only when personal data was really hidden", () => {
    expect(
      extractMaskedDataInfo({
        hidden: true,
        entities: ["PESEL", "NIP", "PESEL"],
        placeholders: ["[PESEL]", "[NIP]", "[PESEL]"],
        count: 2,
        redacted_text:
          "PESEL: [PESEL], NIP: [NIP], konto: PL 00 1010 0055 2222 0000 8501 0100",
      }),
    ).toEqual({
      hidden: true,
      entities: ["PESEL", "NIP"],
      placeholders: ["[PESEL]", "[NIP]"],
      count: 2,
      redactedText:
        "PESEL: [PESEL], NIP: [NIP], konto: PL 00 1010 0055 2222 0000 8501 0100",
    });
  });

  test("splits redacted text into plain and highlighted placeholder segments", () => {
    const text =
      "Adresat: PESEL: [PESEL], dowód [ID CARD], rachunek PL 00 1010 0055 2222 0000 8501 0100.";
    expect(splitTextByPlaceholders(text, ["[PESEL]", "[ID CARD]"])).toEqual([
      { text: "Adresat: PESEL: ", isPlaceholder: false },
      { text: "[PESEL]", isPlaceholder: true },
      { text: ", dowód ", isPlaceholder: false },
      { text: "[ID CARD]", isPlaceholder: true },
      {
        text: ", rachunek PL 00 1010 0055 2222 0000 8501 0100.",
        isPlaceholder: false,
      },
    ]);
  });
});
