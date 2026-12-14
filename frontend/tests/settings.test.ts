import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import {
  getExplanationTone,
  getSettings,
  initializeSettings,
  selectMode,
  subscribeSettings,
  updateSetting,
} from "../src/lib/settings";

describe("app mode & accessibility settings", () => {
  let browser: EventTarget;
  let values: Map<string, string>;
  let classes: Set<string>;
  let dataset: Record<string, string>;
  let cleanup: (() => void) | undefined;
  let storageBlocked: boolean;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    "document",
  );

  beforeEach(() => {
    browser = new EventTarget();
    values = new Map();
    classes = new Set();
    dataset = {};
    storageBlocked = false;

    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: Object.assign(browser, {
        localStorage: {
          getItem(key: string) {
            if (storageBlocked) throw new Error("Storage unavailable");
            return values.get(key) ?? null;
          },
          setItem(key: string, value: string) {
            if (storageBlocked) throw new Error("Storage unavailable");
            values.set(key, value);
          },
        },
      }),
    });

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        documentElement: {
          dataset,
          classList: {
            contains: (name: string) => classes.has(name),
            toggle(name: string, active: boolean) {
              if (active) classes.add(name);
              else classes.delete(name);
            },
          },
        },
      },
    });
  });

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    if (originalWindow)
      Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (originalDocument)
      Object.defineProperty(globalThis, "document", originalDocument);
    else Reflect.deleteProperty(globalThis, "document");
  });

  test("defaults to base mode with standard typography and contrast", () => {
    cleanup = initializeSettings();
    const settings = getSettings();
    expect(settings).toEqual({
      mode: "base",
      textSize: "normal",
      highContrast: false,
      readAloud: false,
      homieTone: false,
      backgroundBeat: false,
    });
    expect(classes.has("high-contrast")).toBe(false);
    expect(dataset.textSize).toBe("normal");
    expect(dataset.vibe).toBe("default");
  });

  test("senior mode turns on large text, high contrast, and read aloud together", () => {
    cleanup = initializeSettings();
    selectMode("senior");

    const settings = getSettings();
    expect(settings).toEqual({
      mode: "senior",
      textSize: "large",
      highContrast: true,
      readAloud: true,
      homieTone: false,
      backgroundBeat: false,
    });
    expect(classes.has("high-contrast")).toBe(true);
    expect(dataset.textSize).toBe("large");
    expect(dataset.mode).toBe("senior");
    expect(dataset.vibe).toBe("default");
    expect(getExplanationTone(settings)).toBe("default");
  });

  test("homie mode enables homie tone, background beat, read aloud, and warm vibe", () => {
    cleanup = initializeSettings();
    selectMode("homie");

    const settings = getSettings();
    expect(settings.mode).toBe("homie");
    expect(settings.homieTone).toBe(true);
    expect(settings.backgroundBeat).toBe(true);
    expect(settings.readAloud).toBe(true);
    expect(dataset.vibe).toBe("homie");
    expect(getExplanationTone(settings)).toBe("homie");
  });

  test("tweaking any individual setting auto-switches to custom mode", () => {
    cleanup = initializeSettings();
    selectMode("senior");
    updateSetting("homieTone", true);

    const settings = getSettings();
    expect(settings.mode).toBe("custom");
    expect(settings.textSize).toBe("large");
    expect(settings.highContrast).toBe(true);
    expect(settings.homieTone).toBe(true);
    // High contrast wins over homie visual vibe to preserve WCAG AAA readability
    expect(dataset.vibe).toBe("default");
  });

  test("persists selection and restores it after reload", () => {
    cleanup = initializeSettings();
    selectMode("senior");
    updateSetting("textSize", "xlarge");
    cleanup();

    cleanup = initializeSettings();
    expect(getSettings().mode).toBe("custom");
    expect(getSettings().textSize).toBe("xlarge");
    expect(getSettings().highContrast).toBe(true);
    expect(getSettings().readAloud).toBe(true);
  });

  test("falls back safely on corrupted localStorage or blocked storage", () => {
    values.set("prostefakty-settings", "{invalid-json");
    cleanup = initializeSettings();
    expect(getSettings().mode).toBe("base");
    cleanup();

    storageBlocked = true;
    cleanup = initializeSettings();
    selectMode("senior");
    expect(getSettings().mode).toBe("senior");
  });

  test("notifies subscribers on change and syncs cross-tab storage events", () => {
    cleanup = initializeSettings();
    const observed: string[] = [];
    const unsubscribe = subscribeSettings(() =>
      observed.push(getSettings().mode),
    );

    selectMode("homie");
    values.set(
      "prostefakty-settings",
      JSON.stringify({ mode: "senior", textSize: "large", highContrast: true, readAloud: true }),
    );
    browser.dispatchEvent(new Event("storage"));

    unsubscribe();
    selectMode("base");
    expect(observed).toEqual(["homie", "senior"]);
  });
});
