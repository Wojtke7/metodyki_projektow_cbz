export type AppMode = "base" | "senior" | "homie" | "custom";
export type TextSize = "normal" | "large" | "xlarge";
export type ExplanationTone = "default" | "homie";

export type ModeSettings = {
  textSize: TextSize;
  highContrast: boolean;
  readAloud: boolean;
  homieTone: boolean;
  backgroundBeat: boolean;
};

export type AppSettings = ModeSettings & {
  mode: AppMode;
};

export const MODE_PRESETS: Record<Exclude<AppMode, "custom">, ModeSettings> = {
  base: {
    textSize: "normal",
    highContrast: false,
    readAloud: false,
    homieTone: false,
    backgroundBeat: false,
  },
  senior: {
    textSize: "large",
    highContrast: true,
    readAloud: true,
    homieTone: false,
    backgroundBeat: false,
  },
  homie: {
    textSize: "normal",
    highContrast: false,
    readAloud: true,
    homieTone: true,
    backgroundBeat: true,
  },
};

export const DEFAULT_SETTINGS: AppSettings = {
  mode: "base",
  ...MODE_PRESETS.base,
};

const STORAGE_KEY = "prostefakty-settings";
const CHANGE_EVENT = "prostefakty:settingschange";

let currentSettings: AppSettings = { ...DEFAULT_SETTINGS };

function isAppMode(value: unknown): value is AppMode {
  return (
    value === "base" ||
    value === "senior" ||
    value === "homie" ||
    value === "custom"
  );
}

function isTextSize(value: unknown): value is TextSize {
  return value === "normal" || value === "large" || value === "xlarge";
}

function parseSettings(raw: string | null): AppSettings {
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<AppSettings> | null;
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_SETTINGS };

    const mode: AppMode = isAppMode(parsed.mode) ? parsed.mode : "base";
    const fallback = mode === "custom" ? MODE_PRESETS.base : MODE_PRESETS[mode];

    return {
      mode,
      textSize: isTextSize(parsed.textSize)
        ? parsed.textSize
        : fallback.textSize,
      highContrast:
        typeof parsed.highContrast === "boolean"
          ? parsed.highContrast
          : fallback.highContrast,
      readAloud:
        typeof parsed.readAloud === "boolean"
          ? parsed.readAloud
          : fallback.readAloud,
      homieTone:
        typeof parsed.homieTone === "boolean"
          ? parsed.homieTone
          : fallback.homieTone,
      backgroundBeat:
        typeof parsed.backgroundBeat === "boolean"
          ? parsed.backgroundBeat
          : fallback.backgroundBeat,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function readStoredSettings(): AppSettings {
  if (typeof window === "undefined") return { ...DEFAULT_SETTINGS };
  try {
    return parseSettings(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function persistSettings(settings: AppSettings) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Keep session settings even if localStorage is unavailable.
  }
}

function applySettingsToDom(settings: AppSettings) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("high-contrast", settings.highContrast);
  if (root.dataset) {
    root.dataset.mode = settings.mode;
    root.dataset.textSize = settings.textSize;
    root.dataset.vibe =
      settings.homieTone && !settings.highContrast ? "homie" : "default";
  }
}

function notifySettingsChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function initializeSettings() {
  currentSettings = readStoredSettings();
  applySettingsToDom(currentSettings);
  notifySettingsChanged();

  if (typeof window === "undefined") return () => {};

  const onStorage = (event: Event) => {
    if (
      "key" in event &&
      event.key !== null &&
      event.key !== STORAGE_KEY
    ) {
      return;
    }
    currentSettings = readStoredSettings();
    applySettingsToDom(currentSettings);
    notifySettingsChanged();
  };

  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener("storage", onStorage);
  };
}

export function getSettings(): AppSettings {
  return currentSettings;
}

export function getExplanationTone(settings: AppSettings = currentSettings): ExplanationTone {
  return settings.homieTone ? "homie" : "default";
}

export function subscribeSettings(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CHANGE_EVENT, onChange);
}

export function selectMode(mode: AppMode): AppSettings {
  const next: AppSettings =
    mode === "custom"
      ? { ...currentSettings, mode: "custom" }
      : { mode, ...MODE_PRESETS[mode] };
  currentSettings = next;
  persistSettings(next);
  applySettingsToDom(next);
  notifySettingsChanged();
  return next;
}

export function updateSetting<K extends keyof ModeSettings>(
  key: K,
  value: ModeSettings[K],
): AppSettings {
  const next: AppSettings = {
    ...currentSettings,
    [key]: value,
    mode: "custom",
  };
  currentSettings = next;
  persistSettings(next);
  applySettingsToDom(next);
  notifySettingsChanged();
  return next;
}
