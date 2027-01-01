import { useSyncExternalStore } from "react";

import { getBeatState, subscribeBeat } from "@/lib/beatPlayer";
import {
  DEFAULT_SETTINGS,
  getSettings,
  subscribeSettings,
} from "@/lib/settings";
import { getSpeechState, subscribeSpeech } from "@/lib/speech";

export function useSettings() {
  return useSyncExternalStore(
    subscribeSettings,
    getSettings,
    () => DEFAULT_SETTINGS,
  );
}

export function useSpeech() {
  return useSyncExternalStore(subscribeSpeech, getSpeechState, getSpeechState);
}

export function useBeatPlayerState() {
  return useSyncExternalStore(subscribeBeat, getBeatState, getBeatState);
}
