import { ClipboardPaste, FileUp, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";

import { DocumentUploadInfo } from "@/components/DocumentUploadInfo";
import { Button } from "@/components/ui/button";
import { useSettings } from "@/hooks/useSettings";
import { MAX_PASTED_TEXT_LENGTH } from "@/lib/documents";

export type DocumentInputMode = "upload" | "paste";

type DocumentUploadStateProps = {
  onAddDocuments: () => void;
  errors: string[];
  inputMode: DocumentInputMode;
  onInputModeChange: (mode: DocumentInputMode) => void;
  pastedText: string;
  onPastedTextChange: (text: string) => void;
  pasteError: string;
  onExplainPastedText: () => void;
  isExplainingPaste: boolean;
};

export function DocumentUploadState({
  onAddDocuments,
  errors,
  inputMode,
  onInputModeChange,
  pastedText,
  onPastedTextChange,
  pasteError,
  onExplainPastedText,
  isExplainingPaste,
}: DocumentUploadStateProps) {
  const { t } = useTranslation();
  const { homieTone } = useSettings();

  return (
    <div className="my-auto flex w-full shrink-0 flex-col items-center gap-5 text-center">
      <div
        role="group"
        aria-label={t("upload.inputMode")}
        className="inline-flex rounded-xl border border-border bg-background/60 p-1"
      >
        {(["upload", "paste"] as const).map((mode) => {
          const active = inputMode === mode;
          const Icon = mode === "upload" ? Upload : ClipboardPaste;
          return (
            <button
              key={mode}
              type="button"
              aria-pressed={active}
              onClick={() => onInputModeChange(mode)}
              className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors ${active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
            >
              <Icon aria-hidden="true" className="size-4" />
              {t(mode === "upload" ? "upload.modeUpload" : "upload.modePaste")}
            </button>
          );
        })}
      </div>
      {inputMode === "upload" ? (
        <>
          <div className="button-raised flex size-24 items-center justify-center rounded-[28px] border text-primary">
            <FileUp aria-hidden="true" className="size-12" />
          </div>
          <div className="w-full max-w-[420px]">
            <h2
              id="main-content-title"
              className="text-[1.22rem] leading-snug tracking-tight sm:text-[1.55rem]"
            >
              <span className="pointer-coarse:hidden">
                {homieTone ? t("homieUi.dropHere") : t("upload.dropHere")}
              </span>
              <span className="hidden pointer-coarse:inline">
                {homieTone ? t("homieUi.addDocuments") : t("upload.addDocuments")}
              </span>
            </h2>
            <div
              aria-hidden="true"
              className="mt-[12px] flex items-center gap-[16px] text-[1rem] text-muted-foreground pointer-coarse:hidden"
            >
              <span className="h-px flex-1 bg-border" />
              {t("upload.or")}
              <span className="h-px flex-1 bg-border" />
            </div>
          </div>
          <Button
            type="button"
            onClick={onAddDocuments}
            aria-describedby="document-upload-requirements"
            className="min-h-[56px] w-full max-w-[360px] gap-3 rounded-2xl px-3 py-3 text-[0.9rem] font-bold whitespace-normal sm:px-6 sm:text-[1rem]"
          >
            <Upload aria-hidden="true" className="hidden size-[24px] sm:block" />
            {homieTone ? t("homieUi.fromDevice") : t("upload.fromDevice")}
          </Button>
          <DocumentUploadInfo errors={errors} />
        </>
      ) : (
        <div className="w-full max-w-[560px] space-y-3 text-left">
          <label
            htmlFor="pasted-letter-text"
            className="block text-sm font-semibold text-foreground"
          >
            {t("paste.label")}
          </label>
          <textarea
            id="pasted-letter-text"
            value={pastedText}
            onChange={(event) => onPastedTextChange(event.currentTarget.value)}
            placeholder={t("paste.placeholder")}
            rows={9}
            aria-invalid={Boolean(pasteError)}
            aria-describedby={pasteError ? "paste-error paste-count" : "paste-count"}
            className="min-h-48 w-full resize-y rounded-xl border border-border bg-background px-4 py-3 text-left text-[15px] leading-6 text-foreground placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          />
          <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
            {pasteError ? (
              <p id="paste-error" role="alert" className="text-destructive">
                {pasteError}
              </p>
            ) : (
              <DocumentUploadInfo errors={errors} showRequirements={false} />
            )}
            <p id="paste-count" className="ml-auto text-muted-foreground">
              {Array.from(pastedText).length.toLocaleString()} / {MAX_PASTED_TEXT_LENGTH.toLocaleString()}
            </p>
          </div>
          {!pasteError && errors.length > 0 && (
            <DocumentUploadInfo errors={errors} showRequirements={false} />
          )}
          <Button
            type="button"
            onClick={onExplainPastedText}
            disabled={isExplainingPaste}
            className="min-h-[52px] w-full rounded-2xl px-4 py-3 font-bold"
          >
            {isExplainingPaste ? t("explain.pending") : t("paste.submit")}
          </Button>
        </div>
      )}
    </div>
  );
}
