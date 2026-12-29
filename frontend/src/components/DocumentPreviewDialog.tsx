import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  RotateCcw,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { extractDocumentText } from "@/api/explain";
import { Button } from "@/components/ui/button";
import { getDocumentPreviewKind } from "@/lib/documents";
import {
  splitTextByPlaceholders,
  type NormalizedMaskedData,
} from "@/lib/explanation";
import { cn } from "@/lib/utils";

export type DocumentPreviewTab = "original" | "redacted";

type DocumentPreviewDialogProps = {
  open: boolean;
  file: File | null;
  maskedData?: NormalizedMaskedData | null;
  initialTab?: DocumentPreviewTab;
  onClose: () => void;
};

const docxTextCache = new WeakMap<File, string>();

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.0;
const ZOOM_STEP = 0.25;

export function DocumentPreviewDialog({
  open,
  file,
  maskedData,
  initialTab = "original",
  onClose,
}: DocumentPreviewDialogProps) {
  if (!open || !file) return null;

  const canShowRedacted = Boolean(
    maskedData?.hidden && maskedData.redactedText,
  );
  const resolvedInitialTab: DocumentPreviewTab =
    initialTab === "redacted" && canShowRedacted ? "redacted" : "original";

  return (
    <DocumentPreviewDialogContent
      key={`${file.name}-${file.size}-${file.lastModified}-${resolvedInitialTab}`}
      file={file}
      maskedData={maskedData ?? null}
      initialTab={resolvedInitialTab}
      onClose={onClose}
    />
  );
}

function DocumentPreviewDialogContent({
  file,
  maskedData,
  initialTab,
  onClose,
}: {
  file: File;
  maskedData: NormalizedMaskedData | null;
  initialTab: DocumentPreviewTab;
  onClose: () => void;
}) {
  const { i18n, t } = useTranslation();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const canShowRedacted = Boolean(
    maskedData?.hidden && maskedData.redactedText,
  );
  const [activeTab, setActiveTab] = useState<DocumentPreviewTab>(initialTab);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previouslyFocused instanceof HTMLElement) {
        previouslyFocused.focus();
      }
    };
  }, [onClose]);

  const extension = file.name.includes(".")
    ? file.name.split(".").at(-1)?.toUpperCase()
    : t("document.file");
  const formattedSize = new Intl.NumberFormat(i18n.language, {
    style: "unit",
    unit: file.size < 1024 * 1024 ? "kilobyte" : "megabyte",
    maximumFractionDigits: 1,
  }).format(file.size / (file.size < 1024 * 1024 ? 1024 : 1024 * 1024));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black/65"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 flex max-h-[min(92dvh,860px)] w-full max-w-[860px] flex-col overflow-hidden rounded-[24px] border border-border bg-card text-foreground shadow-2xl"
      >
        <div className="shrink-0 border-b border-border px-4 py-4 sm:px-6 sm:py-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[0.72rem] font-bold tracking-wide text-muted-foreground uppercase">
                {t("preview.heading")}
              </p>
              <h2
                id={titleId}
                className="mt-0.5 text-[1.05rem] leading-snug wrap-anywhere sm:text-[1.2rem]"
              >
                {file.name}
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[0.75rem] text-muted-foreground">
                <span className="rounded-md border border-border bg-secondary/70 px-2 py-0.5 font-bold uppercase">
                  {extension}
                </span>
                <span>{formattedSize}</span>
              </div>
            </div>
            <Button
              ref={closeButtonRef}
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("upload.close")}
              onClick={onClose}
              className="min-h-10 shrink-0 gap-1.5 rounded-xl px-3"
            >
              <X aria-hidden="true" className="size-4" />
              <span className="hidden sm:inline">{t("upload.close")}</span>
            </Button>
          </div>

          {canShowRedacted && maskedData && (
            <div
              role="tablist"
              aria-label={t("preview.tabsLabel")}
              className="mt-4 flex flex-wrap gap-2"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "original"}
                onClick={() => setActiveTab("original")}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 py-2 text-[0.82rem] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  activeTab === "original"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background/70 text-foreground hover:bg-accent",
                )}
              >
                <FileText aria-hidden="true" className="size-4 shrink-0" />
                <span>{t("preview.tabOriginal")}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "redacted"}
                onClick={() => setActiveTab("redacted")}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 py-2 text-[0.82rem] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  activeTab === "redacted"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background/70 text-foreground hover:bg-accent",
                )}
              >
                <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
                <span>{t("preview.tabRedacted")}</span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[0.72rem] leading-none font-bold",
                    activeTab === "redacted"
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-accent text-accent-foreground",
                  )}
                >
                  {maskedData.count}
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="styled-scrollbar min-h-0 flex-1 overflow-y-auto bg-muted/30 p-4 sm:p-6">
          {activeTab === "redacted" && canShowRedacted && maskedData ? (
            <RedactedTextPreview maskedData={maskedData} />
          ) : (
            <OriginalFilePreview file={file} />
          )}
        </div>
      </div>
    </div>
  );
}

