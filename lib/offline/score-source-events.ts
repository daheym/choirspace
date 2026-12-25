"use client";

export const scoreSourcesInvalidatedEvent = "choirspace:score-sources-invalidated";

export function invalidateScoreSources() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(scoreSourcesInvalidatedEvent));
  }
}
