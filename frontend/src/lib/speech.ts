import type { DocumentExplanation } from "@/api/explain";
import { extractActionSteps, extractKeyFacts } from "@/lib/explanation";

const SPEECH_CHANGE_EVENT = "prostefakty:speechchange";

let activeSpeechId: string | null = null;
let speechSessionToken = 0;

function notifySpeechChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(SPEECH_CHANGE_EVENT));
}

export function isReadAloudSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "speechSynthesis" in window &&
    typeof window.speechSynthesis?.speak === "function" &&
    typeof window.SpeechSynthesisUtterance !== "undefined"
  );
}

export function getSpeakingId(): string | null {
  return activeSpeechId;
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
      const words = sentence.split(" ");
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
  if (!isReadAloudSupported()) return null;
  const voices = window.speechSynthesis.getVoices?.() ?? [];
  if (voices.length === 0) return null;
  const langPrefix = locale.slice(0, 2).toLowerCase();
  return (
    voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ??
    null
  );
}

export function stopSpeaking() {
  speechSessionToken += 1;
  if (isReadAloudSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser synthesis errors on teardown.
    }
  }
  if (activeSpeechId !== null) {
    activeSpeechId = null;
    notifySpeechChange();
  }
}

export function speakText({
  id,
  text,
  language,
}: {
  id: string;
  text: string;
  language?: string;
}): boolean {
  if (!isReadAloudSupported()) return false;
  const chunks = splitSpeechChunks(text);
  if (chunks.length === 0) return false;

  speechSessionToken += 1;
  const token = speechSessionToken;

  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore cancel errors before starting fresh speech.
  }

  const locale = speechLocaleForLanguage(language);
  const voice = pickVoiceForLocale(locale);

  activeSpeechId = id;
  notifySpeechChange();

  const speakAt = (index: number) => {
    if (token !== speechSessionToken) return;
    if (index >= chunks.length) {
      if (activeSpeechId === id) {
        activeSpeechId = null;
        notifySpeechChange();
      }
      return;
    }

    const utterance = new window.SpeechSynthesisUtterance(chunks[index]);
    utterance.lang = locale;
    if (voice) utterance.voice = voice;
    utterance.onend = () => speakAt(index + 1);
    utterance.onerror = () => {
      if (token === speechSessionToken && activeSpeechId === id) {
        activeSpeechId = null;
        notifySpeechChange();
      }
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      if (token === speechSessionToken && activeSpeechId === id) {
        activeSpeechId = null;
        notifySpeechChange();
      }
    }
  };

  speakAt(0);
  return true;
}
