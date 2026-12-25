"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createScoreSourceSession, scoreAssetKey, type ScoreSourceSession } from "@/lib/offline/score-source-session";
import { scoreSourcesInvalidatedEvent } from "@/lib/offline/score-source-events";
import type { OfflinePackageAssetDescriptor } from "@/lib/offline/types";

type ScoreSources = {
  invalidated: boolean;
  session: ScoreSourceSession;
  initialUrls: ReadonlyMap<string, string | null>;
};
// undefined: legacy viewer; null: Member scope waiting for its owning effect.
const ScoreSourceContext = createContext<ScoreSources | null | undefined>(undefined);

export function ScoreSourceProvider({ children, contextKey, sources }: {
  children: ReactNode;
  contextKey: string;
  sources: readonly { asset: OfflinePackageAssetDescriptor; initialUrl: string | null }[];
}) {
  const [state, setState] = useState<ScoreSources | null>(null);
  useEffect(() => {
    let active = true;
    const session = createScoreSourceSession(contextKey);
    const initialUrls = new Map(sources.map(({ asset, initialUrl }) => [scoreAssetKey(asset), initialUrl]));
    const invalidate = () => {
      active = false;
      session.dispose();
      initialUrls.clear();
      setState({ session, initialUrls, invalidated: true });
    };
    // Effect ownership also handles development Strict Mode setup/cleanup replay.
    void Promise.resolve().then(() => {
      if (active) setState({ session, initialUrls, invalidated: false });
    });
    window.addEventListener(scoreSourcesInvalidatedEvent, invalidate);
    return () => {
      active = false;
      session.dispose();
      initialUrls.clear();
      window.removeEventListener(scoreSourcesInvalidatedEvent, invalidate);
    };
  }, [contextKey, sources]);
  return <ScoreSourceContext.Provider value={state}>{children}</ScoreSourceContext.Provider>;
}

export function useScoreSources() {
  return useContext(ScoreSourceContext);
}
