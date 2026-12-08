import { FileUp, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";

import { DocumentUploadInfo } from "@/components/DocumentUploadInfo";
import { Button } from "@/components/ui/button";
import { useSettings } from "@/hooks/useSettings";

type DocumentUploadStateProps = {
  onAddDocuments: () => void;
  errors: string[];
};

export function DocumentUploadState({
  onAddDocuments,
  errors,
}: DocumentUploadStateProps) {
  const { t } = useTranslation();
  const { homieTone } = useSettings();

  return (
    <div className="my-auto flex w-full shrink-0 flex-col items-center gap-5 text-center">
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
    </div>
  );
}
