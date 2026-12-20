import { FileText } from "lucide-react";
import { useEffect, useState } from "react";

import { PdfThumbnail } from "@/components/PdfThumbnail";
import { getDocumentPreviewKind } from "@/lib/documents";
import { cn } from "@/lib/utils";

function ImageThumbnail({ file }: { file: File }) {
  const [thumbnail, setThumbnail] = useState<{
    file: File;
    url: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const url = URL.createObjectURL(file);
    queueMicrotask(() => {
      if (active) setThumbnail({ file, url });
    });

    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (thumbnail?.file !== file) return null;

  return (
    <img
      src={thumbnail.url}
      alt=""
      className="absolute inset-0 size-full bg-white object-cover object-top"
    />
  );
}

function TextThumbnail({ file, compact }: { file: File; compact: boolean }) {
  const [snippet, setSnippet] = useState<{
    file: File;
    text: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function readPreview() {
      const raw = await file.slice(0, 1200).text();
      const cleaned = raw.replace(/\r\n?/g, "\n").trim();
      if (!cancelled && cleaned) {
        setSnippet({ file, text: cleaned });
      }
    }

    void readPreview().catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [file]);

  if (snippet?.file !== file) return null;

  return (
    <div
      aria-hidden="true"
      className={cn(
        "absolute inset-0 overflow-hidden bg-card text-left whitespace-pre-wrap text-foreground/80 select-none",
        compact
          ? "p-1.5 text-[4.5px] leading-[1.3]"
          : "p-2.5 text-[7px] leading-[1.4]",
      )}
    >
      {snippet.text}
    </div>
  );
}

export function DocumentThumbnail({
  file,
  compact = false,
}: {
  file: File;
  compact?: boolean;
}) {
  const kind = getDocumentPreviewKind(file);

  return (
    <>
      <FileText
        aria-hidden="true"
        className={cn(
          "absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-muted-foreground",
          compact ? "size-5" : "size-8",
        )}
      />
      {kind === "pdf" && <PdfThumbnail file={file} />}
      {kind === "image" && <ImageThumbnail file={file} />}
      {kind === "text" && <TextThumbnail file={file} compact={compact} />}
    </>
  );
}
