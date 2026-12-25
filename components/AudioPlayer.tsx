"use client";

import { useRef, useState } from "react";
import {
  type ActivityRecorder,
  type MeaningfulActivity,
} from "@/components/MeaningfulActivityBehavior";

type AudioPlayerProps = {
  src: string;
  meaningfulActivity?: MeaningfulActivity;
  recordActivity?: ActivityRecorder;
};

export function AudioPlayer({
  src,
  meaningfulActivity,
  recordActivity,
}: AudioPlayerProps) {
  const [message, setMessage] = useState<string | null>(null);
  const recorded = useRef(false);
  const listenedSeconds = useRef(0);
  const previousTime = useRef<number | null>(null);

  return (
    <div className="space-y-2">
      <audio
        className="w-full"
        controls
        onError={() => {
          setMessage(
            navigator.onLine
              ? "This recording is not available right now."
              : "This recording is only available online.",
          );
        }}
        onPlay={(event) => {
          previousTime.current = event.currentTarget.currentTime;
        }}
        onTimeUpdate={(event) => {
          if (!meaningfulActivity || !recordActivity || recorded.current) {
            return;
          }

          const currentTime = event.currentTarget.currentTime;
          const previous = previousTime.current;
          previousTime.current = currentTime;

          // Count actual playback in small increments. Large jumps (seeking) do
          // not contribute toward the 15-second threshold.
          if (previous !== null) {
            const elapsed = currentTime - previous;
            if (elapsed > 0 && elapsed <= 2) {
              listenedSeconds.current += elapsed;
            }
          }

          if (listenedSeconds.current >= 15) {
            recorded.current = true;
            void recordActivity(meaningfulActivity);
          }
        }}
        preload="none"
        src={src}
      >
        This recording is only available online.
      </audio>
      {message ? <p className="text-sm text-slate-500">{message}</p> : null}
    </div>
  );
}
