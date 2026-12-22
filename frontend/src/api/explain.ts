import { apiRequest } from "@/api/axios";
import type { Language } from "@/translations";

export const demo =
  import.meta.env.DEV && import.meta.env.MODE === "mock"
    ? await import("./demo")
    : null;

export type DocumentMaskedData = {
  hidden: boolean;
  entities: string[];
  placeholders: string[];
  count: number;
  redacted_text?: string | null;
};

export type DocumentExplanation = {
  document_type?: string;
  summary: string;
  explanation: string;
  payment_info?: string;
  consequences?: string;
  source_passages: string[];
  action_checklist: string[];
  deadlines: string[];
  amount: string;
  disclaimer: string;
  masked_data?: DocumentMaskedData;
};

export type ExtractedDocumentText = {
  text: string;
};

export type DocumentQuestionHistoryItem = {
  question: string;
  answer: string;
};

export type DocumentQuestionAnswer = {
  answer: string;
  found_in_letter: boolean;
  source_passages: string[];
};

export function explainLetter(text: string, language?: Language) {
  if (demo) return Promise.resolve(demo.explanations[language ?? "pl"]);
  return apiRequest<DocumentExplanation>("POST", "/explain", { text, language });
}

export function explainFile(file: File, language?: Language) {
  if (demo) return Promise.resolve(demo.explanations[language ?? "pl"]);
  const body = new FormData();
  body.append("file", file);
  if (language) body.append("language", language);
  return apiRequest<DocumentExplanation>("POST", "/explain/file", body);
}

export function extractDocumentText(file: File) {
  if (demo) return demo.notice.text().then((text) => ({ text }));
  const body = new FormData();
  body.append("file", file);
  return apiRequest<ExtractedDocumentText>(
    "POST",
    "/documents/extract-text",
    body,
  );
}

export function askAboutText(
  text: string,
  question: string,
  language: Language = "pl",
  history: DocumentQuestionHistoryItem[] = [],
) {
  if (demo) return Promise.resolve(demo.answer(language));
  return apiRequest<DocumentQuestionAnswer>("POST", "/ask", {
    text,
    question,
    language,
    history,
  });
}

export function askAboutFiles(
  files: File[],
  question: string,
  language: Language = "pl",
  history: DocumentQuestionHistoryItem[] = [],
) {
  if (demo) return Promise.resolve(demo.answer(language));
  const body = new FormData();
  for (const file of files) body.append("files", file);
  body.append("question", question);
  body.append("language", language);
  if (history.length > 0) {
    body.append("history", JSON.stringify(history));
  }
  return apiRequest<DocumentQuestionAnswer>("POST", "/ask/file", body);
}
