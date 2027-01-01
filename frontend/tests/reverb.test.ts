import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import {
  cancelReverb,
  getReverbState,
  getReverbVoice,
  prepareReverb,
  releaseReverb,
  synthesizeChunk,
  type ReverbRequest,
  type ReverbResponse,
} from "../src/lib/reverbSpeech";
import { normalizeReverbText } from "../src/lib/reverbText";
import { DEFAULT_SETTINGS, MODE_PRESETS } from "../src/lib/settings";
import { splitSpeechChunks } from "../src/lib/speech";

test("selects the Senior voice only in Senior mode and keeps custom Homie narration", () => {
  expect(getReverbVoice(DEFAULT_SETTINGS)).toBeNull();
  expect(getReverbVoice({ ...MODE_PRESETS.senior, mode: "senior" })).toBe(
    "senior",
  );
  expect(getReverbVoice({ ...MODE_PRESETS.senior, mode: "custom" })).toBeNull();
  expect(getReverbVoice({ ...MODE_PRESETS.homie, mode: "homie" })).toBe(
    "homie",
  );
  expect(getReverbVoice({ ...MODE_PRESETS.homie, mode: "custom" })).toBe(
    "homie",
  );
  expect(
    getReverbVoice({ ...MODE_PRESETS.homie, mode: "custom", readAloud: false }),
  ).toBeNull();
});

test("reads dates, amounts and reference digits in the target language", () => {
  const polish = normalizeReverbText(
    "AB-1234/26. Termin: 30.11.2026. Kwota 1 200,50 zł.",
    "pl",
  );
  expect(polish).toContain("jeden dwa trzy cztery ukośnik dwa sześć");
  expect(polish).toContain(
    "trzydziestego listopada dwa tysiące dwudziestego szóstego",
  );
  expect(polish).toContain("tysiąc dwieście złotych pięćdziesiąt groszy");
  const english = normalizeReverbText(
    "AB-1234/26. Pay $120 by November 30, 2026.",
    "en",
  );
  expect(english).toContain("one two three four slash two six");
  expect(english).toContain("one hundred twenty dollars");
  expect(english).toContain("November thirtieth");
});

test("keeps grouped amounts intact across chunk boundaries", () => {
  const text = "Wpłać teraz 1 200,50 zł na konto";
  const chunks = splitSpeechChunks(text, 14);
  expect(chunks.join(" ")).toBe(text);
  expect(chunks.some((chunk) => chunk.includes("1 200,50 zł"))).toBe(true);
});

describe("Reverb worker lifecycle", () => {
  const globals = ["window", "Worker"] as const;
  const originals = globals.map((key) =>
    Object.getOwnPropertyDescriptor(globalThis, key),
  );
  const workers: TestWorker[] = [];

  class TestWorker {
    messages: ReverbRequest[] = [];
    terminated = false;
    onmessage!: (event: { data: ReverbResponse }) => void;

    constructor() {
      workers.push(this);
    }

    postMessage(message: ReverbRequest) {
      this.messages.push(message);
    }

    terminate() {
      this.terminated = true;
    }
  }

  beforeEach(() => {
    workers.length = 0;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { setTimeout, clearTimeout },
    });
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      value: TestWorker,
    });
  });

  afterEach(() => {
    releaseReverb();
    globals.forEach((key, index) => {
      const original = originals[index];
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  });

  test("shares one load and discards late audio after Stop", async () => {
    prepareReverb();
    const first = synthesizeChunk("First", "en", "homie").catch(
      () => "cancelled",
    );
    const worker = workers[0];
    const oldId = worker.messages[0].id;
    cancelReverb();
    expect(await first).toBe("cancelled");
    const next = synthesizeChunk("Drugi", "pl", "senior");
    expect(workers).toHaveLength(1);
    expect(worker.messages[0]).toMatchObject({
      voice: "homie",
      language: "en",
    });
    expect(worker.messages.at(-1)).toMatchObject({
      voice: "senior",
      language: "pl",
    });
    const newId = worker.messages.at(-1)!.id;
    const audio = new Float32Array([0.1]);
    worker.onmessage({
      data: { type: "audio", id: oldId, audio, sampleRate: 24000 },
    });
    worker.onmessage({
      data: { type: "audio", id: newId, audio, sampleRate: 24000 },
    });
    expect((await next).id).toBe(newId);
  });

  test("releases a failed worker and allows another Homie activation", async () => {
    const loading = synthesizeChunk("Hello", "en", "senior").catch(
      () => "failed",
    );
    workers[0].onmessage({ data: { type: "error" } });
    expect(await loading).toBe("failed");
    expect(workers[0].terminated).toBe(true);
    expect(getReverbState().type).toBe("error");
    prepareReverb();
    workers[0].onmessage({ data: { type: "ready" } });
    expect(getReverbState().type).toBe("loading");
    workers[1].onmessage({ data: { type: "ready" } });
    expect(getReverbState().type).toBe("ready");
  });
});
