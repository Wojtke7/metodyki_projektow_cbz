import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { demo, type DocumentExplanation } from "@/api/explain";
import {
  DocumentAttachmentsState,
  type DocumentExplanationStatus,
} from "@/components/DocumentAttachmentsState";
import { DocumentDrawer } from "@/components/DocumentDrawer";
import {
  DocumentPreviewDialog,
  type DocumentPreviewTab,
} from "@/components/DocumentPreviewDialog";
import {
  DocumentUploadState,
  type DocumentInputMode,
} from "@/components/DocumentUploadState";
import { Header } from "@/components/Header";
import { HomieBeatPlayer } from "@/components/HomieBeatPlayer";
import { MainNav, type MainSection } from "@/components/MainNav";
import { SettingsSection } from "@/components/SettingsSection";
import {
  explainErrorMessage,
  useExplainDocuments,
} from "@/hooks/useExplainDocuments";
import { useSettings } from "@/hooks/useSettings";
import {
  DOCUMENT_EXTENSIONS,
  MAX_DOCUMENT_SIZE_MB,
  validatePastedText,
  removeDocumentAt,
  validateDocuments,
  type DocumentUploadError,
} from "@/lib/documents";
import { extractMaskedDataInfo } from "@/lib/explanation";
import {
  getReverbVoice,
  prepareReverb,
  releaseReverb,
  supportsReverb,
} from "@/lib/reverbSpeech";
import { stopSpeaking } from "@/lib/speech";
import { cn } from "@/lib/utils";

