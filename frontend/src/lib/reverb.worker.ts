import {
  createOpfsCache,
  createTextToSpeech,
  initRunntime,
  models,
} from "runntime/zoo";
import tgpu from "typegpu";

import cj from "@/assets/voices/cj.json";
import senior from "@/assets/voices/senior.json";
import { normalizeReverbText } from "./reverbText";
import type { ReverbRequest, ReverbResponse } from "./reverbSpeech";

const voices = {
  homie: { ...cj, codes: Int32Array.from(cj.codes) },
  senior: { ...senior, codes: Int32Array.from(senior.codes) },
};
const worker = self as unknown as {
  postMessage(message: ReverbResponse, transfer?: Transferable[]): void;
  onmessage: (event: MessageEvent<ReverbRequest>) => void;
};

async function loadModel() {
  const root = await tgpu.init({
    device: { optionalFeatures: ["subgroups", "shader-f16"] },
  });
  initRunntime(root);
  void root.device.lost.then(() => worker.postMessage({ type: "error" }));

  const model = models.textToSpeech.REVERB.INT4;
  const revision = "9e9eb5673cded5a27d7731cbe52c7c9ff568e2b2";
  let bytes = 0;
  let progress = 0;
  const tts = await createTextToSpeech(
    {
      ...model,
      modelPath: model.modelPath.replace("/main/", `/${revision}/`),
      tokenizerPath: model.tokenizerPath.replace("/main/", `/${revision}/`),
    },
    {
      cache: await createOpfsCache("prostefakty-reverb-v1"),
      onBytes(size) {
        bytes += size;
      },
      onProgress(_, done, total) {
        const percent = Math.min(99, Math.floor((100 * done) / total));
        if (percent > progress) {
          progress = percent;
          worker.postMessage({ type: "loading", percent, bytes });
        }
      },
    },
  );
  worker.postMessage({ type: "ready" });
  return tts;
}

const model = loadModel();
void model.catch(() => worker.postMessage({ type: "error" }));

let latestId = 0;
worker.onmessage = async ({ data }) => {
  latestId = data.id;
  if (data.type === "cancel") return;
  try {
    const tts = await model;
    if (data.id !== latestId) return;
    const { language, text, id, voice } = data;
    // Keep the original reference transcript when switching target language.
    const spoken = normalizeReverbText(text, language);
    const audio = await tts.synthesize(spoken, { ...voices[voice], language });
    if (id !== latestId) return;
    // Leave headroom for mixing with the instrumental.
    const peak = audio.reduce(
      (max, value) => Math.max(max, Math.abs(value)),
      0,
    );
    if (!Number.isFinite(peak) || peak === 0)
      throw new Error("Invalid speech audio");
    if (peak > 0.9) {
      const gain = 0.9 / peak;
      for (let i = 0; i < audio.length; i++) audio[i] *= gain;
    }
    worker.postMessage(
      { type: "audio", id, audio, sampleRate: tts.sampleRate },
      [audio.buffer],
    );
  } catch {
    if (data.id === latestId) worker.postMessage({ type: "error" });
  }
};
