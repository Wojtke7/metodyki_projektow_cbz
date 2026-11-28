import { useMutation } from "@tanstack/react-query";
import axios from "axios";

import {
  askAboutText,
  explainFile,
  type DocumentExplanation,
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

async function explainFiles(files: File[]) {
  const explanations: DocumentExplanation[] = [];
  const language = activeLanguage();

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

  return explanations;
}

async function buildLetterContextText(
  files: File[],
  explanations: DocumentExplanation[],
) {
  const chunks: string[] = [];

  for (const [index, file] of files.entries()) {
    if (file.name.toLowerCase().endsWith(".txt")) {
      const content = (await file.text()).trim();
      if (content) {
        chunks.push(content);
        continue;
      }
    }

    const explanation = explanations[index];
    if (explanation) {
      const parts = [
        explanation.summary,
        explanation.explanation,
        ...explanation.source_passages,
        ...explanation.action_checklist,
        ...explanation.deadlines,
        explanation.amount,
      ]
        .map((part) => part.trim())
        .filter(Boolean);
      if (parts.length > 0) chunks.push(parts.join("\n"));
    }
  }

  return chunks.join("\n\n");
}

export function useExplainDocuments() {
  return useMutation({ mutationFn: explainFiles });
}

export function useAskDocuments() {
  return useMutation({
    mutationFn: async ({
      files,
      explanations,
      question,
    }: {
      files: File[];
      explanations: DocumentExplanation[];
      question: string;
    }) => {
      const text = await buildLetterContextText(files, explanations);
      return askAboutText(text, question, activeLanguage());
    },
  });
}

function formatAxiosErrorMessage(error: unknown, fallbackKey: string) {
  if (error instanceof TranslatedError) return i18n.t(error.key, error.values);
  if (axios.isAxiosError(error)) {
    const detail = error.response?.data?.detail;
    if (typeof detail === "string" && detail) return detail;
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
