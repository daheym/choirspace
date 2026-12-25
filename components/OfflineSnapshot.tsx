"use client";

import { OfflineGuidedPractice } from "@/components/practice/OfflineGuidedPractice";
import { OfflinePracticeAssignment } from "@/components/offline/OfflinePracticeAssignment";
import { BackLink } from "@/components/BackLink";
import { useEffect, useState } from "react";
import { OfflinePartitionWarmup } from "@/components/OfflineDataWarmup";
import { useTranslations } from "next-intl";
import {
  isOfflinePracticeAssignmentVisible,
  type OfflineChoirData,
  type OfflinePartition,
  type OfflineRehearsal,
  type OfflineSnapshotEnvelope,
} from "@/lib/pwa";
import {
  removeOfflinePartitionMetadata,
  resolveStoredOfflinePartitionForPathname,
} from "@/lib/pwa-client-partitions";
import {
  clearChoirspaceOfflinePartition,
  clearChoirspacePwaStorage,
  hasPendingChoirspacePwaCleanup,
} from "@/lib/pwa-cleanup";
import { OfflineNavigation } from "@/components/offline/OfflineNavigation";
import type {
  OfflineConcertPackageRecord,
  OfflinePiecePackageRecord,
} from "@/lib/offline/types";
import { OfflineSavedPiece } from "@/components/offline/OfflineSavedPiece";
import { OfflineConcertMode } from "@/components/offline/OfflineConcertMode";
import { OfflineOverview } from "@/components/offline/OfflineOverview";
import { readOfflineAuthorization } from "@/lib/offline/authorization";
import {
  listOfflinePackages,
  listOfflineConcertPackages,
  readOfflineSnapshot,
  storeOfflineSnapshot,
} from "@/lib/offline/metadata-store";
import { classifyOfflinePathname } from "@/lib/offline/routes";
import { renderableOfflinePiecePackages } from "@/lib/offline/renderable-piece-packages";
import { isOfflineSavingPaused } from "@/lib/offline/storage-pause";
import { verifyOfflinePartition } from "@/lib/offline/verification";
import { reconcileOfflinePackageEntitlements } from "@/lib/offline/entitlement-reconciliation";
import { announceOfflineRuntime, offlineStorageChangedEvent } from "@/lib/offline/runtime-events";

type LoadState =
  | { status: "loading" }
  | {
      status: "ready";
      concertPackages: readonly OfflineConcertPackageRecord[];
      data: OfflineChoirData;
      packages: readonly OfflinePiecePackageRecord[];
      partition: OfflinePartition;
    }
  | { status: "empty" }
  | {
      status:
        | "clock_invalid"
        | "error"
        | "grace_expired"
        | "online_required"
        | "sign_in_required"
        | "storage_paused";
    };