export function Main() {
  const { i18n, t } = useTranslation();
  const currentLanguage = i18n.resolvedLanguage ?? "pl";
  const settings = useSettings();
  const voice = getReverbVoice(settings);

  useEffect(() => {
    if (voice && supportsReverb(currentLanguage)) {
      prepareReverb();
    } else {
      releaseReverb();
    }
    return stopSpeaking;
  }, [voice, currentLanguage]);

  const [activeSection, setActiveSection] = useState<MainSection>("documents");
  const [documents, setDocuments] = useState<File[]>(() =>
    demo ? [demo.notice] : [],
  );
  const [inputMode, setInputMode] = useState<DocumentInputMode>("upload");
  const [pastedText, setPastedText] = useState("");
  const [pasteError, setPasteError] = useState("");
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const [previewState, setPreviewState] = useState<{
    index: number;
    tab: DocumentPreviewTab;
  } | null>(null);
  const [uploadErrors, setUploadErrors] = useState<DocumentUploadError[]>([]);
  const explainDocuments = useExplainDocuments();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [navExpanded, setNavExpanded] = useState(true);
  const isUploadState = activeSection === "documents" && documents.length === 0;
  const showDocumentDrawerButton =
    activeSection === "documents" && documents.length > 0;

  // Cache explanations per language so switching between PL / EN / UK is instant if already loaded
  const [explanationsByLang, setExplanationsByLang] = useState<
    Record<string, DocumentExplanation[]>
  >({});

  const handleExplain = useCallback(
    (lang: string, files: File[] = documents) => {
      explainDocuments.mutate(
        { files, language: lang },
        {
          onSuccess: ({ language, explanations }) => {
            setExplanationsByLang((previous) => ({
              ...previous,
              [language]: explanations,
            }));
          },
        },
      );
    },
    [documents, explainDocuments],
  );

  const handleExplainPastedText = useCallback(() => {
    const validationError = validatePastedText(pastedText);
    if (validationError) {
      setPasteError(
        validationError === "empty"
          ? t("paste.empty")
          : t("paste.tooLong", { maxLength: 50_000 }),
      );
      return;
    }

    const pastedFile = new File([pastedText], t("paste.fileName"), {
      type: "text/plain",
    });
    setPasteError("");
    setInputMode("upload");
    setPastedText("");
    setUploadErrors([]);
    setExplanationsByLang({});
    setPreviewState(null);
    setDocuments([pastedFile]);
    explainDocuments.reset();
    handleExplain(currentLanguage, [pastedFile]);
  }, [currentLanguage, explainDocuments, handleExplain, pastedText, t]);

  const activeExplanations =
    explanationsByLang[currentLanguage] ??
    (explainDocuments.data?.language === currentLanguage
      ? explainDocuments.data.explanations
      : []);

  const hasExplanations =
    Object.keys(explanationsByLang).length > 0 || explainDocuments.isSuccess;

  const closeDocuments = useCallback(() => setDocumentsOpen(false), []);
  const openDocumentPreview = useCallback(
    (index: number, tab: DocumentPreviewTab = "original") => {
      setDocumentsOpen(false);
      setPreviewState({ index, tab });
    },
    [],
  );
  const closeDocumentPreview = useCallback(() => setPreviewState(null), []);
  const explanationStatus: DocumentExplanationStatus =
    explainDocuments.isPending
      ? "loading"
      : hasExplanations && activeExplanations.length > 0
        ? "explained"
        : hasExplanations && !explanationsByLang[currentLanguage]
          ? "loading"
          : "ready";
  const isReadingState =
    activeSection === "documents" && explanationStatus === "explained";

  // Re-fetch explanation automatically when user switches language in explained view
  const previousLanguageRef = useRef(currentLanguage);
  useEffect(() => {
    if (previousLanguageRef.current !== currentLanguage) {
      previousLanguageRef.current = currentLanguage;
      if (
        hasExplanations &&
        documents.length > 0 &&
        !explanationsByLang[currentLanguage] &&
        !explainDocuments.isPending
      ) {
        handleExplain(currentLanguage);
      }
    }
  }, [
    currentLanguage,
    hasExplanations,
    documents.length,
    explanationsByLang,
    explainDocuments.isPending,
    handleExplain,
  ]);

  const visibleErrors = [
    ...uploadErrors.map((error) =>
      t(error.key, {
        name: error.name,
        maxSize: error.key === "errors.tooLarge" ? error.maxSize : undefined,
      }),
    ),
    ...(explainDocuments.isError
      ? [explainErrorMessage(explainDocuments.error)]
      : []),
  ];

  const addDocuments = (files: File[]) => {
    if (files.length === 0) return;

    const { accepted, errors } = validateDocuments(files);
    if (accepted.length > 0) {
      stopSpeaking();
      explainDocuments.reset();
      setExplanationsByLang({});
      setPreviewState(null);
      setPasteError("");
      setInputMode("upload");
      setDocuments((previous) => [...previous, ...accepted]);
    }
    setUploadErrors(errors);
  };

  const removeDocument = (index: number) => {
    if (explainDocuments.isPending) return;

    const next = removeDocumentAt(documents, index);
    if (next === documents) return;

    stopSpeaking();
    explainDocuments.reset();
    setExplanationsByLang({});
    setPreviewState(null);
    setUploadErrors([]);
    setDocuments(next);
    setPastedText("");
    setPasteError("");
    setInputMode("upload");
    if (next.length === 0) setDocumentsOpen(false);
  };

  return (
    <>
      <p id="document-upload-requirements" className="sr-only">
        {`${t("upload.formats", {
          formats: DOCUMENT_EXTENSIONS.join(", ").toUpperCase(),
        })}. ${t("upload.maxSize", { maxSize: MAX_DOCUMENT_SIZE_MB })}.`}
      </p>
      <input
        ref={fileInputRef}
        type="file"
        accept={DOCUMENT_EXTENSIONS.join(",")}
        multiple
        aria-label={t("upload.addDocuments")}
        aria-describedby="document-upload-requirements"
        className="hidden"
        onChange={(event) => {
          addDocuments(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
        }}
      />
      <div
        inert={documentsOpen || previewState !== null || undefined}
        className={cn(
          "flex min-h-dvh flex-col gap-3 lg:h-dvh lg:min-h-0 lg:flex-row lg:gap-6 lg:overflow-hidden lg:py-6 lg:pl-3",
          isReadingState && "h-dvh min-h-0 overflow-hidden",
        )}
      >
        <MainNav
          activeSection={activeSection}
          expanded={navExpanded}
          onExpandedChange={setNavExpanded}
          onSectionChange={(section) => {
            setActiveSection(section);
            if (section !== "documents") setDocumentsOpen(false);
          }}
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Header
            documentsOpen={documentsOpen}
            onOpenDocuments={
              showDocumentDrawerButton
                ? () => setDocumentsOpen(true)
                : undefined
            }
          />
          <main
            className={cn(
              "flex min-h-0 flex-1 flex-col gap-3 px-4 pb-8 sm:px-5 lg:px-0 lg:pr-8 lg:pb-0",
              isReadingState && "pb-0",
            )}
          >
            {demo && (
              <p className="shrink-0 rounded-xl bg-secondary px-4 py-2 text-center text-sm text-secondary-foreground">
                {t("demoNotice")}
              </p>
            )}
            <section
              id="main-content"
              aria-labelledby={
                activeSection === "documents" && documents.length > 0
                  ? undefined
                  : "main-content-title"
              }
              aria-label={
                activeSection === "documents" && documents.length > 0
                  ? t("nav.documents")
                  : undefined
              }
              onDragOver={(event) => {
                if (activeSection === "documents") {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                }
              }}
              onDrop={(event) => {
                if (activeSection === "documents") {
                  event.preventDefault();
                  addDocuments(Array.from(event.dataTransfer.files));
                }
              }}
              className={cn(
                "order-first flex min-h-0 min-w-0 flex-col lg:order-none",
                isUploadState
                  ? "my-auto w-full max-w-[720px] flex-initial items-center self-center py-10 sm:py-12 lg:reading-surface lg:max-h-full lg:overflow-y-auto lg:rounded-[24px] lg:px-10 lg:py-14"
                  : "flex-1",
                activeSection === "settings" &&
                  "min-h-0 flex-1 overflow-hidden lg:reading-surface lg:rounded-[24px]",
              )}
            >
              {activeSection === "documents" ? (
                documents.length > 0 ? (
                  <DocumentAttachmentsState
                    documents={documents}
                    onAddDocuments={() => fileInputRef.current?.click()}
                    onPreviewDocument={openDocumentPreview}
                    onRemoveDocument={removeDocument}
                    errors={visibleErrors}
                    explanations={activeExplanations}
                    explanationStatus={explanationStatus}
                    onExplainDocuments={() =>
                      handleExplain(currentLanguage)
                    }
                  />
                ) : (
                  <DocumentUploadState
                    onAddDocuments={() => fileInputRef.current?.click()}
                    errors={visibleErrors}
                    inputMode={inputMode}
                    onInputModeChange={(mode) => {
                      setInputMode(mode);
                      setPasteError("");
                    }}
                    pastedText={pastedText}
                    onPastedTextChange={(text) => {
                      setPastedText(text);
                      if (pasteError) setPasteError("");
                    }}
                    pasteError={pasteError}
                    onExplainPastedText={handleExplainPastedText}
                    isExplainingPaste={explainDocuments.isPending}
                  />
                )
              ) : (
                <SettingsSection />
              )}
            </section>
          </main>
        </div>
      </div>
      <HomieBeatPlayer />
      <DocumentDrawer
        open={documentsOpen}
        documents={documents}
        errors={visibleErrors}
        onClose={closeDocuments}
        onAddDocuments={() => fileInputRef.current?.click()}
        onPreviewDocument={(index) => openDocumentPreview(index, "original")}
        onRemoveDocument={removeDocument}
        removeDisabled={explainDocuments.isPending}
      />
      <DocumentPreviewDialog
        open={previewState !== null}
        file={previewState !== null ? (documents[previewState.index] ?? null) : null}
        maskedData={
          previewState !== null
            ? extractMaskedDataInfo(
                activeExplanations[previewState.index]?.masked_data,
              )
            : null
        }
        initialTab={previewState?.tab ?? "original"}
        onClose={closeDocumentPreview}
      />
    </>
  );
}