function OriginalFilePreview({ file }: { file: File }) {
  const { t } = useTranslation();
  const kind = getDocumentPreviewKind(file);

  if (kind === "pdf") return <PdfFilePreview file={file} />;
  if (kind === "image") return <ImageFilePreview file={file} />;
  if (kind === "text") return <TextFilePreview file={file} />;
  if (kind === "docx") return <DocxFilePreview file={file} />;

  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card px-6 py-12 text-center">
      <FileText
        aria-hidden="true"
        className="size-10 text-muted-foreground"
      />
      <p className="mt-3 text-[0.9rem] text-muted-foreground">
        {t("preview.unsupported")}
      </p>
    </div>
  );
}

function ImageFilePreview({ file }: { file: File }) {
  const { t } = useTranslation();
  const [zoom, setZoom] = useState(1);
  const [imageState, setImageState] = useState<{
    file: File;
    url: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const url = URL.createObjectURL(file);
    queueMicrotask(() => {
      if (active) setImageState({ file, url });
    });

    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  return (
    <div className="space-y-3">
      <ZoomControls zoom={zoom} onZoomChange={setZoom} />
      <div className="styled-scrollbar overflow-auto rounded-2xl border border-border bg-card p-3 sm:p-4">
        {imageState?.file === file ? (
          <img
            src={imageState.url}
            alt={t("preview.imageAlt", { name: file.name })}
            style={{ width: `${Math.round(zoom * 100)}%` }}
            className="mx-auto block h-auto max-w-none rounded-lg"
          />
        ) : (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 aria-hidden="true" className="size-6 animate-spin" />
          </div>
        )}
      </div>
    </div>
  );
}

function PdfFilePreview({ file }: { file: File }) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [docState, setDocState] = useState<{
    file: File;
    status: "ready" | "error";
    pageCount: number;
    pdf: PDFDocumentProxy | null;
  } | null>(null);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | undefined;

    async function loadPdf() {
      const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
      const data = await file.arrayBuffer();
      if (cancelled) return;

      GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      loadingTask = getDocument({ data: new Uint8Array(data) });
      const pdf = await loadingTask.promise;
      if (cancelled) {
        await loadingTask.destroy();
        return;
      }

      setDocState({ file, status: "ready", pageCount: pdf.numPages, pdf });
    }

    void loadPdf().catch(() => {
      if (!cancelled) {
        setDocState({ file, status: "error", pageCount: 0, pdf: null });
      }
    });

    return () => {
      cancelled = true;
      void loadingTask?.destroy().catch(() => {});
    };
  }, [file]);

  const pdfDoc =
    docState?.file === file && docState.status === "ready"
      ? docState.pdf
      : null;
  const isReady = pdfDoc !== null;
  const isError = docState?.file === file && docState.status === "error";
  const pageCount =
    docState?.file === file && docState.status === "ready"
      ? docState.pageCount
      : 0;

  useEffect(() => {
    if (!pdfDoc) return;
    const activePdf = pdfDoc;
    let cancelled = false;
    let activeRenderTask: { cancel: () => void; promise: Promise<void> } | null =
      null;

    async function renderPage() {
      const canvas = canvasRef.current;
      if (!canvas) return;

      setRendering(true);
      try {
        const page = await activePdf.getPage(pageNumber);
        if (cancelled) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = Math.min(720, Math.max(280, window.innerWidth - 96));
        const fitScale = targetWidth / baseViewport.width;
        const viewport = page.getViewport({ scale: fitScale * zoom * dpr });

        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.style.width = `${Math.ceil(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.ceil(viewport.height / dpr)}px`;

        const task = page.render({ canvas, viewport });
        activeRenderTask = task;
        await task.promise;
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    void renderPage().catch(() => {
      if (!cancelled) setRendering(false);
    });

    return () => {
      cancelled = true;
      activeRenderTask?.cancel();
    };
  }, [pdfDoc, pageNumber, zoom]);

  if (isError) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-border bg-card px-6 py-10 text-center text-[0.9rem] text-muted-foreground"
      >
        {t("preview.pdfError")}
      </div>
    );
  }

  if (!isReady) {
    return (
      <div
        role="status"
        className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card px-6 py-12 text-[0.9rem] text-muted-foreground"
      >
        <Loader2 aria-hidden="true" className="size-6 animate-spin text-primary" />
        <span>{t("preview.loading")}</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pageNumber <= 1}
            aria-label={t("preview.prevPage")}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            className="min-h-9 rounded-xl px-2.5"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </Button>
          <span
            aria-live="polite"
            className="px-2 text-[0.82rem] font-bold text-foreground"
          >
            {t("preview.pageCounter", {
              current: pageNumber,
              total: pageCount,
            })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pageNumber >= pageCount}
            aria-label={t("preview.nextPage")}
            onClick={() => setPageNumber((p) => Math.min(pageCount, p + 1))}
            className="min-h-9 rounded-xl px-2.5"
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
        <ZoomControls zoom={zoom} onZoomChange={setZoom} />
      </div>

      <div className="styled-scrollbar relative overflow-auto rounded-2xl border border-border bg-card p-3 sm:p-4">
        {rendering && (
          <div className="pointer-events-none absolute top-3 right-3 rounded-full bg-card/90 p-1.5 shadow-sm">
            <Loader2
              aria-hidden="true"
              className="size-4 animate-spin text-primary"
            />
          </div>
        )}
        <canvas
          ref={canvasRef}
          aria-label={t("preview.pdfPageAlt", {
            name: file.name,
            page: pageNumber,
          })}
          className="mx-auto block rounded-md bg-white shadow-sm"
        />
      </div>
    </div>
  );
}

