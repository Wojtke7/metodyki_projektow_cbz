import {
  Check,
  Contrast,
  Globe,
  MessageCircleHeart,
  Moon,
  Music,
  SlidersHorizontal,
  Sun,
  Type,
  Volume2,
} from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import modeBaseImg from "@/assets/modes/mode-base.jpg";
import modeCustomImg from "@/assets/modes/mode-custom.svg";
import modeHomieImg from "@/assets/modes/mode-homie.jpg";
import modeSeniorImg from "@/assets/modes/mode-senior.jpg";
import { useSettings } from "@/hooks/useSettings";
import { pauseBeat, playBeat } from "@/lib/beatPlayer";
import {
  selectMode,
  updateSetting,
  type AppMode,
  type TextSize,
} from "@/lib/settings";
import {
  getReverbState,
  getReverbVoice,
  prepareReverb,
  subscribeReverb,
  supportsReverb,
} from "@/lib/reverbSpeech";
import { isReadAloudSupported, stopSpeaking } from "@/lib/speech";
import { getTheme, setTheme, subscribeTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { languages, setLanguage, type Language } from "@/translations";

const MODE_CARDS: ReadonlyArray<{
  id: AppMode;
  image: string;
  titleKey: string;
  subtitleKey: string;
  tagKeys: readonly string[];
  accentClass: string;
}> = [
  {
    id: "base",
    image: modeBaseImg,
    titleKey: "settings.modes.base.title",
    subtitleKey: "settings.modes.base.description",
    tagKeys: ["settings.tags.balanced", "settings.tags.clean"],
    accentClass: "from-sky-500/15 to-blue-500/5",
  },
  {
    id: "senior",
    image: modeSeniorImg,
    titleKey: "settings.modes.senior.title",
    subtitleKey: "settings.modes.senior.description",
    tagKeys: [
      "settings.tags.largeText",
      "settings.tags.highContrast",
      "settings.tags.readAloud",
    ],
    accentClass: "from-amber-500/15 to-sky-500/5",
  },
  {
    id: "homie",
    image: modeHomieImg,
    titleKey: "settings.modes.homie.title",
    subtitleKey: "settings.modes.homie.description",
    tagKeys: [
      "settings.tags.homieTone",
      "settings.tags.beat",
      "settings.tags.readAloud",
    ],
    accentClass: "from-emerald-500/15 to-amber-500/10",
  },
  {
    id: "custom",
    image: modeCustomImg,
    titleKey: "settings.modes.custom.title",
    subtitleKey: "settings.modes.custom.description",
    tagKeys: ["settings.tags.yourMix"],
    accentClass: "from-violet-500/15 to-blue-500/5",
  },
];

const TEXT_SIZE_OPTIONS: ReadonlyArray<{
  value: TextSize;
  labelKey: string;
  sampleClass: string;
}> = [
  {
    value: "normal",
    labelKey: "settings.textSize.normal",
    sampleClass: "text-[0.85rem]",
  },
  {
    value: "large",
    labelKey: "settings.textSize.large",
    sampleClass: "text-[1.05rem]",
  },
  {
    value: "xlarge",
    labelKey: "settings.textSize.xlarge",
    sampleClass: "text-[1.25rem]",
  },
];

const LANGUAGE_LABELS: Record<Language, { short: string; full: string }> = {
  pl: { short: "PL", full: "Polski" },
  en: { short: "EN", full: "English" },
  uk: { short: "UA", full: "Українська" },
};

function resolveCurrentLanguage(language: string | undefined): Language {
  return languages.find((item) => item === language) ?? "pl";
}

function SettingSwitch({
  id,
  checked,
  disabled = false,
  onToggle,
  ariaLabel,
}: {
  id: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  ariaLabel: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full border-2 p-0.5 transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50",
        checked
          ? "border-primary bg-primary"
          : "border-input bg-muted",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "block size-6 rounded-full shadow-xs transition-transform",
          checked
            ? "translate-x-6 bg-primary-foreground"
            : "translate-x-0 bg-foreground/80",
        )}
      />
    </button>
  );
}

