import { useMutation } from "@tanstack/react-query";
import axios from "axios";

import {
  askAboutFiles,
  explainFile,
  type DocumentExplanation,
  type DocumentQuestionHistoryItem,
} from "@/api/explain";
import {
  explainBackendErrorKey,
  MAX_DOCUMENT_SIZE_MB,
  TranslatedError,
} from "@/lib/documents";
import i18n, { languages, type Language } from "@/translations";

function activeLanguage(): Language {
  return (
    languages.find((language) => language === i18n.resolvedLanguage) ?? "pl"
  );
}

function resolveLanguage(language?: string): Language {
  return languages.find((candidate) => candidate === language) ?? activeLanguage();
}

export type ExplainFilesArgs =
  | File[]
  | {
      files: File[];
      language?: string;
    };

export type ExplainFilesResult = {
  language: Language;
  explanations: DocumentExplanation[];
};

async function explainFiles(
  arg: ExplainFilesArgs,
): Promise<ExplainFilesResult> {
  const files = Array.isArray(arg) ? arg : arg.files;
  const language = resolveLanguage(Array.isArray(arg) ? undefined : arg.language);
  const explanations: DocumentExplanation[] = [];

  for (const file of files) {
    try {
      explanations.push(await explainFile(file, language));
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const key = explainBackendErrorKey(
          error.response?.status,
          error.response?.data,
        );
        if (key) {
          throw new TranslatedError(key, {
            name: file.name,
            maxSize: MAX_DOCUMENT_SIZE_MB,
          });
        }
      }
      throw error;
    }
  }

  return { language, explanations };
}

export function useExplainDocuments() {
  return useMutation({ mutationFn: explainFiles });
}

export function useAskDocuments() {
  return useMutation({
    mutationFn: async ({
      files,
      question,
      history,
    }: {
      files: File[];
      question: string;
      history?: DocumentQuestionHistoryItem[];
    }) => {
      return askAboutFiles(files, question, activeLanguage(), history);
    },
  });
}

function formatAxiosErrorMessage(error: unknown, fallbackKey: string) {
  if (error instanceof TranslatedError) return i18n.t(error.key, error.values);
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const detail = error.response?.data?.detail;
    if (typeof detail === "string" && detail) return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0];
      if (typeof first?.msg === "string") return first.msg;
    }
    if (status === 413) return "Dokument jest zbyt duży.";
    if (status === 415) return "Nieobsługiwany format pliku.";
    if (status === 429) return "Zbyt wiele zapytań. Spróbuj ponownie za chwilę.";
    if (status === 502) return "Usługa AI jest chwilowo niedostępna. Spróbuj ponownie później.";
    if (!error.response) return i18n.t("errors.offline");
  }
  if (error instanceof Error && error.message) return error.message;
  return i18n.t(fallbackKey);
}

export function explainErrorMessage(error: unknown) {
  return formatAxiosErrorMessage(error, "errors.explainFailed");
}

export function askErrorMessage(error: unknown) {
  return formatAxiosErrorMessage(error, "errors.askFailed");
}
