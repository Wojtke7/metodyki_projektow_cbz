import { apiRequest } from "@/api/axios";
import type { Language } from "@/translations";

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
};

export type DocumentQuestionAnswer = {
  answer: string;
  found_in_letter: boolean;
  source_passages: string[];
};

export function explainLetter(text: string, language?: Language) {
  return apiRequest<DocumentExplanation>("POST", "/explain", { text, language });
}

export function explainFile(file: File, language?: Language) {
  const body = new FormData();
  body.append("file", file);
  if (language) body.append("language", language);
  return apiRequest<DocumentExplanation>("POST", "/explain/file", body);
}

export function askAboutText(
  text: string,
  question: string,
  language: Language = "pl",
) {
  return apiRequest<DocumentQuestionAnswer>("POST", "/ask", {
    text,
    question,
    language,
  });
}

export function askAboutFiles(
  files: File[],
  question: string,
  language: Language = "pl",
) {
  const body = new FormData();
  for (const file of files) body.append("files", file);
  body.append("question", question);
  body.append("language", language);
  return apiRequest<DocumentQuestionAnswer>("POST", "/ask/file", body);
}
