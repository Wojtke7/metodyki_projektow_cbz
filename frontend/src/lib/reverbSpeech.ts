import type { AppSettings } from "./settings";

type ReverbLanguage = "en" | "pl";
export type ReverbVoice = "homie" | "senior";

export function getReverbVoice(settings: AppSettings): ReverbVoice | null {
  if (!settings.readAloud) return null;
  if (settings.mode === "senior") return "senior";
  return settings.homieTone ? "homie" : null;
}

export type ReverbRequest =
  | {
      type: "speak";
      id: number;
      text: string;
      language: ReverbLanguage;
      voice: ReverbVoice;
    }
  | { type: "cancel"; id: number };

type AudioChunk = {
  type: "audio";
  id: number;
  audio: Float32Array;
  sampleRate: number;
};
type LoadState =
  | { type: "ready" | "error" }
  | { type: "loading"; percent: number; bytes: number };
export type ReverbResponse = LoadState | AudioChunk;

const listeners = new Set<() => void>();
let state: LoadState | { type: "idle" } = { type: "idle" };
let worker: Worker | undefined;
let idleTimer: number | undefined;
let requestId = 0;
let pending:
  | {
      resolve: (chunk: AudioChunk) => void;
      reject: () => void;
    }
  | undefined;

export function getReverbState() {
  return state;
}

export function subscribeReverb(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setState(next: typeof state) {
  state = next;
  for (const listener of listeners) listener();
}

export function supportsReverb(language: string): language is ReverbLanguage {
  return (
    (language === "en" || language === "pl") &&
    typeof window !== "undefined" &&
    !!window.navigator?.gpu &&
    typeof Worker !== "undefined" &&
    typeof AudioContext !== "undefined"
  );
}

export function releaseReverb(failed = false) {
  window.clearTimeout(idleTimer);
  worker?.terminate();
  worker = undefined;
  pending?.reject();
  pending = undefined;
  setState({ type: failed ? "error" : "idle" });
}

function releaseWhenIdle() {
  window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => releaseReverb(), 5 * 60_000);
}

export function prepareReverb() {
  if (worker) return;
  setState({ type: "loading", percent: 0, bytes: 0 });
  try {
    const current = new Worker(new URL("./reverb.worker.ts", import.meta.url), {
      type: "module",
    });
    worker = current;
    current.onerror = current.onmessageerror = () => {
      if (worker === current) releaseReverb(true);
    };
    current.onmessage = ({ data }: MessageEvent<ReverbResponse>) => {
      if (worker !== current) return;
      if (data.type === "error") {
        releaseReverb(true);
      } else if (data.type === "audio") {
        if (data.id !== requestId) return;
        pending?.resolve(data);
        pending = undefined;
      } else {
        setState(data);
        if (data.type === "ready" && !pending) releaseWhenIdle();
      }
    };
  } catch {
    releaseReverb(true);
  }
}

export function cancelReverb() {
  if (!worker) return;
  if (pending) {
    worker.postMessage({
      type: "cancel",
      id: ++requestId,
    } satisfies ReverbRequest);
    pending.reject();
    pending = undefined;
  }
  if (state.type === "ready") releaseWhenIdle();
}

// The speech controller requests at most one chunk ahead of playback.
export function synthesizeChunk(
  text: string,
  language: ReverbLanguage,
  voice: ReverbVoice,
) {
  prepareReverb();
  window.clearTimeout(idleTimer);
  return new Promise<AudioChunk>((resolve, reject) => {
    if (!worker) return reject();
    pending = { resolve, reject };
    worker.postMessage({
      type: "speak",
      id: ++requestId,
      text,
      language,
      voice,
    } satisfies ReverbRequest);
  });
}