function TextFilePreview({ file }: { file: File }) {
  const { t } = useTranslation();
  const [state, setState] = useState<{
    file: File;
    status: "ready" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function readText() {
      const content = await file.text();
      if (!cancelled) {
        setState({ file, status: "ready", text: content });
      }
    }

    void readText().catch(() => {
      if (!cancelled) {
        setState({ file, status: "error", text: "" });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [file]);

  if (state?.file !== file) {
    return (
      <div
        role="status"
        className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card px-6 py-12 text-[0.9rem] text-muted-foreground"
      >
        <Loader2 aria-hidden="true" className="size-6 animate-spin text-primary" />
        <span>{t("preview.loading")}</span>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-border bg-card px-6 py-10 text-center text-[0.9rem] text-muted-foreground"
      >
        {t("preview.readError")}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-6">
      <pre className="font-sans text-[0.9rem] leading-[1.7] whitespace-pre-wrap wrap-anywhere text-foreground">
        {state.text}
      </pre>
    </div>
  );
}

function DocxFilePreview({ file }: { file: File }) {
  const { t } = useTranslation();
  const cachedText = docxTextCache.get(file);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    file: File;
    attempt: number;
    status: "ready" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (cachedText !== undefined) return;
    let cancelled = false;

    async function loadDocxText() {
      const result = await extractDocumentText(file);
      docxTextCache.set(file, result.text);
      if (!cancelled) {
        setState({ file, attempt, status: "ready", text: result.text });
      }
    }

    void loadDocxText().catch(() => {
      if (!cancelled) {
        setState({ file, attempt, status: "error", text: "" });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [file, attempt, cachedText]);

  const resolvedText =
    cachedText ??
    (state?.file === file &&
    state.attempt === attempt &&
    state.status === "ready"
      ? state.text
      : null);

  const isError =
    cachedText === undefined &&
    state?.file === file &&
    state.attempt === attempt &&
    state.status === "error";

  if (isError) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-10 text-center"
      >
        <p className="text-[0.9rem] text-muted-foreground">
          {t("preview.docxError")}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setAttempt((n) => n + 1)}
          className="rounded-xl"
        >
          {t("preview.retry")}
        </Button>
      </div>
    );
  }

  if (resolvedText === null) {
    return (
      <div
        role="status"
        className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card px-6 py-12 text-[0.9rem] text-muted-foreground"
      >
        <Loader2 aria-hidden="true" className="size-6 animate-spin text-primary" />
        <span>{t("preview.extracting")}</span>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <p className="text-[0.78rem] text-muted-foreground">
        {t("preview.docxHint")}
      </p>
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-6">
        <pre className="font-sans text-[0.9rem] leading-[1.7] whitespace-pre-wrap wrap-anywhere text-foreground">
          {resolvedText}
        </pre>
      </div>
    </div>
  );
}

function RedactedTextPreview({
  maskedData,
}: {
  maskedData: NormalizedMaskedData;
}) {
  const { t } = useTranslation();
  const segments = splitTextByPlaceholders(
    maskedData.redactedText ?? "",
    maskedData.placeholders,
  );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-primary/30 bg-accent/60 p-4">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"
          >
            <ShieldCheck className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[0.9rem] leading-snug font-bold text-foreground">
              {t("privacy.redactedPreviewTitle")}
            </p>
            <p className="mt-1 text-[0.82rem] leading-relaxed text-muted-foreground">
              {t("privacy.redactedPreviewDescription")}
            </p>
            {maskedData.placeholders.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {maskedData.entities.map((entity, idx) => (
                  <span
                    key={entity}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-0.5 text-[0.75rem] font-bold text-foreground"
                  >
                    <span>
                      {t(`privacy.entities.${entity}`, {
                        defaultValue: entity,
                      })}
                    </span>
                    {maskedData.placeholders[idx] && (
                      <code className="font-mono text-primary">
                        {maskedData.placeholders[idx]}
                      </code>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-4 sm:p-6">
        <p className="font-sans text-[0.9rem] leading-[1.75] whitespace-pre-wrap wrap-anywhere text-foreground">
          {segments.map((segment, index) =>
            segment.isPlaceholder ? (
              <mark
                key={index}
                className="mx-0.5 inline-block rounded-md border border-primary/40 bg-accent px-1.5 py-0.5 font-mono text-[0.85em] font-bold text-accent-foreground"
              >
                {segment.text}
              </mark>
            ) : (
              <span key={index}>{segment.text}</span>
            ),
          )}
        </p>
      </div>
    </div>
  );
}

function ZoomControls({
  zoom,
  onZoomChange,
}: {
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex items-center justify-end gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={zoom <= MIN_ZOOM}
        aria-label={t("preview.zoomOut")}
        onClick={() =>
          onZoomChange(Math.max(MIN_ZOOM, Number((zoom - ZOOM_STEP).toFixed(2))))
        }
        className="min-h-9 rounded-xl px-2.5"
      >
        <ZoomOut aria-hidden="true" className="size-4" />
      </Button>
      <span className="min-w-[3.2rem] text-center text-[0.8rem] font-bold text-muted-foreground">
        {Math.round(zoom * 100)}%
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={zoom >= MAX_ZOOM}
        aria-label={t("preview.zoomIn")}
        onClick={() =>
          onZoomChange(Math.min(MAX_ZOOM, Number((zoom + ZOOM_STEP).toFixed(2))))
        }
        className="min-h-9 rounded-xl px-2.5"
      >
        <ZoomIn aria-hidden="true" className="size-4" />
      </Button>
      {zoom !== 1 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={t("preview.zoomReset")}
          onClick={() => onZoomChange(1)}
          className="min-h-9 rounded-xl px-2.5"
        >
          <RotateCcw aria-hidden="true" className="size-4" />
        </Button>
      )}
    </div>
  );
}
