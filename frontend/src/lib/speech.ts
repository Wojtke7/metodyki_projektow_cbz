import type { DocumentExplanation } from "@/api/explain";
import { extractActionSteps, extractKeyFacts } from "@/lib/explanation";
import {
  cancelReverb,
  getReverbState,
  getReverbVoice,
  supportsReverb,
  synthesizeChunk,
  type ReverbVoice,
} from "@/lib/reverbSpeech";
import { getSettings } from "@/lib/settings";

const SPEECH_CHANGE_EVENT = "prostefakty:speechchange";

type SpeechState = { id: string | null; playing: boolean };
let speech: SpeechState = { id: null, playing: false };
let context: AudioContext | undefined;
let source: AudioBufferSourceNode | undefined;
let speechSessionToken = 0;

function setSpeech(id: string | null, playing = false) {
  if (speech.id === id && speech.playing === playing) return;
  speech = { id, playing };
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(SPEECH_CHANGE_EVENT));
}

function supportsBrowserSpeech(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "speechSynthesis" in window &&
    typeof window.speechSynthesis?.speak === "function" &&
    typeof window.SpeechSynthesisUtterance !== "undefined"
  );
}

function activeVoice(language: string) {
  const voice = getReverbVoice(getSettings());
  if (!voice || !supportsReverb(language) || getReverbState().type === "error")
    return null;
  return { voice, language };
}

export function isReadAloudSupported(language = "pl"): boolean {
  return supportsBrowserSpeech() || activeVoice(language) !== null;
}

export function getSpeechState() {
  return speech;
}

export function getSpeakingId(): string | null {
  return speech.id;
}

export function subscribeSpeech(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(SPEECH_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(SPEECH_CHANGE_EVENT, onChange);
}

export function speechLocaleForLanguage(language: string | undefined): string {
  if (language === "en") return "en-US";
  if (language === "uk") return "uk-UA";
  return "pl-PL";
}

/**
 * Splits long text into natural sentence chunks so browsers (especially Chromium)
 * don't silently stall mid-utterance on long explanations.
 */
export function splitSpeechChunks(text: string, maxLength = 220): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  if (normalized.length <= maxLength) return [normalized];

  const sentences = normalized.split(/(?<=[.!?…:;])\s+/);
  const chunks: string[] = [];
  let buffer = "";

  for (const sentence of sentences) {
    if (!sentence) continue;
    if (sentence.length > maxLength) {
      if (buffer) {
        chunks.push(buffer);
        buffer = "";
      }
      // Keep grouped amounts such as "1 200,50 zł" together at a chunk boundary.
      const words = sentence.split(/(?<!\d) | (?!\d|zł(?=\s|[.,]|$)|PLN\b)/u);
      let wordLine = "";
      for (const word of words) {
        const candidate = wordLine ? `${wordLine} ${word}` : word;
        if (candidate.length > maxLength && wordLine) {
          chunks.push(wordLine);
          wordLine = word;
        } else {
          wordLine = candidate;
        }
      }
      if (wordLine) chunks.push(wordLine);
      continue;
    }

    const candidate = buffer ? `${buffer} ${sentence}` : sentence;
    if (candidate.length > maxLength && buffer) {
      chunks.push(buffer);
      buffer = sentence;
    } else {
      buffer = candidate;
    }
  }

  if (buffer) chunks.push(buffer);
  return chunks;
}

export function buildExplanationSpeechText(
  explanation: DocumentExplanation,
  labels: {
    summary: string;
    explanation: string;
    actions: string;
    deadlines: string;
    amount: string;
  },
): string {
  const parts: string[] = [];
  const { summary, deadlines, amount } = extractKeyFacts(explanation);
  const steps = extractActionSteps(explanation.action_checklist);

  if (summary) {
    parts.push(`${labels.summary}. ${summary}`);
  }
  const body = explanation.explanation.trim();
  if (body) {
    parts.push(`${labels.explanation}. ${body}`);
  }
  if (amount) {
    parts.push(`${labels.amount}: ${amount}.`);
  }
  if (deadlines.length > 0) {
    parts.push(`${labels.deadlines}: ${deadlines.join(". ")}.`);
  }
  if (steps.length > 0) {
    parts.push(
      `${labels.actions}: ${steps.map((step, idx) => `${idx + 1}. ${step}`).join(" ")}`,
    );
  }

  return parts.join(" ");
}

