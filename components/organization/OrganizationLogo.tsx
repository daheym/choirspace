"use client";

import Image from "next/image";
import { useState } from "react";
import {
  getOrganizationLogoSources,
  organizationMonogram,
} from "@/lib/organization/logo";

const sizeClasses = {
  sm: "size-8 rounded-lg",
  md: "size-10 rounded-xl",
  lg: "size-20 rounded-2xl",
} as const;

export function OrganizationLogo({
  alt,
  logoUrl,
  name,
  priority = false,
  size = "md",
}: {
  alt: string;
  logoUrl: string | null;
  name: string;
  priority?: boolean;
  size?: keyof typeof sizeClasses;
}) {
  return (
    <OrganizationLogoImage
      alt={alt}
      key={logoUrl ?? "product-fallback"}
      logoUrl={logoUrl}
      name={name}
      priority={priority}
      size={size}
    />
  );
}

function OrganizationLogoImage({
  alt,
  logoUrl,
  name,
  priority,
  size,
}: {
  alt: string;
  logoUrl: string | null;
  name: string;
  priority: boolean;
  size: keyof typeof sizeClasses;
}) {
  const sources = getOrganizationLogoSources(logoUrl);
  const [sourceIndex, setSourceIndex] = useState(0);
  const source = sources[sourceIndex] ?? null;

  if (!source) {
    return (
      <span
        aria-label={alt}
        className={`${sizeClasses[size]} inline-flex shrink-0 items-center justify-center bg-[var(--workspace-accent)] font-bold uppercase text-[var(--workspace-on-accent)]`}
        role="img"
      >
        {organizationMonogram(name)}
      </span>
    );
  }

  return (
    <span
      className={`${sizeClasses[size]} relative inline-flex shrink-0 overflow-hidden bg-[var(--workspace-surface-muted)]`}
    >
      <Image
        alt={alt}
        className="object-contain"
        fill
        onError={() => {
          setSourceIndex((currentIndex) => currentIndex + 1);
        }}
        priority={priority}
        sizes={size === "lg" ? "80px" : size === "md" ? "40px" : "32px"}
        src={source}
        unoptimized
      />
    </span>
  );
}
