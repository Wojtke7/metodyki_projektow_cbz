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

export function explainLetter(text: string, language?: Language) {
  return apiRequest<DocumentExplanation>("POST", "/explain", { text, language });
}

export function explainFile(file: File, language?: Language) {
  const body = new FormData();
  body.append("file", file);
  if (language) body.append("language", language);
  return apiRequest<DocumentExplanation>("POST", "/explain/file", body);
}
