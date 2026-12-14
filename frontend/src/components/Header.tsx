import { PanelLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

import { BrandPenIcon } from "@/components/BrandPenIcon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type HeaderProps = {
  documentsOpen?: boolean;
  onOpenDocuments?: () => void;
};

export function Header({
  documentsOpen = false,
  onOpenDocuments,
}: HeaderProps) {
  const { t } = useTranslation();

  return (
    <header className="shrink-0 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 sm:px-5 lg:hidden">
      <div className="flex min-h-14 items-center justify-between gap-2 py-1">
        <div className="flex min-w-0 items-center gap-2">
          {onOpenDocuments && (
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t("header.showDocuments")}
              aria-expanded={documentsOpen}
              aria-controls="document-drawer"
              onClick={onOpenDocuments}
              className="size-[44px] rounded-2xl"
            >
              <PanelLeft aria-hidden="true" className="size-5" />
            </Button>
          )}
          <h1 className="flex min-w-0 items-center gap-1.5 font-logo text-[1.5rem] leading-none font-normal tracking-tight text-foreground select-none min-[360px]:text-[1.7rem] sm:gap-2 sm:text-[2rem]">
            <BrandPenIcon
              className={cn(
                "size-8 shrink-0 sm:size-10",
                onOpenDocuments && "hidden min-[400px]:block",
              )}
            />
            <span className="truncate">{t("appName")}</span>
          </h1>
        </div>
      </div>
    </header>
  );
}
