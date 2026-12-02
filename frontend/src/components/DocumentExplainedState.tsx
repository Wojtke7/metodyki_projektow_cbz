import {
  ArrowUp,
  Banknote,
  Bell,
  Calendar,
  CalendarPlus,
  Check,
  Info,
  ListChecks,
  Loader2,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import type { DocumentExplanation } from "@/api/explain";
import { DocumentAttachmentPreview } from "@/components/DocumentAttachmentPreview";
import { DocumentCard } from "@/components/DocumentCard";
import { Button } from "@/components/ui/button";
import {
  askErrorMessage,
  useAskDocuments,
} from "@/hooks/useExplainDocuments";
import {
  buildDeadlineReminderPreview,
  downloadDeadlineCalendar,
  type DeadlineCalendarDetails,
} from "@/lib/calendar";
import {
  extractActionChecklist,
  extractKeyFacts,
  normalizeQuestionAnswer,
} from "@/lib/explanation";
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

export function DocumentExplainedState({
  documents,
  explanations,
}: {
  documents: File[];
  explanations: DocumentExplanation[];
}) {
  const { t } = useTranslation();
  const [question, setQuestion] = useState("");
  const [entries, setEntries] = useState<QuestionEntry[]>([]);
  const askDocuments = useAskDocuments();
  const qaEndRef = useRef<HTMLDivElement>(null);

  const trimmedQuestion = question.trim();
  const canSubmit =
    trimmedQuestion.length > 0 &&
    documents.length > 0 &&
    !askDocuments.isPending;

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
          <p className="mb-[20px] hidden text-[12px] text-muted-foreground lg:block">
            {t("explain.explanations")}
          </p>
          <div className="space-y-8 lg:space-y-[52px]">
            {documents.map((file, index) => {
              const explanation = explanations[index];
              if (!explanation) return null;
              const { deadlines, amount, summary } =
                extractKeyFacts(explanation);
              const actions = extractActionChecklist(
                explanation.action_checklist,
              );
              const missingLabel = t("explain.missingInLetter");
              const explanationText = explanation.explanation.trim();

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
                    />
                  </div>
                  <div className="hidden w-[100px] lg:block lg:@[500px]:w-[122px]">
                    <DocumentAttachmentPreview file={file} number={index + 1} />
                  </div>
                  <div className="contents lg:block lg:min-w-0">
                    <h3 className="min-w-0 text-[18px] leading-snug wrap-anywhere @[500px]:text-[20px]">
                      {file.name}
                    </h3>
                    <div className="col-span-2 lg:mt-3">
                      <h4 className="text-[13px] leading-5 tracking-wide text-muted-foreground uppercase">
                        {t("explain.summary")}
                      </h4>
                      <p
                        className={cn(
                          "mt-1 text-[16px] leading-[26px] whitespace-pre-wrap wrap-anywhere @[500px]:text-[17px]",
                          summary ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {summary ?? missingLabel}
                      </p>
                    </div>
                  </div>
                  <ExplanationKeyFacts
                    deadlines={deadlines}
                    amount={amount}
                    actions={actions}
                    summary={summary}
                  />
                  {explanationText && (
                    <div className="col-span-2 lg:col-span-1 lg:@[360px]:col-span-2">
                      <h4 className="text-[15px] leading-6 text-muted-foreground">
                        {t("explain.simpleTitle")}
                      </h4>
                      <p className="mt-1 text-[16px] leading-[26px] whitespace-pre-wrap wrap-anywhere @[500px]:text-[18px]">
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
              aria-label={t("explain.qaTitle")}
              className="mt-8 space-y-4 border-t border-border pt-6 lg:mt-10"
            >
              <h3 className="text-[15px] leading-6 text-muted-foreground">
                {t("explain.qaTitle")}
              </h3>
              <div className="space-y-4">
                {entries.map((entry) => (
                  <div key={entry.id} className="space-y-2.5">
                    <div className="flex justify-end">
                      <p className="max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 text-[15px] leading-relaxed text-primary-foreground wrap-anywhere">
                        {entry.question}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-border bg-card/70 px-4 py-3">
                      {entry.isPending ? (
                        <p
                          role="status"
                          className="flex items-center gap-2 text-[15px] text-muted-foreground"
                        >
                          <Loader2
                            aria-hidden="true"
                            className="size-4 animate-spin text-primary"
                          />
                          <span>{t("explain.asking")}</span>
                        </p>
                      ) : entry.error ? (
                        <p
                          role="alert"
                          className="text-[15px] leading-relaxed text-destructive wrap-anywhere"
                        >
                          {entry.error}
                        </p>
                      ) : (
                        <>
                          <p
                            className={cn(
                              "text-[16px] leading-[26px] whitespace-pre-wrap wrap-anywhere",
                              entry.foundInLetter
                                ? "text-foreground"
                                : "text-muted-foreground",
                            )}
                          >
                            {entry.foundInLetter
                              ? entry.answer
                              : t("explain.notInLetter")}
                          </p>
                          {entry.foundInLetter &&
                            entry.sourcePassages.length > 0 && (
                              <div className="mt-3 border-t border-border/70 pt-2.5">
                                <p className="text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
                                  {t("explain.answerSource")}
                                </p>
                                <ul className="mt-1 list-disc space-y-1 pl-5 text-[14px] leading-relaxed text-muted-foreground">
                                  {entry.sourcePassages.map((passage, idx) => (
                                    <li key={idx} className="wrap-anywhere">
                                      {passage}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div ref={qaEndRef} />
            </section>
          )}

          <aside
            role="note"
            aria-label={t("explain.disclaimerTitle")}
            className="mt-8 flex items-start gap-2.5 border-t border-border pt-4 text-[14px] leading-relaxed text-muted-foreground lg:mt-10"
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
            placeholder={t("explain.askPlaceholder")}
            className="min-h-9 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground"
          />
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
          <dt className="flex items-center gap-1.5 text-[13px] leading-5 font-bold text-muted-foreground">
            <Calendar
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span>{t("explain.deadline")}</span>
          </dt>
          <dd
            className={cn(
              "mt-1 text-[16px] leading-snug wrap-anywhere",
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
          <dt className="flex items-center gap-1.5 text-[13px] leading-5 font-bold text-muted-foreground">
            <Banknote
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span>{t("explain.amount")}</span>
          </dt>
          <dd
            className={cn(
              "mt-1 text-[16px] leading-snug wrap-anywhere",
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
                      <p className="text-[12px] leading-4 font-bold tracking-wide text-muted-foreground uppercase">
                        {t("explain.reminderHeading")}
                      </p>
                      <p className="mt-0.5 text-[15px] leading-snug font-bold text-foreground wrap-anywhere">
                        {preview.title}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px] leading-5">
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
                    <p className="inline-flex items-center gap-1 text-[12px] leading-4 text-muted-foreground">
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
  const sections = [
    [t("explain.actions"), explanation.action_checklist],
    [t("explain.passages"), explanation.source_passages],
  ] as const;
  const visibleSections = sections.filter(([, items]) => items.length > 0);
  if (visibleSections.length === 0) return null;

  return (
    <div className="col-span-2 space-y-4 text-[16px] leading-[26px] lg:col-span-1 lg:@[360px]:col-span-2 lg:@[500px]:text-[18px]">
      {visibleSections.map(([title, items]) => (
        <div key={title}>
          <h4 className="text-[15px] leading-6 text-muted-foreground">
            {title}
          </h4>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {items.map((item, index) => (
              <li key={index} className="wrap-anywhere">
                {item}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