export function OfflineSnapshot({ partition: suppliedPartition }: { partition?: OfflinePartition } = {}) {
  const t = useTranslations("offline");
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [assignmentClock, setAssignmentClock] = useState(() => Date.now());
  const { membershipId, organizationId, userId } = suppliedPartition ?? {};
  const readyPartition = state.status === "ready" ? state.partition : null;
  const readyUserId = readyPartition?.userId;
  const readyOrganizationId = readyPartition?.organizationId;
  const readyMembershipId = readyPartition?.membershipId;

  useEffect(() => {
    if (!readyUserId || !readyOrganizationId || !readyMembershipId) return;
    let active = true;
    let revision = 0;
    async function refreshPackages() {
      const request = ++revision;
      const records = await listOfflinePackages(readyUserId!);
      const packages = await renderableOfflinePiecePackages(records.filter((record) =>
        record.organizationId === readyOrganizationId && record.membershipId === readyMembershipId), readyUserId!);
      if (active && request === revision) setState((current) => current.status === "ready"
        ? { ...current, packages } : current);
    }
    const refresh = () => void refreshPackages().catch(() => undefined);
    window.addEventListener(offlineStorageChangedEvent, refresh);
    return () => { active = false; window.removeEventListener(offlineStorageChangedEvent, refresh); };
  }, [readyUserId, readyOrganizationId, readyMembershipId]);

  useEffect(() => {
    if (state.status !== "ready") return;

    const nextDeadline = state.data.practiceAssignments
      .filter((assignment) => assignment.workedOn && assignment.dueAt !== null)
      .map((assignment) => Date.parse(assignment.dueAt!))
      .filter((deadline) => deadline > assignmentClock)
      .sort((left, right) => left - right)[0];
    if (nextDeadline === undefined) return;

    const delay = Math.max(
      0,
      Math.min(nextDeadline - Date.now() + 1, 2_147_483_647),
    );
    const timeoutId = window.setTimeout(
      () => setAssignmentClock(Date.now()),
      delay,
    );
    return () => window.clearTimeout(timeoutId);
  }, [assignmentClock, state]);

  useEffect(() => {
    const controller = new AbortController();
    announceOfflineRuntime(false);

    void (async () => {
      try {
        if (hasPendingChoirspacePwaCleanup()) {
          await clearChoirspacePwaStorage();
          if (controller.signal.aborted) return;
          setState({ status: "sign_in_required" });
          return;
        }
        const pathname = window.location.pathname;
        if (classifyOfflinePathname(pathname) !== "member") {
          setState({ status: "online_required" });
          return;
        }

        const partition = membershipId !== undefined && organizationId !== undefined && userId !== undefined
          ? { membershipId, organizationId, userId }
          : resolveStoredOfflinePartitionForPathname(pathname);
        if (!partition) {
          setState({ status: "sign_in_required" });
          return;
        }

        const verification = await verifyOfflinePartition(partition, {
          signal: controller.signal,
        });
        let verifiedEnvelope: OfflineSnapshotEnvelope | null = null;
        // Effect cleanup aborts requests during navigation and Strict Mode replay.
        // A cancelled load must not announce an outage or mutate a newer load.
        if (controller.signal.aborted) return;
        if (verification.kind === "rejected") {
          removeOfflinePartitionMetadata(partition);
          await clearChoirspaceOfflinePartition(partition);
          if (controller.signal.aborted) return;
          setState({ status: "sign_in_required" });
          return;
        }
        if (verification.kind === "verified") {
          try {
            await reconcileOfflinePackageEntitlements(verification.envelope);
            if (controller.signal.aborted) return;
            await storeOfflineSnapshot(verification.envelope, partition);
            verifiedEnvelope = verification.envelope;
          } catch {
            // A successful partition check alone cannot renew access to cached
            // packages. Fall back to the previously bounded offline grant when
            // package-level entitlement cannot be proven.
          }
          if (controller.signal.aborted) return;
        }

        const authorization = await readOfflineAuthorization(partition);
        if (controller.signal.aborted) return;
        if (authorization.status === "expired") {
          setState({ status: "grace_expired" });
          return;
        }
        if (authorization.status === "clock_invalid") {
          setState({ status: "clock_invalid" });
          return;
        }
        if (authorization.status === "missing") {
          setState({ status: isOfflineSavingPaused(partition) ? "storage_paused" : "sign_in_required" });
          return;
        }

        const envelope = verifiedEnvelope ??
          await readOfflineSnapshot(partition);
        if (controller.signal.aborted) return;
        if (!envelope) throw new Error("Offline data unavailable");
        announceOfflineRuntime(
          verification.kind === "unreachable" ||
          (verification.kind === "verified" && verifiedEnvelope === null),
        );

        const data = {
          ...envelope.data,
          calendarItems: envelope.data.calendarItems
            .filter((item) => Date.parse(item.startsAt) >= Date.now())
            .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
        };
        const [piecePackages, preparedConcerts] = await Promise.all([
          listOfflinePackages(partition.userId),
          listOfflineConcertPackages(partition.userId),
        ]);
        const packages = await renderableOfflinePiecePackages(piecePackages.filter(
          (record) =>
            record.organizationId === partition.organizationId &&
            record.membershipId === partition.membershipId,
        ), partition.userId);
        const concertPackages = preparedConcerts.filter(
          (record) =>
            record.organizationId === partition.organizationId &&
            record.membershipId === partition.membershipId &&
            record.authorizationValidatedAt === authorization.grant.lastOnlineVerifiedAt &&
            record.status === "ready",
        );
        const hasData = isOverviewPath(pathname) ||
          data.calendarItems.length > 0 ||
          data.upcomingRehearsals.length > 0 ||
          data.recentRehearsals.length > 0 ||
          data.practiceAssignments.length > 0 ||
          data.pieces.length > 0;

        if (!controller.signal.aborted) {
          setState(
            hasData || packages.length > 0 || concertPackages.length > 0
              ? { status: "ready", concertPackages, data, packages, partition }
              : { status: "empty" },
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          setState({ status: "error" });
        }
      }
    })();

    return () => {
      controller.abort();
      announceOfflineRuntime(false);
    };
  }, [membershipId, organizationId, userId]);

  if (state.status === "loading") {
    return <PanelText>{t("loading")}</PanelText>;
  }

  if (state.status === "empty") {
    return <PanelText>{t("empty")}</PanelText>;
  }

  if (state.status === "error") {
    return <PanelText>{t("error")}</PanelText>;
  }

  if (state.status === "sign_in_required") {
    return <PanelText>{t("signInRequired")}</PanelText>;
  }

  if (state.status === "storage_paused") {
    return <PanelText>{t("storage.savingPaused")}</PanelText>;
  }

  if (state.status === "grace_expired") {
    return <PanelText>{t("graceExpired")}</PanelText>;
  }

  if (state.status === "clock_invalid") {
    return <PanelText>{t("clockInvalid")}</PanelText>;
  }

  if (state.status === "online_required") {
    return <PanelText>{t("onlineRequired")}</PanelText>;
  }

  if (state.status !== "ready") {
    return <PanelText>{t("error")}</PanelText>;
  }

  return <>
    <OfflinePartitionWarmup {...state.partition} />
    <OfflineSnapshotContent state={state} assignmentClock={assignmentClock} />
  </>;
}

function OfflineSnapshotContent({ state, assignmentClock }: {
  state: Extract<LoadState, { status: "ready" }>;
  assignmentClock: number;
}) {
  const t = useTranslations("offline");
  const pieces = useTranslations("pieces");

  const { concertPackages, data, packages } = state;
  const visiblePracticeAssignments = data.practiceAssignments.filter(
    (assignment) =>
      isOfflinePracticeAssignmentVisible(assignment, assignmentClock),
  );
  const pathname = window.location.pathname;
  const section = pathname.split("/").filter(Boolean).find((segment) => ["calendar", "rehearsals", "practice", "concerts", "pieces"].includes(segment));
  if (isOverviewPath(pathname) || !section || section === "pieces" && !savedPieceForPath(packages, pathname)) {
    return <OfflineOverview data={data} packages={packages} concertPackages={concertPackages} partition={state.partition} />;
  }
  const ensembleId = pathname.split("/")[3] === "e" ? pathname.split("/")[4] : null;
  if (section === "practice" && ensembleId && pathname.endsWith("/session")) {
    return <OfflineGuidedPractice data={data} packages={packages} partition={state.partition} ensembleId={ensembleId} />;
  }
  const savedConcert = savedConcertForPath(
    concertPackages,
    window.location.pathname,
  );
  if (savedConcert) {
    return <div className="space-y-6"><OfflineNavigation organizationId={state.partition.organizationId} active="concerts" /><OfflineConcertMode manifest={savedConcert.manifest} /></div>;
  }
  const savedPiece = savedPieceForPath(packages, window.location.pathname);
  if (savedPiece) {
    return (
      <div className="space-y-6">
        <OfflineNavigation organizationId={state.partition.organizationId} active="pieces" />
        <BackLink documentNavigation href={`/o/${state.partition.organizationId}/offline`}>{pieces("backToPieces")}</BackLink>
        <OfflineSavedPiece manifest={savedPiece.manifest} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <OfflineNavigation organizationId={state.partition.organizationId} active={section === "practice" ? "practice" : section === "concerts" ? "concerts" : "calendar"} />
      {section === "practice" && ensembleId ? <OfflineGuidedPractice data={data} packages={packages} partition={state.partition} ensembleId={ensembleId} /> : null}
      {section === "calendar" || section === "rehearsals" ? <>
      <p className="text-sm text-[var(--workspace-text-muted)]">{t("rehearsalRetention")}</p>
      <div className="grid gap-6 md:grid-cols-2">
        <OfflineSection title={t("nextRehearsal")}>
          {data.upcomingRehearsals.length > 0 ? (
            data.upcomingRehearsals.map((rehearsal) => (
              <RehearsalSummary
                cancelledLabel={t("cancelled")}
                key={rehearsal.id}
                rehearsal={rehearsal}
                stateLabel={t("upcomingRehearsal")}
              />
            ))
          ) : (
            <PanelText>{t("noUpcomingRehearsals")}</PanelText>
          )}
        </OfflineSection>

        <OfflineSection title={t("lastRehearsal")}>
          {data.recentRehearsals.length > 0 ? (
            data.recentRehearsals.map((rehearsal) => (
              <RehearsalSummary
                archive
                cancelledLabel={t("cancelled")}
                key={rehearsal.id}
                rehearsal={rehearsal}
                stateLabel={t("archivedRehearsal")}
              />
            ))
          ) : (
            <PanelText>{t("noArchivedRehearsals")}</PanelText>
          )}
        </OfflineSection>

      </div>

      <OfflineSection title={t("calendarDates")}>
        {data.calendarItems.length > 0 ? (
          <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
            {data.calendarItems.map((item) => (
              <article className="p-4" key={`${item.type}-${item.id}`}>
                <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                  {t(item.type === "concert" ? "concert" : "calendarEvent")}
                </p>
                <h3 className="mt-1 font-semibold text-[var(--workspace-text)]">{item.title}</h3>
                <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">
                  {[dateLabel(item.startsAt), item.location].filter(Boolean).join(" · ")}
                </p>
                {item.description ? <p className="mt-2 text-sm text-[var(--workspace-text-muted)]">{item.description}</p> : null}
              </article>
            ))}
          </div>
        ) : (
          <PanelText>{t("noCalendarDates")}</PanelText>
        )}
      </OfflineSection>

      </> : null}

      {section === "practice" ? <OfflineSection title={t("practiceAssignments")}>
        {visiblePracticeAssignments.length > 0 ? (
          <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
            {visiblePracticeAssignments.map((assignment) => (
              <OfflinePracticeAssignment assignment={assignment} key={assignment.id} />
            ))}
          </div>
        ) : (
          <PanelText>{t("noPracticeAssignments")}</PanelText>
        )}
      </OfflineSection> : null}

      {section === "concerts" ? (
        <OfflineSection title={t("savedConcerts")}>
          {concertPackages.length === 0 ? <PanelText>{t("noSavedConcerts")}</PanelText> : null}
          <div className="divide-y divide-[var(--workspace-border)] overflow-hidden rounded-xl border border-[var(--workspace-border)] bg-[var(--workspace-surface)]">
            {concertPackages.map((record) => (
              <a
                className="flex min-h-14 items-center justify-between p-4 font-semibold text-teal-800"
                href={`/o/${record.organizationId}/concerts/${record.concertId}/mode?ensemble=${record.ensembleId}`}
                key={record.packageKey}
              >
                {record.concertTitle}
                <span aria-hidden="true">→</span>
              </a>
            ))}
          </div>
        </OfflineSection>
      ) : null}
    </div>
  );
}

function isOverviewPath(pathname: string) {
  return pathname === "/" || pathname === "/offline" || /^\/o\/[^/]+\/offline\/?$/u.test(pathname);
}

function savedConcertForPath(
  packages: readonly OfflineConcertPackageRecord[],
  pathname: string,
) {
  return packages.find(
    (record) => pathname ===
      `/o/${record.organizationId}/concerts/${record.concertId}/mode`,
  );
}

function savedPieceForPath(
  packages: readonly OfflinePiecePackageRecord[],
  pathname: string,
) {
  return packages.find(
    (record) =>
      pathname ===
      `/o/${record.organizationId}/e/${record.ensembleId}/pieces/${record.manifest.piece.slug}`,
  );
}

function OfflineSection({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold text-[var(--workspace-text)]">{title}</h2>
      {children}
    </section>
  );
}

function RehearsalSummary({
  archive = false,
  cancelledLabel,
  rehearsal,
  stateLabel,
}: {
  archive?: boolean;
  cancelledLabel: string;
  rehearsal: OfflineRehearsal;
  stateLabel: string;
}) {
  const audience = useTranslations("voiceGroups.audience");
  const note = archive
    ? rehearsal.archiveSummary ?? rehearsal.workedOnNotes
    : rehearsal.plannedNotes;

  return (
    <article
      className={`rounded-xl border border-l-4 p-4 shadow-[var(--workspace-shadow)] ${
        rehearsal.isCancelled
          ? "border-[var(--workspace-danger)] bg-[var(--workspace-danger-soft)]"
          : "border-[var(--workspace-border)] bg-[var(--workspace-surface)]"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-[var(--workspace-accent-text)]">
          {stateLabel}
        </p>
        {rehearsal.isCancelled ? (
          <span className="rounded bg-[var(--workspace-danger-soft)] px-2 py-1 text-xs font-semibold uppercase tracking-wide text-[var(--workspace-danger)]">
            {cancelledLabel}
          </span>
        ) : null}
      </div>
      <h3 className="mt-1 font-semibold text-[var(--workspace-text)]">
        {dateLabel(rehearsal.startsAt)}
        {rehearsal.endsAt ? `-${timeLabel(rehearsal.endsAt)}` : ""}
      </h3>
      {rehearsal.audienceScope === "selected" ? (
        <p className="mt-1 text-xs font-semibold text-[var(--workspace-accent-text)]">
          {rehearsal.audienceNames.join(", ") || audience("selected")}
        </p>
      ) : null}
      {rehearsal.location ? (
        <p className="mt-1 text-sm text-[var(--workspace-text-muted)]">{rehearsal.location}</p>
      ) : null}
      {note ? <p className="mt-3 text-sm leading-6 text-[var(--workspace-text-muted)]">{note}</p> : null}
      {rehearsal.pieces.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {rehearsal.pieces.map((piece) => (
            <li
              className="rounded-md bg-[var(--workspace-surface-muted)] px-3 py-2 text-sm text-[var(--workspace-text-muted)]"
              key={`${rehearsal.id}-${piece.title}`}
            >
              <span className="font-semibold text-[var(--workspace-text)]">{piece.title}</span>
              {(archive ? piece.workedOnNote : piece.note) ? (
                <span className="mt-1 block text-[var(--workspace-text-muted)]">
                  {archive ? piece.workedOnNote : piece.note}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {rehearsal.correctionNotes || rehearsal.homeworkNotes ? (
        <div className="mt-3 text-sm leading-6 text-[var(--workspace-text-muted)]">
          {rehearsal.correctionNotes ? <p>{rehearsal.correctionNotes}</p> : null}
          {rehearsal.homeworkNotes ? <p>{rehearsal.homeworkNotes}</p> : null}
        </div>
      ) : null}
    </article>
  );
}

function PanelText({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-[var(--workspace-border-strong)] px-4 py-5 text-sm text-[var(--workspace-text-muted)]">
      {children}
    </p>
  );
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function timeLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeStyle: "short",
  }).format(new Date(value));
}
