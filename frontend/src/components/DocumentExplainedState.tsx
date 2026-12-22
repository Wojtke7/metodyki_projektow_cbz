import {
  ArrowUp,
  Banknote,
  Bell,
  Calendar,
  CalendarPlus,
  Check,
  ChevronDown,
  Eye,
  Info,
  ListChecks,
  Loader2,
  Mic,
  MicOff,
  ShieldCheck,
  Square,
  Volume2,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import type { DocumentExplanation } from "@/api/explain";
import { DocumentAttachmentPreview } from "@/components/DocumentAttachmentPreview";
import { DocumentCard } from "@/components/DocumentCard";
import type { DocumentPreviewTab } from "@/components/DocumentPreviewDialog";
import { StepByStepDialog } from "@/components/StepByStepDialog";
import { Button } from "@/components/ui/button";
import { askErrorMessage, useAskDocuments } from "@/hooks/useExplainDocuments";
import { useSettings, useSpeech } from "@/hooks/useSettings";
import {
  buildDeadlineReminderPreview,
  downloadDeadlineCalendar,
  type DeadlineCalendarDetails,
} from "@/lib/calendar";
import {
  extractActionSteps,
  extractKeyFacts,
  extractMaskedDataInfo,
  normalizeConsequences,
  normalizeQuestionAnswer,
  type NormalizedMaskedData,
} from "@/lib/explanation";
import {
  styleAnswerAsHomie,
  styleExplanationAsHomie,
} from "@/lib/homieStyle";
import {
  buildExplanationSpeechText,
  isReadAloudSupported,
  speakText,
  stopSpeaking,
} from "@/lib/speech";
import { cn } from "@/lib/utils";

type QuestionEntry = {
  id: string;
  question: string;
  answer: string | null;
  foundInLetter: boolean;
  sourcePassages: string[];
  error: string | null;
  isPending: boolean;
};

type SpeechRecognitionResult = { transcript: string };
type SpeechRecognitionResultEvent = {
  results: ArrayLike<ArrayLike<SpeechRecognitionResult>>;
};
type SpeechRecognitionErrorEvent = { error: string };
type SpeechRecognitionInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;
type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

function getSpeechRecognitionConstructor():
  SpeechRecognitionConstructor | undefined {
  if (typeof window === "undefined") return undefined;
  const browserWindow = window as SpeechRecognitionWindow;
  return (
    browserWindow.SpeechRecognition ?? browserWindow.webkitSpeechRecognition
  );
}

export function DocumentExplainedState({
  documents,
  explanations,
  onPreviewDocument,
}: {
  documents: File[];
  explanations: DocumentExplanation[];
  onPreviewDocument?: (index: number, tab?: DocumentPreviewTab) => void;
}) {
  const { i18n, t } = useTranslation();
  const settings = useSettings();
  const { id: speakingId, playing } = useSpeech();
  const showReadAloud =
    settings.readAloud && isReadAloudSupported(i18n.resolvedLanguage);
  const [question, setQuestion] = useState("");
  const [entries, setEntries] = useState<QuestionEntry[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const askDocuments = useAskDocuments();
  const qaEndRef = useRef<HTMLDivElement>(null);
  const SpeechRecognition = getSpeechRecognitionConstructor();

  useEffect(() => () => stopSpeaking(), []);

  const trimmedQuestion = question.trim();
  const canSubmit =
    trimmedQuestion.length > 0 &&
    documents.length > 0 &&
    !isListening &&
    !askDocuments.isPending;

  useEffect(
    () => () => {
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        recognition.abort();
      }
    },
    [],
  );

  const stopListening = () => recognitionRef.current?.stop();

  const startListening = () => {
    if (!SpeechRecognition) return;

    setSpeechError("");
    try {
      const recognition = new SpeechRecognition();
      const language = i18n.resolvedLanguage;
      recognition.lang =
        language === "en" ? "en-US" : language === "uk" ? "uk-UA" : "pl-PL";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        const transcript = Array.from(event.results, (result) =>
          result[0]?.transcript.trim(),
        )
          .filter(Boolean)
          .join(" ");
        setQuestion(transcript);
      };
      recognition.onerror = (event) => {
        const errorMessage =
          event.error === "not-allowed" || event.error === "service-not-allowed"
            ? t("explain.speechPermissionDenied")
            : event.error === "audio-capture"
              ? t("explain.speechNoMicrophone")
              : event.error === "network"
                ? t("explain.speechNetworkError")
                : event.error === "no-speech"
                  ? t("explain.speechNoSpeech")
                  : t("explain.speechError");
        setSpeechError(errorMessage);
        setIsListening(false);
        recognitionRef.current = null;
      };
      recognition.onend = () => {
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
          setIsListening(false);
        }
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setSpeechError(t("explain.speechError"));
    }
  };

  const scrollQaIntoView = () => {
    requestAnimationFrame(() => {
      qaEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    });
  };

  const handleAskSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;

    const entryId = `${Date.now()}-${entries.length}`;
    const askedQuestion = trimmedQuestion;
    const conversationHistory = entries
      .filter(
        (entry): entry is QuestionEntry & { answer: string } =>
          !entry.isPending && !entry.error && Boolean(entry.answer?.trim()),
      )
      .map((entry) => ({
        question: entry.question,
        answer: entry.answer,
      }));
    setQuestion("");
    setEntries((previous) => [
      ...previous,
      {
        id: entryId,
        question: askedQuestion,
        answer: null,
        foundInLetter: true,
        sourcePassages: [],
        error: null,
        isPending: true,
      },
    ]);
    scrollQaIntoView();

    try {
      const response = await askDocuments.mutateAsync({
        files: documents,
        question: askedQuestion,
        history: conversationHistory,
      });
      const normalized = normalizeQuestionAnswer(
        response,
        t("explain.notInLetter"),
      );
      setEntries((previous) =>
        previous.map((entry) =>
          entry.id === entryId
            ? {
                ...entry,
                answer: normalized.answer,
                foundInLetter: normalized.foundInLetter,
                sourcePassages: normalized.sourcePassages,
                isPending: false,
              }
            : entry,
        ),
      );
    } catch (error) {
      const message = askErrorMessage(error);
      setEntries((previous) =>
        previous.map((entry) =>
          entry.id === entryId
            ? {
                ...entry,
                error: message,
                isPending: false,
              }
            : entry,
        ),
      );
    } finally {
      scrollQaIntoView();
    }
  };

  return (
    <section
      aria-labelledby="document-explanations-title"
      className="@container isolate grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden [--chat-inset:0px] [--reading-background:var(--background)] lg:reading-surface lg:rounded-[24px] lg:[--chat-inset:32px] lg:[--reading-background:var(--card)]"
    >
      <h2 id="document-explanations-title" className="sr-only">
        {t("explain.explanationsTitle")}
      </h2>
      <div className="styled-scrollbar col-start-1 row-start-1 min-h-0 min-w-0 scroll-pb-[144px] overflow-y-auto px-[var(--chat-inset)] pt-4 pb-[calc(144px+var(--chat-inset))] lg:pt-[var(--chat-inset)]">
        <div className="mx-auto w-full max-w-[680px]">
          <p className="mb-[20px] hidden text-[0.72rem] text-muted-foreground lg:block">
            {t("explain.explanations")}
          </p>
          <div className="space-y-8 lg:space-y-[52px]">
            {documents.map((file, index) => {
              const rawExplanation = explanations[index];
              if (!rawExplanation) return null;
              const explanation = settings.homieTone
                ? styleExplanationAsHomie(
                    rawExplanation,
                    i18n.resolvedLanguage,
                    index,
                  )
                : rawExplanation;
              const { deadlines, amount, summary } =
                extractKeyFacts(explanation);
              const maskedData = extractMaskedDataInfo(
                rawExplanation.masked_data,
              );
              const actions = extractActionSteps(explanation.action_checklist);
              const missingLabel = t("explain.missingInLetter");
              const explanationText = explanation.explanation.trim();
              const docSpeechId = `doc-${index}`;
              const isDocSpeaking = speakingId === docSpeechId;

              const handleToggleDocSpeech = () => {
                if (isDocSpeaking) {
                  stopSpeaking();
                  return;
                }
                const speechText = buildExplanationSpeechText(explanation, {
                  summary: t("explain.summary"),
                  explanation: t("explain.simpleTitle"),
                  actions: t("explain.actions"),
                  deadlines: t("explain.deadlines"),
                  amount: t("explain.amount"),
                });
                speakText({
                  id: docSpeechId,
                  text: speechText,
                  language: i18n.resolvedLanguage,
                });
              };

              return (
                <article
                  key={index}
                  className="grid grid-cols-[64px_minmax(0,1fr)] items-start gap-x-3 gap-y-4 sm:grid-cols-[100px_minmax(0,1fr)] lg:grid-cols-1 lg:gap-x-[24px] lg:gap-y-[20px] lg:@[360px]:grid-cols-[100px_minmax(0,1fr)] lg:@[500px]:grid-cols-[122px_minmax(0,1fr)]"
                >
                  <div className="lg:hidden">
                    <DocumentCard
                      file={file}
                      number={index + 1}
                      variant="sheet"
                      compact
                      onPreview={
                        onPreviewDocument
                          ? () => onPreviewDocument(index, "original")
                          : undefined
                      }
                    />
                  </div>
                  <div className="hidden w-[100px] lg:block lg:@[500px]:w-[122px]">
                    <DocumentAttachmentPreview
                      file={file}
                      number={index + 1}
                      onPreview={
                        onPreviewDocument
                          ? () => onPreviewDocument(index, "original")
                          : undefined
                      }
                    />
                  </div>
                  <div className="contents lg:block lg:min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="min-w-0 flex-1 text-[1.05rem] leading-snug wrap-anywhere @[500px]:text-[1.15rem]">
                        {file.name}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        {onPreviewDocument && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={t("document.openPreview", {
                              name: file.name,
                            })}
                            onClick={() => onPreviewDocument(index, "original")}
                            className="min-h-10 shrink-0 gap-2 rounded-xl px-3.5 text-[0.82rem] font-bold"
                          >
                            <Eye aria-hidden="true" className="size-4" />
                            <span>{t("document.previewAction")}</span>
                          </Button>
                        )}
                        {showReadAloud && (
                          <Button
                            type="button"
                            variant={isDocSpeaking ? "default" : "outline"}
                            size="sm"
                            aria-pressed={isDocSpeaking}
                            onClick={handleToggleDocSpeech}
                            className="h-auto min-h-10 max-w-full shrink-0 gap-2 rounded-xl px-3.5 text-[0.82rem] font-bold whitespace-normal"
                          >
                            {isDocSpeaking && !playing ? (
                              <>
                                <Loader2
                                  aria-hidden="true"
                                  className="size-4 animate-spin"
                                />
                                <span>{t("voice.preparingStop")}</span>
                              </>
                            ) : isDocSpeaking ? (
                              <>
                                <Square
                                  aria-hidden="true"
                                  className="size-3.5 fill-current"
                                />
                                <span>{t("explain.stopReading")}</span>
                              </>
                            ) : (
                              <>
                                <Volume2 aria-hidden="true" className="size-4" />
                                <span>{t("explain.readAloud")}</span>
                              </>
                            )}
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="col-span-2 lg:mt-3">
                      <h4 className="text-[0.75rem] leading-snug tracking-wide text-muted-foreground uppercase">
                        {t("explain.summary")}
                      </h4>
                      <p
                        className={cn(
                          "mt-1 text-[0.9rem] leading-[1.625] whitespace-pre-wrap wrap-anywhere @[500px]:text-[0.95rem]",
                          summary ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {summary ?? missingLabel}
                      </p>
                    </div>
                  </div>
                  {maskedData && (
                    <MaskedDataNotice
                      maskedData={maskedData}
                      onViewRedacted={
                        maskedData.redactedText && onPreviewDocument
                          ? () => onPreviewDocument(index, "redacted")
                          : undefined
                      }
                    />
                  )}
                  <ExplanationKeyFacts
                    deadlines={deadlines}
                    amount={amount}
                    actions={actions}
                    summary={summary}
                  />
                  {explanationText && (
                    <div className="col-span-2 lg:col-span-1 lg:@[360px]:col-span-2">
                      <h4 className="text-[0.85rem] leading-snug text-muted-foreground">
                        {t("explain.simpleTitle")}
                      </h4>
                      <p className="mt-1 text-[0.9rem] leading-[1.625] whitespace-pre-wrap wrap-anywhere @[500px]:text-[1rem]">
                        {explanationText}
                      </p>
                    </div>
                  )}
                  <ExplanationDetails explanation={explanation} />
                </article>
              );
            })}
          </div>

          {entries.length > 0 && (
            <section
              aria-label={
                settings.homieTone
                  ? t("homieUi.qaTitle")
                  : t("explain.qaTitle")
              }
              className="mt-8 space-y-4 border-t border-border pt-6 lg:mt-10"
            >
              <h3 className="text-[0.85rem] leading-snug text-muted-foreground">
                {settings.homieTone
                  ? t("homieUi.qaTitle")
                  : t("explain.qaTitle")}
              </h3>
              <div className="space-y-4">
                {entries.map((entry, entryIndex) => {
                  const answerSpeechId = `qa-${entry.id}`;
                  const isAnswerSpeaking = speakingId === answerSpeechId;
                  const notInLetterLabel = t("explain.notInLetter");
                  const hasDetailedNotInLetterAnswer =
                    !entry.foundInLetter &&
                    Boolean(entry.answer && entry.answer !== notInLetterLabel);
                  const baseAnswerText = entry.answer || notInLetterLabel;
                  const answerText = settings.homieTone
                    ? hasDetailedNotInLetterAnswer
                      ? `${styleAnswerAsHomie(
                          baseAnswerText,
                          false,
                          i18n.resolvedLanguage,
                          entryIndex,
                        )}\n\n${baseAnswerText}`
                      : styleAnswerAsHomie(
                          baseAnswerText,
                          entry.foundInLetter,
                          i18n.resolvedLanguage,
                          entryIndex,
                        )
                    : baseAnswerText;

                  return (
                    <div key={entry.id} className="space-y-2.5">
                      <div className="flex justify-end">
                        <p className="max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 text-[0.85rem] leading-relaxed text-primary-foreground wrap-anywhere">
                          {entry.question}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-border bg-card/70 px-4 py-3">
                        {entry.isPending ? (
                          <p
                            role="status"
                            className="flex items-center gap-2 text-[0.85rem] text-muted-foreground"
                          >
                            <Loader2
                              aria-hidden="true"
                              className="size-4 animate-spin text-primary"
                            />
                            <span>
                              {settings.homieTone
                                ? t("homieUi.asking")
                                : t("explain.asking")}
                            </span>
                          </p>
                        ) : entry.error ? (
                          <p
                            role="alert"
                            className="text-[0.85rem] leading-relaxed text-destructive wrap-anywhere"
                          >
                            {entry.error}
                          </p>
                        ) : (
                          <>
                            {hasDetailedNotInLetterAnswer && (
                              <p className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-2.5 py-0.5 text-[0.72rem] font-bold text-muted-foreground">
                                <Info
                                  aria-hidden="true"
                                  className="size-3.5 shrink-0 text-primary"
                                />
                                <span>{notInLetterLabel}</span>
                              </p>
                            )}
                            <div className="flex items-start justify-between gap-3">
                              <p
                                className={cn(
                                  "min-w-0 flex-1 text-[0.9rem] leading-[1.625] whitespace-pre-wrap wrap-anywhere",
                                  entry.foundInLetter ||
                                    hasDetailedNotInLetterAnswer
                                    ? "text-foreground"
                                    : "text-muted-foreground",
                                )}
                              >
                                {answerText}
                              </p>
                              {showReadAloud && answerText && (
                                <Button
                                  type="button"
                                  variant={
                                    isAnswerSpeaking ? "default" : "ghost"
                                  }
                                  size="icon"
                                  aria-label={
                                    isAnswerSpeaking && !playing
                                      ? t("voice.preparingStop")
                                      : isAnswerSpeaking
                                        ? t("explain.stopReading")
                                        : t("explain.readAnswerAloud")
                                  }
                                  aria-pressed={isAnswerSpeaking}
                                  onClick={() => {
                                    if (isAnswerSpeaking) {
                                      stopSpeaking();
                                    } else {
                                      speakText({
                                        id: answerSpeechId,
                                        text: answerText,
                                        language: i18n.resolvedLanguage,
                                      });
                                    }
                                  }}
                                  className="size-9 shrink-0 rounded-xl"
                                >
                                  {isAnswerSpeaking && !playing ? (
                                    <Loader2
                                      aria-hidden="true"
                                      className="size-4 animate-spin"
                                    />
                                  ) : isAnswerSpeaking ? (
                                    <Square
                                      aria-hidden="true"
                                      className="size-3.5 fill-current"
                                    />
                                  ) : (
                                    <Volume2
                                      aria-hidden="true"
                                      className="size-4"
                                    />
                                  )}
                                </Button>
                              )}
                            </div>
                            {entry.foundInLetter &&
                              entry.sourcePassages.length > 0 && (
                                <div className="mt-3 border-t border-border/70 pt-2.5">
                                  <p className="text-[0.72rem] font-bold tracking-wide text-muted-foreground uppercase">
                                    {t("explain.answerSource")}
                                  </p>
                                  <ul className="mt-1 list-disc space-y-1 pl-5 text-[0.8rem] leading-relaxed text-muted-foreground">
                                    {entry.sourcePassages.map(
                                      (passage, idx) => (
                                        <li
                                          key={idx}
                                          className="wrap-anywhere"
                                        >
                                          {passage}
                                        </li>
                                      ),
                                    )}
                                  </ul>
                                </div>
                              )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div ref={qaEndRef} />
            </section>
          )}

          <aside
            role="note"
            aria-label={t("explain.disclaimerTitle")}
            className="mt-8 flex items-start gap-2.5 border-t border-border pt-4 text-[0.8rem] leading-relaxed text-muted-foreground lg:mt-10"
          >
            <Info
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-primary"
            />
            <p className="min-w-0 wrap-anywhere">{t("explain.disclaimer")}</p>
          </aside>
        </div>
      </div>
      <div className="chat-composer-overlay pointer-events-none relative z-10 col-start-1 row-start-1 w-full self-end px-[var(--chat-inset)] pt-[64px] pb-3 lg:pb-[var(--chat-inset)]">
        <form
          onSubmit={handleAskSubmit}
          className="chat-composer pointer-events-auto relative mx-auto flex w-full max-w-[680px] min-w-0 items-center gap-[8px] rounded-full py-[4px] pr-[4px] pl-[16px] focus-within:outline-2 focus-within:outline-offset-3 focus-within:outline-ring"
        >
          <input
            type="text"
            value={question}
            onChange={(event) => setQuestion(event.currentTarget.value)}
            aria-label={t("explain.ask")}
            placeholder={
              settings.homieTone
                ? t("homieUi.askPlaceholder")
                : t("explain.askPlaceholder")
            }
            className="min-h-9 min-w-0 flex-1 bg-transparent text-[0.9rem] outline-none placeholder:text-muted-foreground"
          />
          {SpeechRecognition && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={
                isListening
                  ? t("explain.stopListening")
                  : t("explain.startListening")
              }
              aria-pressed={isListening}
              onClick={isListening ? stopListening : startListening}
              disabled={askDocuments.isPending && !isListening}
              className="size-[36px] shrink-0 rounded-full"
            >
              {isListening ? (
                <MicOff aria-hidden="true" className="size-[20px]" />
              ) : (
                <Mic aria-hidden="true" className="size-[20px]" />
              )}
            </Button>
          )}
          <Button
            type="submit"
            disabled={!canSubmit}
            aria-label={t("explain.send")}
            size="icon"
            className="mr-1 size-[36px] rounded-full"
          >
            <ArrowUp aria-hidden="true" className="size-[24px]" />
          </Button>
        </form>
        {SpeechRecognition && (
          <div className="pointer-events-auto mx-auto mt-1 w-full max-w-[680px] px-4 text-center text-[0.72rem] leading-relaxed text-muted-foreground">
            {isListening ? (
              <p role="status">{t("explain.listening")}</p>
            ) : speechError ? (
              <p role="alert">{speechError}</p>
            ) : (
              <p>{t("explain.audioNotSaved")}</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function MaskedDataNotice({
  maskedData,
  onViewRedacted,
}: {
  maskedData: NormalizedMaskedData;
  onViewRedacted?: () => void;
}) {
  const { t } = useTranslation();

  return (
    <section
      role="status"
      aria-label={t("privacy.bannerLabel")}
      className="col-span-2 rounded-2xl border border-primary/30 bg-accent/55 px-4 py-3.5 dark:bg-accent/40 lg:col-span-1 lg:@[360px]:col-span-2"
    >
      <div className="flex flex-col gap-3 @[480px]:flex-row @[480px]:items-start @[480px]:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"
          >
            <ShieldCheck className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h4 className="text-[0.88rem] leading-snug font-bold text-foreground">
              {t("privacy.title")}
            </h4>
            <p className="mt-1 text-[0.82rem] leading-relaxed text-muted-foreground wrap-anywhere">
              {t("privacy.description")}
            </p>
            {(maskedData.entities.length > 0 ||
              maskedData.placeholders.length > 0) && (
              <ul
                aria-label={t("privacy.hiddenItemsLabel")}
                className="mt-2.5 flex flex-wrap gap-1.5"
              >
                {maskedData.entities.length > 0
                  ? maskedData.entities.map((entity, idx) => (
                      <li
                        key={entity}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-[0.75rem] leading-none font-bold text-foreground"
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
                      </li>
                    ))
                  : maskedData.placeholders.map((placeholder) => (
                      <li
                        key={placeholder}
                        className="inline-flex items-center rounded-lg border border-border bg-card px-2.5 py-1 font-mono text-[0.75rem] leading-none font-bold text-primary"
                      >
                        {placeholder}
                      </li>
                    ))}
              </ul>
            )}
          </div>
        </div>
        {onViewRedacted && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onViewRedacted}
            className="min-h-10 w-full shrink-0 gap-2 rounded-xl px-3.5 text-[0.8rem] font-bold whitespace-normal @[480px]:w-auto"
          >
            <Eye aria-hidden="true" className="size-4 shrink-0" />
            <span>{t("privacy.viewRedacted")}</span>
          </Button>
        )}
      </div>
    </section>
  );
}

function ExplanationKeyFacts({
  deadlines,
  amount,
  actions,
  summary,
}: {
  deadlines: string[];
  amount: string | null;
  actions: string[];
  summary: string | null;
}) {
  const { t } = useTranslation();
  const missingLabel = t("explain.missingInLetter");
  const [downloadedIndex, setDownloadedIndex] = useState<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const reminderLabels = {
    deadline: t("explain.deadline"),
    amount: t("explain.amount"),
    actions: t("explain.actions"),
    summary: t("explain.summary"),
  };

  const reminders = deadlines
    .map((deadline) => {
      const input: DeadlineCalendarDetails = {
        deadline,
        amount,
        actions,
        summary,
        labels: reminderLabels,
      };
      const preview = buildDeadlineReminderPreview(input);
      return preview ? { input, preview } : null;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const handleDownload = (index: number, input: DeadlineCalendarDetails) => {
    if (!downloadDeadlineCalendar(input)) return;
    setDownloadedIndex(index);
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => {
      setDownloadedIndex((current) => (current === index ? null : current));
    }, 2500);
  };

  return (
    <section
      aria-label={t("explain.keyFacts")}
      className="@container col-span-2 border-y border-border py-3.5 lg:col-span-1 lg:@[360px]:col-span-2"
    >
      <dl className="grid grid-cols-1 divide-y divide-border/80 @[360px]:grid-cols-2 @[360px]:divide-x @[360px]:divide-y-0">
        <div className="min-w-0 pb-3 @[360px]:pr-5 @[360px]:pb-0">
          <dt className="flex items-center gap-1.5 text-[0.75rem] leading-snug font-bold text-muted-foreground">
            <Calendar
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span>{t("explain.deadline")}</span>
          </dt>
          <dd
            className={cn(
              "mt-1 text-[0.9rem] leading-snug wrap-anywhere",
              deadlines.length > 0
                ? "font-bold text-foreground"
                : "text-muted-foreground",
            )}
          >
            {deadlines.length === 0 ? (
              missingLabel
            ) : (
              <ul className="space-y-1.5">
                {deadlines.map((deadline, index) => (
                  <li key={index}>{deadline}</li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        <div className="min-w-0 pt-3 @[360px]:pt-0 @[360px]:pl-5">
          <dt className="flex items-center gap-1.5 text-[0.75rem] leading-snug font-bold text-muted-foreground">
            <Banknote
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span>{t("explain.amount")}</span>
          </dt>
          <dd
            className={cn(
              "mt-1 text-[0.9rem] leading-snug wrap-anywhere",
              amount ? "font-bold text-foreground" : "text-muted-foreground",
            )}
          >
            {amount ?? missingLabel}
          </dd>
        </div>
      </dl>

      {reminders.length > 0 && (
        <div className="mt-3.5 space-y-2.5 border-t border-border/80 pt-3.5">
          {reminders.map(({ input, preview }, index) => {
            const isDownloaded = downloadedIndex === index;
            return (
              <div
                key={`${preview.formattedDate}-${index}`}
                className="rounded-2xl border border-border bg-secondary/50 px-3.5 py-3 dark:bg-secondary/35"
              >
                <div className="flex flex-col gap-3 @[460px]:flex-row @[460px]:items-center @[460px]:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary"
                    >
                      <CalendarPlus className="size-[18px]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[0.72rem] leading-snug font-bold tracking-wide text-muted-foreground uppercase">
                        {t("explain.reminderHeading")}
                      </p>
                      <p className="mt-0.5 text-[0.85rem] leading-snug font-bold text-foreground wrap-anywhere">
                        {preview.title}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[0.75rem] leading-snug">
                        <span className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-card px-2 py-0.5 font-bold text-foreground">
                          <Calendar
                            aria-hidden="true"
                            className="size-3.5 text-primary"
                          />
                          {preview.formattedDate}
                        </span>
                        {preview.amount && (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-card px-2 py-0.5 font-bold text-foreground">
                            <Banknote
                              aria-hidden="true"
                              className="size-3.5 text-primary"
                            />
                            {preview.amount}
                          </span>
                        )}
                        {preview.actions.length > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-card px-2 py-0.5 text-foreground">
                            <ListChecks
                              aria-hidden="true"
                              className="size-3.5 text-primary"
                            />
                            {t("explain.reminderActionCount", {
                              count: preview.actions.length,
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full @[460px]:w-auto"
                      aria-label={t("explain.downloadReminderFor", {
                        deadline: preview.deadline,
                      })}
                      onClick={() => handleDownload(index, input)}
                    >
                      {isDownloaded ? (
                        <>
                          <Check aria-hidden="true" className="text-primary" />
                          {t("explain.reminderDownloaded")}
                        </>
                      ) : (
                        <>
                          <CalendarPlus aria-hidden="true" />
                          {t("explain.downloadReminder")}
                        </>
                      )}
                    </Button>
                    <p className="inline-flex items-center gap-1 text-[0.72rem] leading-snug text-muted-foreground">
                      <Bell
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-primary"
                      />
                      <span>{t("explain.reminderAlertBefore")}</span>
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ExplanationDetails({
  explanation,
}: {
  explanation: DocumentExplanation;
}) {
  const { t } = useTranslation();
  const [consequencesOpen, setConsequencesOpen] = useState(false);
  const consequencesPanelId = useId();
  const steps = extractActionSteps(explanation.action_checklist);
  const { deadlines, amount } = extractKeyFacts(explanation);
  const consequences = normalizeConsequences(
    explanation.consequences,
    t("explain.consequencesMissing"),
  );
  const sections = [
    { id: "actions", title: t("explain.actions"), items: steps },
    {
      id: "passages",
      title: t("explain.passages"),
      items: explanation.source_passages,
    },
  ] as const;
  const visibleSections = sections.filter(({ items }) => items.length > 0);

  return (
    <div className="col-span-2 space-y-4 text-[0.9rem] leading-[1.625] lg:col-span-1 lg:@[360px]:col-span-2 lg:@[500px]:text-[1rem]">
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={consequencesOpen}
          aria-controls={consequencesPanelId}
          onClick={() => setConsequencesOpen((open) => !open)}
          className="min-h-10 gap-2 rounded-xl px-3.5 text-[0.85rem] font-bold whitespace-normal"
        >
          <span>
            {consequencesOpen
              ? t("explain.hideConsequences")
              : t("explain.showConsequences")}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 transition-transform",
              consequencesOpen && "rotate-180",
            )}
          />
        </Button>
        {consequencesOpen && (
          <div
            id={consequencesPanelId}
            role="region"
            aria-label={t("explain.consequencesTitle")}
            className="mt-3 rounded-xl border border-border bg-card/60 px-4 py-3"
          >
            <h4 className="text-[0.85rem] leading-snug text-muted-foreground">
              {t("explain.consequencesTitle")}
            </h4>
            <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{consequences}</p>
          </div>
        )}
      </div>
      {visibleSections.map(({ id, title, items }) => (
        <div key={id}>
          <h4 className="text-[0.85rem] leading-snug text-muted-foreground">
            {title}
          </h4>
          {id === "actions" ? (
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              {items.map((item, index) => (
                <li key={index} className="wrap-anywhere">
                  {item}
                </li>
              ))}
            </ol>
          ) : (
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {items.map((item, index) => (
                <li key={index} className="wrap-anywhere">
                  {item}
                </li>
              ))}
            </ul>
          )}
          {id === "actions" && (
            <StepByStepDialog
              key={steps.join("\n")}
              steps={steps}
              deadlines={deadlines}
              amount={amount}
            />
          )}
        </div>
      ))}
    </div>
  );
}
