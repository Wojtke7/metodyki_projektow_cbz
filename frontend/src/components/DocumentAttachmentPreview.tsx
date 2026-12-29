import { Eye } from "lucide-react";
import { useTranslation } from "react-i18next";

import { DocumentThumbnail } from "@/components/DocumentThumbnail";

type DocumentAttachmentPreviewProps = {
  file: File;
  number: number;
  onPreview?: () => void;
};

export function DocumentAttachmentPreview({
  file,
  number,
  onPreview,
}: DocumentAttachmentPreviewProps) {
  const { t } = useTranslation();

  const inner = (
    <figure
      aria-label={t("document.preview", { number })}
      className="document-paper relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-xl"
    >
      <DocumentThumbnail file={file} />
      {onPreview && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-center gap-1 bg-gradient-to-t from-black/75 via-black/40 to-transparent px-2 pt-5 pb-1.5 text-[10px] font-bold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          <Eye className="size-3 shrink-0" />
          <span className="truncate">{t("document.previewAction")}</span>
        </span>
      )}
      <span className="absolute right-[6px] bottom-[6px] z-10 flex size-[20px] items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
        {number}
      </span>
    </figure>
  );

  if (!onPreview) return inner;

  return (
    <button
      type="button"
      onClick={onPreview}
      aria-label={t("document.openPreview", { name: file.name })}
      className="group block w-full cursor-pointer rounded-xl text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {inner}
    </button>
  );
}
