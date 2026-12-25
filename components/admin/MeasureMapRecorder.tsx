"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { parseMeasureMapCsv } from "@/lib/measure-maps";

type Boundary = { bar: number; time: number };

const button = "min-h-11 rounded-lg border border-[var(--workspace-border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--workspace-surface-muted)] disabled:opacity-50";

export function MeasureMapRecorder() {
  const t = useTranslations("admin.plugins.recorder");
  const audio = useRef<HTMLAudioElement>(null);
  const [source, setSource] = useState("");
  const [duration, setDuration] = useState(0);
  const [marks, setMarks] = useState<Boundary[]>([]);
  const [next, setNext] = useState("1");
  const [error, setError] = useState<"unsupported" | "invalid" | null>(null);
  const last = marks.at(-1);

  useEffect(() => () => {
    if (source) URL.revokeObjectURL(source);
  }, [source]);

  function select(file?: File) {
    setSource(file ? URL.createObjectURL(file) : "");
    setDuration(0);
    setError(null);
    setNext("1");
    setMarks([]);
  }

  function mark() {
    const time = Math.round((audio.current?.currentTime ?? NaN) * 1000);
    const bar = Number(next);
    if (!Number.isInteger(bar) || bar < 1 || bar > 10000 || !Number.isFinite(time)
      || time <= (last?.time ?? -1) || time >= duration || marks.length >= 10000) {
      setError("invalid");
      return;
    }
    setError(null);
    setMarks([...marks, { bar, time }]);
    setNext(String(bar + 1));
  }

  function download() {
    const rows = marks.map(({ bar, time }) => `${bar},${time / 1000}`);
    const csv = ["bar,time", ...rows, `END,${duration / 1000}`, ""].join("\n");
    if (parseMeasureMapCsv(csv).errors.length) {
      setError("invalid");
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "measure-map.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return (
    <details className="rounded-xl border border-[var(--workspace-border)] p-4">
      <summary className="cursor-pointer font-semibold">{t("title")}</summary>
      <div className="mt-4 space-y-3">
        <p className="text-sm">{t("instructions")}</p>
        <label className="block text-sm font-semibold">
          {t("file")}
          <input type="file" accept="audio/*" className="mt-1 block max-w-full" onChange={event => select(event.target.files?.[0])} />
        </label>
        {source && (
          <>
            <audio
              key={source}
              className="w-full"
              controls
              src={source}
              ref={audio}
              onDurationChange={event => {
                const seconds = event.currentTarget.duration;
                setDuration(Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0);
              }}
              onError={() => { setError("unsupported"); setDuration(0); }}
            />
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-sm font-semibold">
                {t("bar")}
                <input type="number" value={next} min="1" max="10000" className="mt-1 block min-h-11 w-28 rounded-lg border px-3" onChange={event => setNext(event.target.value)} />
              </label>
              <button type="button" className={button} disabled={!duration} onClick={mark}>{t("mark")}</button>
              <button type="button" className={button} disabled={!last} onClick={() => {
                if (!last) return;
                setNext(String(last.bar));
                setMarks(marks.slice(0, -1));
                setError(null);
              }}>{t("undo")}</button>
              <button type="button" className={button} disabled={!last || !duration} onClick={download}>{t("download")}</button>
            </div>
            <p role="status" className="text-sm">
              {t("count", { count: marks.length })}
              {last && <> · {t("last", { bar: last.bar, time: last.time / 1000 })}</>}
            </p>
            {error && <p role="alert">{t(error)}</p>}
          </>
        )}
      </div>
    </details>
  );
}
