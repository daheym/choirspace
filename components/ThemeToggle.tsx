"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

type Theme = "dark" | "light";

const storageKey = "choirspace-theme";
const cookieMaxAge = 365 * 24 * 60 * 60;

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => readSavedTheme());
  const t = useTranslations("profile");

  useEffect(() => {
    applyTheme(theme);
    persistThemeCookie(theme);
  }, [theme]);

  function chooseTheme(nextTheme: Theme) {
    setTheme(nextTheme);
    window.localStorage.setItem(storageKey, nextTheme);
  }

  return (
    <div
      aria-label={t("theme")}
      className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 shadow-sm"
      role="group"
      suppressHydrationWarning
    >
      <ThemeButton
        active={theme === "light"}
        label={t("useLightTheme")}
        onClick={() => chooseTheme("light")}
        symbol={"\u2600\uFE0E"}
      />
      <ThemeButton
        active={theme === "dark"}
        label={t("useDarkTheme")}
        onClick={() => chooseTheme("dark")}
        symbol={"\u263E"}
      />
    </div>
  );
}

function ThemeButton({
  active,
  label,
  onClick,
  symbol,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  symbol: string;
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className={`flex size-10 items-center justify-center rounded-md text-lg font-semibold leading-none ${
        active ? "bg-teal-700 text-white" : "text-slate-600 hover:text-slate-950"
      }`}
      onClick={onClick}
      suppressHydrationWarning
      title={label}
      type="button"
    >
      {symbol}
    </button>
  );
}

function readSavedTheme(): Theme {
  if (typeof window === "undefined") {
    return "light";
  }

  const savedTheme = window.localStorage.getItem(storageKey);

  return savedTheme === "dark" ? "dark" : "light";
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

function persistThemeCookie(theme: Theme) {
  document.cookie = `${storageKey}=${theme}; path=/; max-age=${cookieMaxAge}; samesite=lax`;
}
