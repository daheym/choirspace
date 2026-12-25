"use client";

import { SerwistProvider } from "@serwist/next/react";

export function PwaProvider({ children }: { children: React.ReactNode }) {
  return (
    <SerwistProvider
      cacheOnNavigation={false}
      disable={process.env.NODE_ENV === "development"}
      reloadOnOnline={false}
      swUrl="/sw.js"
    >
      {children}
    </SerwistProvider>
  );
}
