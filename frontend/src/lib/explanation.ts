import type {
  DocumentExplanation,
  DocumentMaskedData,
  DocumentQuestionAnswer,
} from "@/api/explain";

const MISSING_VALUE_PATTERNS = new Set([
  // Polish
  "brak",
  "nie ma w piśmie",
  "brak w piśmie",
  "brak informacji",
  "brak informacji w piśmie",
  "brak danych",
  "brak danych w piśmie",
  "brak terminu",
  "brak terminów",
  "brak terminu w piśmie",
  "brak terminów w piśmie",
  "brak kwoty",
  "brak kwoty w piśmie",
  "brak podsumowania",
  "brak podsumowania w piśmie",
  "brak wymaganych działań",
  "nie dotyczy",
  "nie podano",
  "nie wskazano",
  "nie określono",
  "brak działań",
  "brak koniecznych działań",
  // English
  "missing in the letter",
  "not in the letter",
  "not mentioned in the letter",
  "not specified in the letter",
  "no deadline",
  "no deadlines",
  "no deadline in the letter",
  "no deadlines in the letter",
  "no amount",
  "no amount in the letter",
  "no action",
  "no actions",
  "no action required",
  "no actions required",
  "none",
  "n/a",
  // Ukrainian
  "немає в листі",
  "відсутнє в листі",
  "не вказано в листі",
  "не зазначено в листі",
  "немає терміну",
  "немає терміну в листі",
  "немає суми",
  "немає суми в листі",
  "немає дій",
  "немає необхідних дій",
  "дій не потрібно",
]);

function normalizeForSentinelCheck(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[.!;:]+$/g, "")
    .replace(/\s+/g, " ");
}

export function isMissingLetterValue(value: string | null | undefined) {
  if (!value) return true;
  const normalized = normalizeForSentinelCheck(value);
  return normalized.length === 0 || MISSING_VALUE_PATTERNS.has(normalized);
}

export type NormalizedKeyFacts = {
  deadlines: string[];
  amount: string | null;
  summary: string | null;
};

export function extractKeyFacts(
  explanation: Pick<DocumentExplanation, "deadlines" | "amount" | "summary">,
): NormalizedKeyFacts {
  const deadlines = (explanation.deadlines ?? [])
    .map((item) => item.trim())
    .filter((item) => !isMissingLetterValue(item));

  const amount = isMissingLetterValue(explanation.amount)
    ? null
    : explanation.amount.trim();

  const summary = isMissingLetterValue(explanation.summary)
    ? null
    : explanation.summary.trim();

  return { deadlines, amount, summary };
}

export function extractActionSteps(
  actionChecklist: string[] | null | undefined,
): string[] {
  return (actionChecklist ?? [])
    .map((step) => step.trim())
    .filter((step) => !isMissingLetterValue(step));
}

export function normalizeConsequences(
  consequences: string | null | undefined,
  missingFallback: string,
): string {
  return isMissingLetterValue(consequences)
    ? missingFallback
    : (consequences?.trim() ?? missingFallback);
}

export type NormalizedQuestionAnswer = {
  answer: string;
  foundInLetter: boolean;
  sourcePassages: string[];
};

export function normalizeQuestionAnswer(
  response: DocumentQuestionAnswer,
  notInLetterFallback: string,
): NormalizedQuestionAnswer {
  const trimmedAnswer = response.answer?.trim() ?? "";

  if (isMissingLetterValue(trimmedAnswer)) {
    return {
      answer: notInLetterFallback,
      foundInLetter: false,
      sourcePassages: [],
    };
  }

  if (!response.found_in_letter) {
    return {
      answer: trimmedAnswer,
      foundInLetter: false,
      sourcePassages: [],
    };
  }

  return {
    answer: trimmedAnswer,
    foundInLetter: true,
    sourcePassages: (response.source_passages ?? [])
      .map((item) => item.trim())
      .filter(Boolean),
  };
}

export type NormalizedMaskedData = {
  hidden: true;
  entities: string[];
  placeholders: string[];
  count: number;
  redactedText: string | null;
};

export function extractMaskedDataInfo(
  maskedData: DocumentMaskedData | null | undefined,
): NormalizedMaskedData | null {
  if (!maskedData || maskedData.hidden !== true) return null;

  const entities = Array.from(
    new Set(
      (maskedData.entities ?? []).map((item) => item.trim()).filter(Boolean),
    ),
  );
  const placeholders = Array.from(
    new Set(
      (maskedData.placeholders ?? [])
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
  const count =
    typeof maskedData.count === "number" && Number.isFinite(maskedData.count)
      ? Math.max(0, Math.floor(maskedData.count))
      : 0;

  if (count === 0 && entities.length === 0 && placeholders.length === 0) {
    return null;
  }

  const redactedText =
    typeof maskedData.redacted_text === "string" &&
    maskedData.redacted_text.trim().length > 0
      ? maskedData.redacted_text
      : null;

  return {
    hidden: true,
    entities,
    placeholders,
    count: count > 0 ? count : Math.max(entities.length, placeholders.length),
    redactedText,
  };
}

export type RedactedTextSegment = {
  text: string;
  isPlaceholder: boolean;
};

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function splitTextByPlaceholders(
  text: string,
  placeholders: string[],
): RedactedTextSegment[] {
  if (!text) return [];
  const uniquePlaceholders = Array.from(
    new Set(placeholders.map((item) => item.trim()).filter(Boolean)),
  ).sort((a, b) => b.length - a.length);

  if (uniquePlaceholders.length === 0) {
    return [{ text, isPlaceholder: false }];
  }

  const pattern = new RegExp(
    `(${uniquePlaceholders.map(escapeRegExp).join("|")})`,
    "g",
  );
  const placeholderSet = new Set(uniquePlaceholders);

  return text
    .split(pattern)
    .filter((part) => part.length > 0)
    .map((part) => ({
      text: part,
      isPlaceholder: placeholderSet.has(part),
    }));
}
