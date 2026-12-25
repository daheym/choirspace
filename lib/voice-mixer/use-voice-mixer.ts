"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  MultiTrackTransport,
  type TransportLoop,
} from "@/lib/voice-mixer/multi-track-transport";
import type { VoiceMixerTrack } from "@/lib/voice-mixer/model";

export function useVoiceMixer(tracks: readonly VoiceMixerTrack[]) {
  const disposeTimerRef = useRef<number | null>(null);
  const [transport] = useState(() => new MultiTrackTransport());
  const [, forceRender] = useReducer((value) => value + 1, 0);

  useEffect(() => transport.subscribe(forceRender), [transport]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") transport.handleLifecycleInterruption();
    };
    const onPageHide = () => transport.handleLifecycleInterruption();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [transport]);

  useEffect(() => {
    const playableTracks = tracks.flatMap((track) =>
      track.encodedAudio || track.signedUrl || track.prepareSource
        ? [{
            encodedAudio: track.encodedAudio ?? null,
            id: track.id,
            prepareSource: track.prepareSource,
            signedUrl: track.signedUrl,
          }]
        : [],
    );
    void transport.load(playableTracks);
    return () => transport.abortLoading();
  }, [tracks, transport]);

  useEffect(() => {
    if (disposeTimerRef.current !== null) {
      window.clearTimeout(disposeTimerRef.current);
      disposeTimerRef.current = null;
    }
    return () => {
      disposeTimerRef.current = window.setTimeout(() => {
        void transport.dispose();
      }, 0);
    };
  }, [transport]);

  const snapshot = transport.getSnapshot();

  useEffect(() => {
    if (!snapshot.isPlaying) return;
    let frame = 0;
    const tick = () => {
      forceRender();
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [snapshot.isPlaying]);

  return {
    ...snapshot,
    pause: useCallback(() => transport.pause(), [transport]),
    play: useCallback(() => transport.play(), [transport]),
    seek: useCallback((position: number) => transport.seek(position), [transport]),
    setLoop: useCallback((loop: TransportLoop | null) => transport.setLoop(loop), [transport]),
    setPlaybackRate: useCallback((rate: number) => transport.setPlaybackRate(rate), [transport]),
    setTrackGain: useCallback((trackId: string, gain: number) => transport.setTrackGain(trackId, gain), [transport]),
    setTrackMuted: useCallback((trackId: string, muted: boolean) => transport.setTrackMuted(trackId, muted), [transport]),
    stop: useCallback(() => transport.stop(), [transport]),
  };
}
