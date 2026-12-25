"use client";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function PracticeChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return pathname.endsWith("/practice/session") ? null : children;
}
