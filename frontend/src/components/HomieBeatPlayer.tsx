import { Disc3, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  useBeatPlayerState,
  useSettings,
  useSpeakingId,
} from "@/hooks/useSettings";
import {
  pauseBeat,
  setBeatDucked,
  syncBeatMetadata,
  toggleBeatMute,
  toggleBeatPlayback,
} from "@/lib/beatPlayer";
import { cn } from "@/lib/utils";

export function HomieBeatPlayer() {
  const { t } = useTranslation();
  const settings = useSettings();
  const speakingId = useSpeakingId();
  const beat = useBeatPlayerState();

  const title = t("settings.beatPlayer.title");

  useEffect(() => {
    setBeatDucked(speakingId !== null);
  }, [speakingId]);

  useEffect(() => {
    if (beat.isPlaying) {
      syncBeatMetadata(title);
    }
  }, [beat.isPlaying, title]);

  useEffect(() => {
    if (!settings.backgroundBeat) {
      pauseBeat();
    }
  }, [settings.backgroundBeat]);

  if (!settings.backgroundBeat) return null;

  return (
    <aside
      aria-label={t("settings.beatPlayer.label")}
      className="glass-surface fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 z-30 flex items-center gap-1.5 rounded-full py-1.5 pr-1.5 pl-3 sm:right-5 lg:top-auto lg:right-8 lg:bottom-6"
    >
      <Disc3
        aria-hidden="true"
        className={cn(
          "size-4 shrink-0 text-primary",
          beat.isPlaying && !beat.isMuted && "animate-spin",
        )}
        style={{ animationDuration: "4s" }}
      />
      <div className="hidden max-w-[210px] min-w-0 flex-col leading-tight sm:flex">
        <span
          title={t("settings.beatPlayer.title")}
          className="truncate text-[0.72rem] font-bold text-foreground"
        >
          {t("settings.beatPlayer.title")}
        </span>
        <span className="truncate text-[0.62rem] text-muted-foreground">
          {beat.isPlaying
            ? beat.isDucked
              ? t("settings.beatPlayer.ducked")
              : t("settings.beatPlayer.playing")
            : t("settings.beatPlayer.paused")}
        </span>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={
          beat.isPlaying
            ? t("settings.beatPlayer.pause")
            : t("settings.beatPlayer.play")
        }
        aria-pressed={beat.isPlaying}
        onClick={toggleBeatPlayback}
        className="size-8 shrink-0 rounded-full"
      >
        {beat.isPlaying ? (
          <Pause aria-hidden="true" className="size-4" />
        ) : (
          <Play aria-hidden="true" className="size-4" />
        )}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={
          beat.isMuted
            ? t("settings.beatPlayer.unmute")
            : t("settings.beatPlayer.mute")
        }
        aria-pressed={beat.isMuted}
        onClick={toggleBeatMute}
        className="size-8 shrink-0 rounded-full"
      >
        {beat.isMuted ? (
          <VolumeX aria-hidden="true" className="size-4" />
        ) : (
          <Volume2 aria-hidden="true" className="size-4" />
        )}
      </Button>
    </aside>
  );
}
