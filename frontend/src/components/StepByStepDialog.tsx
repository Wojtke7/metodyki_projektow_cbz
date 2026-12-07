import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

type StepByStepDialogProps = {
  steps: string[];
  deadlines: string[];
  amount: string | null;
};

export function StepByStepDialog({
  steps,
  deadlines,
  amount,
}: StepByStepDialogProps) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [open]);

  const closeDialog = () => {
    dialogRef.current?.close();
    setOpen(false);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setStepIndex(0);
          setOpen(true);
        }}
        className="mt-3 min-h-10"
      >
        {t("explain.stepByStepAction")}
      </Button>
      {open && (
        <dialog
          ref={dialogRef}
          aria-labelledby={titleId}
          onClose={() => setOpen(false)}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeDialog();
          }}
          className="m-auto max-h-[min(90dvh,720px)] w-[min(640px,calc(100%-32px))] max-w-none border-0 bg-transparent p-0 text-foreground backdrop:bg-black/60"
        >
          <div className="flex max-h-[min(90dvh,720px)] flex-col overflow-hidden rounded-[24px] border border-border bg-card shadow-2xl">
            <div className="shrink-0 border-b border-border p-5 sm:p-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p
                    aria-live="polite"
                    className="text-sm font-bold text-primary"
                  >
                    {t("explain.stepProgress", {
                      current: stepIndex + 1,
                      total: steps.length,
                    })}
                  </p>
                  <h2 id={titleId} className="mt-1 text-[1.22rem] leading-snug">
                    {t("explain.stepByStep")}
                  </h2>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeDialog}
                  className="min-h-10"
                >
                  {t("upload.close")}
                </Button>
              </div>
              <dl
                aria-label={t("explain.keyFacts")}
                className="mt-5 grid grid-cols-1 gap-3 rounded-2xl bg-muted/60 p-4 sm:grid-cols-2"
              >
                <div className="min-w-0">
                  <dt className="text-sm font-bold text-muted-foreground">
                    {t("explain.deadline")}
                  </dt>
                  <dd className="mt-1 text-base font-bold wrap-anywhere">
                    {deadlines.length > 0
                      ? deadlines.join(", ")
                      : t("explain.missingInLetter")}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-sm font-bold text-muted-foreground">
                    {t("explain.amount")}
                  </dt>
                  <dd className="mt-1 text-base font-bold wrap-anywhere">
                    {amount ?? t("explain.missingInLetter")}
                  </dd>
                </div>
              </dl>
            </div>
            <div
              aria-live="polite"
              className="min-h-0 flex-1 overflow-y-auto p-6 sm:p-8"
            >
              <p className="text-[1.12rem] leading-relaxed wrap-anywhere sm:text-[1.33rem]">
                {steps[stepIndex]}
              </p>
            </div>
            <div className="flex shrink-0 justify-between gap-3 border-t border-border p-5 sm:p-7">
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setStepIndex((current) => Math.max(0, current - 1))
                }
                disabled={stepIndex === 0}
                className="min-h-11"
              >
                {t("explain.back")}
              </Button>
              <Button
                type="button"
                onClick={() =>
                  setStepIndex((current) =>
                    Math.min(steps.length - 1, current + 1),
                  )
                }
                disabled={stepIndex === steps.length - 1}
                className="min-h-11"
              >
                {t("explain.next")}
              </Button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
