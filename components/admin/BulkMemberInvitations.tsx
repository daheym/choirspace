"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useScopedAdminOrganizationId } from "@/components/admin/ScopedAdminMutationProvider";
import { preflightBulkMembers, startBulkMembers, processBulkMembers, readBulkMembers, retryBulkMembers } from "@/lib/actions/bulk-member-invitations";
import { actionableBulkStatus, editSelectedRows, MAX_BULK_MEMBERS, parseMemberEmails, validMemberRow,
  type BulkMemberRow, type BulkResult, type BulkSnapshot } from "@/lib/bulk-member-invitations";
import type { OnboardingEnsembleOption } from "@/lib/member-onboarding";

const controlLayout = "min-h-11 rounded-lg border border-[var(--workspace-border-strong)] px-3 py-2 text-sm disabled:opacity-50";
const control = `${controlLayout} bg-[var(--workspace-surface)]`;
const buttonLayout = `${controlLayout} w-full min-w-0 whitespace-normal text-center font-semibold sm:w-auto`;
const button = `${buttonLayout} bg-[var(--workspace-surface)]`;
const primaryButton = `${buttonLayout} bg-[var(--workspace-accent)] text-[var(--workspace-on-accent)]`;

export function BulkMemberInvitations({ ensembles }: { ensembles: readonly OnboardingEnsembleOption[] }) {
  const t = useTranslations("admin.bulkMembers");
  const fields = useTranslations("admin.memberOnboarding");
  const organizationId = useScopedAdminOrganizationId();
  const [input, setInput] = useState("");
  const [rows, setRows] = useState<BulkMemberRow[]>([]);
  const [results, setResults] = useState<BulkResult[]>([]);
  const [duplicates, setDuplicates] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [operationId, setOperationId] = useState<string | null>(null);
  const [recent, setRecent] = useState<BulkSnapshot | null>(null);
  const [bulkEnsemble, setBulkEnsemble] = useState("");
  const [bulkVoice, setBulkVoice] = useState("");
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const id = new URLSearchParams(window.location.search).get("operation") ?? undefined;
    void readBulkMembers(organizationId, id).then(value => { if (mounted.current) setRecent(value); })
      .catch(() => { if (mounted.current) setError(true); });
    return () => { mounted.current = false; };
  }, [organizationId]);

  const ready = rows.filter(row => row.selected && validMemberRow(row)
    && actionableBulkStatus(results.find(result => result.id === row.id)?.status ?? "invalid"));
  const completed = results.filter(row => row.status !== "queued" && row.status !== "processing").length;
  const assignmentCount = ready.filter(row => results.find(result => result.id === row.id)?.status === "add_ensemble").length;
  const invitationCount = ready.length - assignmentCount;
  const sendLabel = assignmentCount === 0 ? t("send", { count: invitationCount })
    : invitationCount === 0 ? t("assignOnly", { count: assignmentCount })
      : t("sendAndAssign", { invitations: invitationCount, assignments: assignmentCount });
  const failed = results.some(row => row.status === "failed");
  const unfinished = results.some(row => row.status === "queued" || row.status === "processing");
  const locked = busy || !!operationId;

  function applySnapshot(value: BulkSnapshot) {
    if (!mounted.current) return;
    setRows(value.rows); setResults(value.results); setOperationId(value.operationId); setReviewed(false);
    const url = new URL(window.location.href); url.searchParams.set("operation", value.operationId);
    window.history.replaceState(null, "", url);
  }
  async function guarded(work: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(false);
    try { await work(); } catch { setError(true); }
    finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  }
  async function process(id: string) {
    let previous = "";
    while (mounted.current) {
      const value = await processBulkMembers(organizationId, id);
      applySnapshot(value);
      const progress = JSON.stringify(value.results);
      if (progress === previous) break;
      previous = progress;
      if (!value.results.some(row => row.status === "queued")) break;
      // A competing request may own a row. Stop rather than spin or fake progress.
      if (value.results.some(row => row.status === "processing")) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  function changeRows(value: BulkMemberRow[]) { setRows(value); setResults([]); setReviewed(false); }
  function edit(id: string, change: Partial<BulkMemberRow>) {
    changeRows(rows.map(row => row.id === id ? { ...row, ...change } : row));
  }
  function ensembleSelect(value: string, label: string, onChange: (value: string) => void, disabled: boolean) {
    return <select aria-label={label} className={`${control} w-full`} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
      <option value="">{t("none")}</option>
      {ensembles.map(ensemble => <option key={ensemble.id} value={ensemble.id}>{ensemble.name}</option>)}
    </select>;
  }
  function voiceSelect(ensembleId: string, value: string, label: string, onChange: (value: string) => void, disabled: boolean) {
    return <select aria-label={label} className={`${control} w-full`} value={value} disabled={disabled || !ensembleId} onChange={event => onChange(event.target.value)}>
      <option value="">{t("none")}</option>
      {(ensembles.find(ensemble => ensemble.id === ensembleId)?.voiceGroups ?? []).map(voice => <option key={voice.id} value={voice.id}>{voice.name}</option>)}
    </select>;
  }

  return <div className="min-w-0 space-y-5">
    <p className="text-sm text-[var(--workspace-text-muted)]">{t("limits", { max: MAX_BULK_MEMBERS })}</p>
    {recent && !operationId ? <button disabled={busy} className={button} onClick={() => { applySnapshot(recent); setRecent(null); }}>{t("restore")}</button> : null}
    {!rows.length && !operationId ? <div className="space-y-3">
      <label className="block" htmlFor="bulk-emails">{t("paste")}</label>
      <textarea id="bulk-emails" className={`${control} min-h-48 w-full`} value={input} maxLength={30000} disabled={busy} onChange={event => setInput(event.target.value)} />
      <button className={button} disabled={busy || !input.trim()} onClick={() => {
        const parsed = parseMemberEmails(input);
        changeRows(parsed.rows.map(row => ({ ...row, ensembleId: ensembles.length === 1 ? ensembles[0].id : "" })));
        setDuplicates(parsed.duplicates);
      }}>{t("review")}</button>
    </div> : null}
    {duplicates > 0 ? <p role="status">{t("duplicates", { count: duplicates })}</p> : null}
    {rows.length > MAX_BULK_MEMBERS ? <p role="alert">{t("tooMany", { max: MAX_BULK_MEMBERS })}</p> : null}
    {rows.length > 0 ? <>
      {!operationId ? <fieldset disabled={locked} className="min-w-0 space-y-3">
        <legend className="mb-2 font-semibold">{t("bulkEdit")}</legend>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button type="button" className={button} onClick={() => changeRows(rows.map(row => ({ ...row, selected: validMemberRow(row) })))}>{t("selectValid")}</button>
        <button type="button" className={button} onClick={() => changeRows(rows.map(row => ({ ...row, selected: false })))}>{t("clearSelection")}</button>
        <button type="button" className={button} onClick={() => changeRows(rows.filter(row => !row.selected))}>{t("remove")}</button>
        </div>
        <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end">
        <label className="block min-w-0 flex-1 space-y-1">{t("ensemble")}{ensembleSelect(bulkEnsemble, t("ensemble"), value => { setBulkEnsemble(value); setBulkVoice(""); }, locked)}</label>
        <button type="button" className={button} onClick={() => changeRows(editSelectedRows(rows, { ensembleId: bulkEnsemble }))}>{t("setEnsemble")}</button>
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end">
        <label className="block min-w-0 flex-1 space-y-1">{t("voiceGroup")}{voiceSelect(bulkEnsemble, bulkVoice, t("voiceGroup"), setBulkVoice, locked)}</label>
        <button type="button" disabled={!bulkEnsemble} className={button} onClick={() => changeRows(rows.map(row => row.selected && row.ensembleId === bulkEnsemble ? { ...row, voiceGroupId: bulkVoice } : row))}>{t("setVoice")}</button>
        </div>
        </div>
        <p className="w-full text-sm">{t("voiceHint")}</p>
      </fieldset> : null}
      <div className="overflow-x-auto rounded-lg border border-[var(--workspace-border)]">
        <table className="w-full min-w-[1000px] text-left text-sm">
          <caption className="sr-only">{t("title")}</caption>
          <thead><tr>{["selection", "email", "displayName", "ensemble", "voiceGroup", "status"].map(key => <th scope="col" className="p-3" key={key}>{t(key)}</th>)}</tr></thead>
          <tbody>{rows.map(row => {
            const result = results.find(item => item.id === row.id);
            const status = result?.status ?? (validMemberRow(row) ? "ready" : "invalid");
            return <tr key={row.id} className="border-t border-[var(--workspace-border)]">
              <td className="p-3"><input type="checkbox" aria-label={t("selectRow", { email: row.email })} checked={row.selected} disabled={locked}
                onChange={event => edit(row.id, { selected: event.target.checked })} /></td>
              <td className="p-2"><input aria-label={t("email")} aria-invalid={!validMemberRow(row)} className={`${control} w-56`} value={row.email} disabled={locked} maxLength={254} onChange={event => edit(row.id, { email: event.target.value })} /></td>
              <td className="p-2"><input aria-label={fields("displayName")} className={`${control} w-48`} value={row.displayName} disabled={locked} maxLength={120} onChange={event => edit(row.id, { displayName: event.target.value })} /></td>
              <td className="p-2">{ensembleSelect(row.ensembleId, t("ensemble"), value => edit(row.id, { ensembleId: value, voiceGroupId: "" }), locked)}</td>
              <td className="p-2">{voiceSelect(row.ensembleId, row.voiceGroupId, t("voiceGroup"), value => edit(row.id, { voiceGroupId: value }), locked)}</td>
              <td className="min-w-52 p-3"><span>{t(`states.${status}`)}</span>{result?.message ? <p className="mt-1 text-xs">{result.message}</p> : null}
                {status === "retry_invitation" ? <p className="mt-1 text-xs">{t("retryMetadata")}</p> : null}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {!operationId ? <>
        <button className={button} disabled={busy || rows.length > MAX_BULK_MEMBERS} onClick={() => void guarded(async () => {
          setResults(await preflightBulkMembers(organizationId, rows)); setReviewed(true);
        })}>{busy ? t("working") : t("preflight")}</button>
        {reviewed ? <section className="space-y-3" aria-label={t("summary")}>
          <h2 className="font-semibold">{t("summary")}</h2>
          <p>{t("readyCount", { count: ready.length })}</p>
          <ul>{[...new Set(results.map(row => row.status))].map(status => <li key={status}>{t(`states.${status}`)}: {results.filter(row => row.status === status).length}</li>)}</ul>
          <p className="text-sm">{t("sendHint")}</p>
          <button className={primaryButton} disabled={busy || !ready.length} onClick={() => void guarded(async () => {
            const id = crypto.randomUUID();
            const value = await startBulkMembers(organizationId, id, rows);
            applySnapshot(value); await process(id);
          })}>{sendLabel}</button>
        </section> : null}
      </> : <div className="space-y-3">
        <p role="status" aria-live="polite">{t("progress", { completed, total: results.length })}</p>
        <p className="text-sm">{t("resumeHint")}</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {unfinished || error ? <button className={button} disabled={busy} onClick={() => void guarded(async () => {
          const current = await readBulkMembers(organizationId, operationId);
          if (current) applySnapshot(current);
          await process(operationId);
        })}>{busy ? t("working") : t("resume")}</button> : null}
        {failed ? <button className={button} disabled={busy} onClick={() => void guarded(async () => {
          applySnapshot(await retryBulkMembers(organizationId, operationId)); await process(operationId);
        })}>{t("retry")}</button> : null}
        <button className={button} disabled={busy || unfinished} onClick={() => {
          setOperationId(null); changeRows([]); setInput(""); setDuplicates(0); setRecent(null);
          const url = new URL(window.location.href); url.searchParams.delete("operation"); window.history.replaceState(null, "", url);
        }}>{t("newBatch")}</button>
        </div>
        {results.some(row => row.status === "uncertain") ? <p role="alert">{t("uncertainHint")}</p> : null}
      </div>}
    </> : null}
    {error ? <p role="alert">{t("error")}</p> : null}
  </div>;
}