function pickVoiceForLocale(locale: string): SpeechSynthesisVoice | null {
  if (!supportsBrowserSpeech()) return null;
  const voices = window.speechSynthesis.getVoices?.() ?? [];
  if (voices.length === 0) return null;
  const langPrefix = locale.slice(0, 2).toLowerCase();
  return (
    voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ??
    null
  );
}

function closeAudio() {
  source?.stop();
  source = undefined;
  void context?.close().catch(() => {});
  context = undefined;
  cancelReverb();
}

export function stopSpeaking() {
  speechSessionToken += 1;
  closeAudio();
  if (supportsBrowserSpeech()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser synthesis errors on teardown.
    }
  }
  setSpeech(null);
}

function speakWithBrowser(chunks: string[], language: string, token: number) {
  if (!supportsBrowserSpeech()) {
    setSpeech(null);
    return;
  }
  const locale = speechLocaleForLanguage(language);
  const voice = pickVoiceForLocale(locale);
  const speakAt = (index: number) => {
    if (token !== speechSessionToken) return;
    if (index >= chunks.length) {
      setSpeech(null);
      return;
    }

    const utterance = new window.SpeechSynthesisUtterance(chunks[index]);
    utterance.lang = locale;
    if (voice) utterance.voice = voice;
    utterance.onstart = () => {
      if (token === speechSessionToken) setSpeech(speech.id, true);
    };
    utterance.onend = () => speakAt(index + 1);
    utterance.onerror = () => {
      if (token === speechSessionToken) setSpeech(null);
    };
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      setSpeech(null);
    }
  };
  speakAt(0);
}

async function speakWithReverb(
  chunks: string[],
  language: "en" | "pl",
  voice: ReverbVoice,
  token: number,
) {
  let playing = Promise.resolve();
  let started = 0;
  try {
    // Unlock Web Audio inside the click, even when weights are still loading.
    const audio = new AudioContext();
    context = audio;
    await audio.resume();
    for (const text of chunks) {
      if (token !== speechSessionToken) return;
      const chunk = await synthesizeChunk(text, language, voice);
      await playing;
      if (token !== speechSessionToken) return;

      const buffer = audio.createBuffer(
        1,
        chunk.audio.length,
        chunk.sampleRate,
      );
      buffer.getChannelData(0).set(chunk.audio);
      const node = audio.createBufferSource();
      node.buffer = buffer;
      node.connect(audio.destination);
      node.start();
      source = node;
      started++;
      setSpeech(speech.id, true);
      playing = new Promise<void>((resolve) => {
        node.onended = () => {
          if (token === speechSessionToken) {
            source = undefined;
            setSpeech(speech.id, false);
          }
          resolve();
        };
      });
    }
    await playing;
    if (token !== speechSessionToken) return;
    closeAudio();
    setSpeech(null);
  } catch {
    // Finish the current sentence if synthesis of the next one failed.
    await playing;
    if (token !== speechSessionToken) return;
    closeAudio();
    speakWithBrowser(chunks.slice(started), language, token);
  }
}

export function speakText({
  id,
  text,
  language = "pl",
}: {
  id: string;
  text: string;
  language?: string;
}): boolean {
  const active = activeVoice(language);
  if (!active && !supportsBrowserSpeech()) return false;
  const chunks = splitSpeechChunks(text);
  if (!chunks.length) return false;

  stopSpeaking();
  setSpeech(id);
  if (active) {
    void speakWithReverb(
      chunks,
      active.language,
      active.voice,
      speechSessionToken,
    );
  } else {
    speakWithBrowser(chunks, language, speechSessionToken);
  }
  return true;
}
