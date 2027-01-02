import { Eye, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { DocumentThumbnail } from "@/components/DocumentThumbnail";
import { cn } from "@/lib/utils";

type DocumentCardProps = {
  file: File;
  number: number;
  variant?: "grid" | "sheet";
  compact?: boolean;
  onPreview?: () => void;
  onRemove?: () => void;
  removeDisabled?: boolean;
};

export function DocumentCard({
  file,
  number,
  variant = "grid",
  compact = false,
  onPreview,
  onRemove,
  removeDisabled = false,
}: DocumentCardProps) {
  const { t, i18n } = useTranslation();
  const extension = file.name.includes(".")
    ? file.name.split(".").at(-1)?.toUpperCase()
    : t("document.file");
  const title = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
  const size = new Intl.NumberFormat(i18n.language, {
    style: "unit",
    unit: file.size < 1024 * 1024 ? "kilobyte" : "megabyte",
    maximumFractionDigits: 1,
  }).format(file.size / (file.size < 1024 * 1024 ? 1024 : 1024 * 1024));

  const paperContent = (
    <div
      className={cn(
        "document-paper relative aspect-[210/297] w-full overflow-hidden",
        compact ? "rounded-[8px]" : "rounded-xl",
      )}
    >
      <DocumentThumbnail file={file} compact={compact} />
      {onPreview && !compact && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-center gap-1.5 bg-gradient-to-t from-black/70 via-black/40 to-transparent px-2.5 pt-6 pb-2 text-[11px] font-bold text-white opacity-95 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-visible:opacity-100"
        >
          <Eye className="size-3.5 shrink-0" />
          <span className="truncate">{t("document.previewAction")}</span>
        </span>
      )}
      <span
        className={cn(
          "absolute right-1.5 bottom-1.5 z-10 flex items-center justify-center rounded-full bg-primary font-bold text-primary-foreground",
          compact ? "size-4 text-[9px]" : "size-6 text-[13px]",
        )}
      >
        {number}
      </span>
    </div>
  );

  return (
    <article
      aria-hidden={compact && !onPreview ? true : undefined}
      aria-label={
        compact && !onPreview
          ? undefined
          : t("document.label", { number, name: file.name })
      }
      className="min-w-0"
    >
      <div className="relative">
        {onPreview ? (
          <button
            type="button"
            onClick={onPreview}
            aria-label={t("document.openPreview", { name: file.name })}
            className={cn(
              "group block w-full cursor-pointer text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              compact ? "rounded-[8px]" : "rounded-xl",
            )}
          >
            {paperContent}
          </button>
        ) : (
          <div aria-hidden="true">{paperContent}</div>
        )}
        {!compact && onRemove && (
          <button
            type="button"
            disabled={removeDisabled}
            aria-label={t("document.remove", { name: file.name })}
            title={t("document.remove", { name: file.name })}
            onClick={onRemove}
            className={cn(
              "ui-button button-raised absolute top-2 right-2 z-20 flex cursor-pointer items-center justify-center rounded-full border text-muted-foreground outline-none hover:text-destructive focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50",
              variant === "sheet" ? "size-9" : "size-8",
            )}
          >
            <Trash2 aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>
      {compact ? (
        <p
          title={file.name}
          className="mt-1 truncate text-[11px] leading-[14px] font-bold"
        >
          {title}
        </p>
      ) : (
        <h3
          title={file.name}
          className={cn(
            "truncate",
            variant === "sheet"
              ? "mt-3 text-[16px] leading-5"
              : "mt-3 text-[15px] leading-5",
          )}
        >
          {title}
        </h3>
      )}
      <div className="flex items-center justify-between">
        <p
          className={cn(
            "text-muted-foreground",
            compact
              ? "text-[10px] leading-[12px]"
              : "text-[14px] leading-[18px]",
          )}
        >
          {size}
        </p>
        <p
          className={cn(
            "font-bold tracking-wide text-muted-foreground uppercase",
            compact
              ? "text-[10px] leading-[12px]"
              : "text-[14px] leading-[18px]",
          )}
        >
          {extension}
        </p>
      </div>
    </article>
  );
}