export function SettingsSection() {
  const { i18n, t } = useTranslation();
  const settings = useSettings();
  const theme = useSyncExternalStore(subscribeTheme, getTheme, () => "light");
  const currentLanguage = resolveCurrentLanguage(i18n.resolvedLanguage);
  const reverb = useSyncExternalStore(subscribeReverb, getReverbState);
  const speechSupported = isReadAloudSupported(currentLanguage);
  const voice = currentLanguage === "uk" ? null : getReverbVoice(settings);
  const name = voice && t(`voice.${voice}`);

  const handleSelectMode = (mode: AppMode) => {
    const next = selectMode(mode);
    if (getReverbVoice(next) && supportsReverb(currentLanguage)) {
      prepareReverb();
    }
    if (!next.readAloud) {
      stopSpeaking();
    }
    if (next.backgroundBeat) {
      void playBeat();
    } else {
      pauseBeat();
    }
  };

  const handleToggleReadAloud = () => {
    const nextValue = !settings.readAloud;
    updateSetting("readAloud", nextValue);
    if (!nextValue) {
      stopSpeaking();
    }
  };

  const handleToggleBeat = () => {
    const nextValue = !settings.backgroundBeat;
    updateSetting("backgroundBeat", nextValue);
    if (nextValue) {
      void playBeat();
    } else {
      pauseBeat();
    }
  };

  return (
    <div className="styled-scrollbar flex min-h-0 w-full flex-1 flex-col overflow-y-auto px-1 py-2 sm:px-2 lg:px-8 lg:py-8">
      <div className="mx-auto w-full max-w-[920px] space-y-8 pb-10">
        <header className="space-y-1.5">
          <h2
            id="main-content-title"
            className="text-[1.45rem] leading-tight tracking-tight text-foreground sm:text-[1.65rem]"
          >
            {t("settings.title")}
          </h2>
          <p className="max-w-[60ch] text-[0.9rem] leading-relaxed text-muted-foreground">
            {t("settings.subtitle")}
          </p>
        </header>

        {/* Mode presets */}
        <section aria-labelledby="settings-modes-heading" className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3
              id="settings-modes-heading"
              className="text-[1.05rem] leading-snug text-foreground"
            >
              {t("settings.modes.heading")}
            </h3>
            <span className="text-[0.8rem] text-muted-foreground">
              {t("settings.modes.active", {
                mode: t(`settings.modes.${settings.mode}.title`),
              })}
            </span>
          </div>

          <div
            role="radiogroup"
            aria-labelledby="settings-modes-heading"
            className="grid grid-cols-1 gap-4 min-[440px]:grid-cols-2 xl:grid-cols-4"
          >
            {MODE_CARDS.map((card) => {
              const active = settings.mode === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleSelectMode(card.id)}
                  className={cn(
                    "group relative flex flex-col overflow-hidden rounded-[22px] border-2 bg-card text-left transition-all outline-none focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ring",
                    active
                      ? "border-primary shadow-md ring-2 ring-primary/20"
                      : "border-border hover:border-primary/50 hover:shadow-sm",
                  )}
                >
                  <div
                    className={cn(
                      "relative aspect-square w-full overflow-hidden bg-gradient-to-br",
                      card.accentClass,
                    )}
                  >
                    <img
                      src={card.image}
                      alt=""
                      draggable={false}
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute top-3 right-3 flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm"
                      >
                        <Check className="size-4 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[1rem] leading-snug font-bold text-card-foreground">
                        {t(card.titleKey)}
                      </span>
                    </div>
                    <p className="text-[0.82rem] leading-relaxed text-muted-foreground">
                      {t(card.subtitleKey)}
                    </p>
                    {card.id === voice && (
                      <span
                        role="status"
                        className="text-[0.8rem] font-bold text-card-foreground"
                      >
                        {!supportsReverb(currentLanguage) ||
                        reverb.type === "error" ? (
                          t("voice.unavailable", { name })
                        ) : reverb.type === "loading" ? (
                          <>
                            {t("voice.loading", { name, percent: reverb.percent })}
                            <progress
                              aria-label={t("voice.preparing", { name })}
                              className="mt-1 block h-1.5 w-full accent-primary"
                              value={reverb.percent}
                              max={100}
                            />
                            {reverb.bytes > 0 && (
                              <span className="font-normal text-muted-foreground">
                                {t("voice.downloaded", {
                                  mb: Math.round(reverb.bytes / 1e6),
                                })}
                              </span>
                            )}
                          </>
                        ) : reverb.type === "ready" ? (
                          t("voice.ready", { name })
                        ) : null}
                      </span>
                    )}
                    <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                      {card.tagKeys.map((tagKey) => (
                        <span
                          key={tagKey}
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-[0.7rem] font-bold",
                            active
                              ? "border-primary/40 bg-accent text-accent-foreground"
                              : "border-border bg-muted text-muted-foreground",
                          )}
                        >
                          {t(tagKey)}
                        </span>
                      ))}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {voice && (
          <p className="text-xs text-muted-foreground">
            <a
              className="underline"
              href="https://huggingface.co/software-mansion/Reverb-TTS"
              target="_blank"
              rel="noreferrer"
            >
              Reverb-TTS · Software Mansion AI Labs
            </a>
            {" · "}
            <a
              className="underline"
              href="https://creativecommons.org/licenses/by-nc/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY-NC 4.0
            </a>
          </p>
        )}

        {/* Individual customizable features */}
        <section
          aria-labelledby="settings-customize-heading"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal
                aria-hidden="true"
                className="size-5 text-primary"
              />
              <h3
                id="settings-customize-heading"
                className="text-[1.05rem] leading-snug text-foreground"
              >
                {t("settings.customize.heading")}
              </h3>
            </div>
            <p className="text-[0.78rem] text-muted-foreground">
              {t("settings.customize.autoCustomHint")}
            </p>
          </div>

          <div className="divide-y divide-border overflow-hidden rounded-[22px] border border-border bg-card">
            {/* Text size */}
            <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Type aria-hidden="true" className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[0.95rem] font-bold text-card-foreground">
                    {t("settings.textSize.title")}
                  </p>
                  <p className="text-[0.82rem] leading-relaxed text-muted-foreground">
                    {t("settings.textSize.description")}
                  </p>
                </div>
              </div>
              <div
                role="group"
                aria-label={t("settings.textSize.title")}
                className="flex shrink-0 flex-wrap gap-1.5 rounded-2xl border border-border bg-muted p-1"
              >
                {TEXT_SIZE_OPTIONS.map((option) => {
                  const selected = settings.textSize === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => updateSetting("textSize", option.value)}
                      className={cn(
                        "flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-1.5 text-[0.82rem] font-bold transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        selected
                          ? "button-primary border text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span aria-hidden="true" className={option.sampleClass}>
                        Aa
                      </span>
                      <span>{t(option.labelKey)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* High contrast */}
            <div className="flex items-center justify-between gap-4 p-4 sm:p-5">
              <label
                htmlFor="setting-high-contrast"
                className="flex min-w-0 flex-1 cursor-pointer items-start gap-3"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Contrast aria-hidden="true" className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[0.95rem] font-bold text-card-foreground">
                    {t("settings.highContrast.title")}
                  </span>
                  <span className="block text-[0.82rem] leading-relaxed text-muted-foreground">
                    {t("settings.highContrast.description")}
                  </span>
                </span>
              </label>
              <SettingSwitch
                id="setting-high-contrast"
                checked={settings.highContrast}
                ariaLabel={t("settings.highContrast.title")}
                onToggle={() =>
                  updateSetting("highContrast", !settings.highContrast)
                }
              />
            </div>

            {/* Read aloud */}
            <div className="flex items-center justify-between gap-4 p-4 sm:p-5">
              <label
                htmlFor="setting-read-aloud"
                className={cn(
                  "flex min-w-0 flex-1 items-start gap-3",
                  speechSupported ? "cursor-pointer" : "opacity-70",
                )}
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Volume2 aria-hidden="true" className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[0.95rem] font-bold text-card-foreground">
                    {t("settings.readAloud.title")}
                  </span>
                  <span className="block text-[0.82rem] leading-relaxed text-muted-foreground">
                    {speechSupported
                      ? t("settings.readAloud.description")
                      : t("settings.readAloud.unsupported")}
                  </span>
                </span>
              </label>
              <SettingSwitch
                id="setting-read-aloud"
                checked={speechSupported && settings.readAloud}
                disabled={!speechSupported}
                ariaLabel={t("settings.readAloud.title")}
                onToggle={handleToggleReadAloud}
              />
            </div>

            {/* Homie tone */}
            <div className="flex items-center justify-between gap-4 p-4 sm:p-5">
              <label
                htmlFor="setting-homie-tone"
                className="flex min-w-0 flex-1 cursor-pointer items-start gap-3"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <MessageCircleHeart aria-hidden="true" className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[0.95rem] font-bold text-card-foreground">
                    {t("settings.homieTone.title")}
                  </span>
                  <span className="block text-[0.82rem] leading-relaxed text-muted-foreground">
                    {t("settings.homieTone.description")}
                  </span>
                </span>
              </label>
              <SettingSwitch
                id="setting-homie-tone"
                checked={settings.homieTone}
                ariaLabel={t("settings.homieTone.title")}
                onToggle={() => updateSetting("homieTone", !settings.homieTone)}
              />
            </div>

            {/* Background beat */}
            <div className="flex items-center justify-between gap-4 p-4 sm:p-5">
              <label
                htmlFor="setting-background-beat"
                className="flex min-w-0 flex-1 cursor-pointer items-start gap-3"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Music aria-hidden="true" className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[0.95rem] font-bold text-card-foreground">
                    {t("settings.backgroundBeat.title")}
                  </span>
                  <span className="block text-[0.82rem] leading-relaxed text-muted-foreground">
                    {t("settings.backgroundBeat.description")}
                  </span>
                </span>
              </label>
              <SettingSwitch
                id="setting-background-beat"
                checked={settings.backgroundBeat}
                ariaLabel={t("settings.backgroundBeat.title")}
                onToggle={handleToggleBeat}
              />
            </div>
          </div>
        </section>

        {/* General preferences (Theme + Language moved from Header) */}
        <section
          aria-labelledby="settings-general-heading"
          className="space-y-4"
        >
          <h3
            id="settings-general-heading"
            className="text-[1.05rem] leading-snug text-foreground"
          >
            {t("settings.general.heading")}
          </h3>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Theme card */}
            <div className="flex flex-col justify-between gap-4 rounded-[22px] border border-border bg-card p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  {theme === "dark" ? (
                    <Moon aria-hidden="true" className="size-5" />
                  ) : (
                    <Sun aria-hidden="true" className="size-5" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-[0.95rem] font-bold text-card-foreground">
                    {t("settings.appearance.title")}
                  </p>
                  <p className="text-[0.82rem] leading-relaxed text-muted-foreground">
                    {t("settings.appearance.description")}
                  </p>
                </div>
              </div>
              <div
                role="group"
                aria-label={t("settings.appearance.title")}
                className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-muted p-1"
              >
                <button
                  type="button"
                  aria-pressed={theme === "light"}
                  onClick={() => setTheme("light")}
                  className={cn(
                    "flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-[0.85rem] font-bold transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    theme === "light"
                      ? "button-primary border text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Sun aria-hidden="true" className="size-4 shrink-0" />
                  <span>{t("settings.appearance.light")}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={theme === "dark"}
                  onClick={() => setTheme("dark")}
                  className={cn(
                    "flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-[0.85rem] font-bold transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    theme === "dark"
                      ? "button-primary border text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Moon aria-hidden="true" className="size-4 shrink-0" />
                  <span>{t("settings.appearance.dark")}</span>
                </button>
              </div>
            </div>

            {/* Language card */}
            <div className="flex flex-col justify-between gap-4 rounded-[22px] border border-border bg-card p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Globe aria-hidden="true" className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[0.95rem] font-bold text-card-foreground">
                    {t("language.label")}
                  </p>
                  <p className="text-[0.82rem] leading-relaxed text-muted-foreground">
                    {t("settings.language.description")}
                  </p>
                </div>
              </div>
              <div
                role="group"
                aria-label={t("language.label")}
                className="grid grid-cols-3 gap-1.5 rounded-2xl border border-border bg-muted p-1"
              >
                {languages.map((code) => {
                  const selected = currentLanguage === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      lang={code}
                      aria-pressed={selected}
                      onClick={() => setLanguage(code)}
                      className={cn(
                        "flex min-h-11 flex-col items-center justify-center rounded-xl px-2 py-1.5 text-[0.82rem] font-bold transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        selected
                          ? "button-primary border text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span>{LANGUAGE_LABELS[code].full}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
