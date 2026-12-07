import homieArtworkUrl from "@/assets/modes/mode-homie.jpg";
import homieBeatUrl from "@/assets/proste-fakty-instrumental.mp3";
import i18n from "@/translations";

const BEAT_CHANGE_EVENT = "prostefakty:beatchange";
const BASE_VOLUME = 0.24;
const DUCKED_VOLUME = 0.06;

export type BeatPlayerState = {
  isPlaying: boolean;
  isMuted: boolean;
  isDucked: boolean;
  autoplayBlocked: boolean;
};

let audioElement: HTMLAudioElement | null = null;
let state: BeatPlayerState = {
  isPlaying: false,
  isMuted: false,
  isDucked: false,
  autoplayBlocked: false,
};

function notifyBeatChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(BEAT_CHANGE_EVENT));
}

function updateState(partial: Partial<BeatPlayerState>) {
  const next = { ...state, ...partial };
  if (
    next.isPlaying === state.isPlaying &&
    next.isMuted === state.isMuted &&
    next.isDucked === state.isDucked &&
    next.autoplayBlocked === state.autoplayBlocked
  ) {
    return;
  }
  state = next;
  notifyBeatChange();
}

function targetVolume(): number {
  if (state.isMuted) return 0;
  return state.isDucked ? DUCKED_VOLUME : BASE_VOLUME;
}

function ensureAudio(): HTMLAudioElement | null {
  if (typeof window === "undefined" || typeof Audio === "undefined") {
    return null;
  }
  if (!audioElement) {
    const audio = new Audio(homieBeatUrl);
    audio.loop = true;
    audio.preload = "none";
    audio.volume = targetVolume();
    audio.addEventListener("play", () => {
      updateState({ isPlaying: true, autoplayBlocked: false });
    });
    audio.addEventListener("pause", () => {
      updateState({ isPlaying: false });
    });
    audioElement = audio;
  }
  return audioElement;
}

export function getBeatState(): BeatPlayerState {
  return state;
}

export function subscribeBeat(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(BEAT_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(BEAT_CHANGE_EVENT, onChange);
}

export function syncBeatMetadata(title?: string) {
  if (
    typeof navigator === "undefined" ||
    !("mediaSession" in navigator) ||
    typeof MediaMetadata === "undefined"
  ) {
    return;
  }
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: title ?? i18n.t("settings.beatPlayer.title"),
      artwork: [{ src: homieArtworkUrl, type: "image/jpeg" }],
    });
  } catch {
    // Ignore browsers with partial MediaSession support.
  }
}

export async function playBeat(): Promise<boolean> {
  const audio = ensureAudio();
  if (!audio) return false;
  audio.volume = targetVolume();
  try {
    await audio.play();
    syncBeatMetadata();
    updateState({ isPlaying: true, autoplayBlocked: false });
    return true;
  } catch {
    updateState({ isPlaying: false, autoplayBlocked: true });
    return false;
  }
}

export function pauseBeat() {
  if (!audioElement) {
    updateState({ isPlaying: false, autoplayBlocked: false });
    return;
  }
  audioElement.pause();
  updateState({ isPlaying: false, autoplayBlocked: false });
}

export function toggleBeatPlayback() {
  if (state.isPlaying) {
    pauseBeat();
  } else {
    void playBeat();
  }
}

export function toggleBeatMute() {
  const nextMuted = !state.isMuted;
  updateState({ isMuted: nextMuted });
  if (audioElement) {
    audioElement.volume = nextMuted
      ? 0
      : state.isDucked
        ? DUCKED_VOLUME
        : BASE_VOLUME;
  }
}

export function setBeatDucked(ducked: boolean) {
  if (state.isDucked === ducked) return;
  updateState({ isDucked: ducked });
  if (audioElement) {
    audioElement.volume = state.isMuted
      ? 0
      : ducked
        ? DUCKED_VOLUME
        : BASE_VOLUME;
  }
}
