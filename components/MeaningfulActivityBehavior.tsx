"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import type { ComponentProps, ReactNode } from "react";

export type MeaningfulActivityType =
  | "practice_piece_opened"
  | "practice_notes_viewed"
  | "assignment_opened"
  | "sheet_music_opened"
  | "interactive_score_opened"
  | "reference_recording_played"
  | "calendar_viewed"
  | "rehearsal_detail_viewed"
  | "concert_detail_viewed";

export type MeaningfulResourceType =
  | "piece"
  | "rehearsal_notes"
  | "practice_notes"
  | "practice_assignment"
  | "sheet_music"
  | "interactive_score"
  | "audio_reference"
  | "rehearsal"
  | "concert";

export type MeaningfulActivity = {
  activityType: MeaningfulActivityType;
  resourceType?: MeaningfulResourceType;
  resourceId?: string;
};

export type ActivityRecordResult = { error: string | null };
export type ActivityRecorder = (
  activity: MeaningfulActivity,
) => Promise<ActivityRecordResult>;

export async function recordActivityWithOneOnlineRetry(
  invoke: () => Promise<Readonly<{ ok: boolean }>>,
  failureMessage: string,
): Promise<ActivityRecordResult> {
  const initialResult = await invokeActivity(invoke);
  if (initialResult.ok || !navigator.onLine) {
    return { error: initialResult.ok ? null : failureMessage };
  }

  await new Promise((resolve) => window.setTimeout(resolve, 1_000));
  const retryResult = await invokeActivity(invoke);
  return { error: retryResult.ok ? null : failureMessage };
}

async function invokeActivity(
  invoke: () => Promise<Readonly<{ ok: boolean }>>,
) {
  try {
    return await invoke();
  } catch {
    return { ok: false } as const;
  }
}

type ActivityReservation = {
  activityKey: string;
  pageVisitActivityKey: string;
};
type ActivityHistoryState = Record<string, unknown> & {
  __choirspaceActivityKeys?: string[];
  __choirspaceActivityVisitId?: string;
};

const ACTIVITY_KEYS_STATE_FIELD = "__choirspaceActivityKeys";
const ACTIVITY_VISIT_STATE_FIELD = "__choirspaceActivityVisitId";
const pendingActivityKeys = new Set<string>();

export function MeaningfulActivityEffect({
  activity,
  recordActivity,
}: {
  activity: MeaningfulActivity;
  recordActivity: ActivityRecorder;
}) {
  const recorded = useRef(false);

  useEffect(() => {
    if (recorded.current) {
      return;
    }

    const reservation = reserveActivityForPageVisit(activity);
    if (!reservation) {
      recorded.current = true;
      return;
    }

    recorded.current = true;
    void recordActivity(activity).then(({ error }) => {
      if (error) {
        releaseActivityReservation(reservation);
        console.error("Failed to record page activity.", {
          activityType: activity.activityType,
          error,
        });
        return;
      }

      markActivityRecorded(reservation);
    });
  }, [activity, recordActivity]);

  return null;
}

type MeaningfulActivityBehaviorLinkProps = Omit<
  ComponentProps<typeof Link>,
  "children"
> & {
  activity: MeaningfulActivity;
  children: ReactNode;
  recordActivity: ActivityRecorder;
};

export function MeaningfulActivityBehaviorLink({
  activity,
  children,
  onClick,
  recordActivity,
  ...props
}: MeaningfulActivityBehaviorLinkProps) {
  return (
    <Link
      {...props}
      onClick={(event) => {
        onClick?.(event);

        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }

        void recordActivity(activity);
      }}
    >
      {children}
    </Link>
  );
}

function reserveActivityForPageVisit(
  activity: MeaningfulActivity,
): ActivityReservation | null {
  const activityKey = createActivityKey(activity);
  const visitState = getPageVisitState();

  if (!visitState || visitState.recordedKeys.includes(activityKey)) {
    return null;
  }

  const pageVisitActivityKey = `${visitState.visitId}:${activityKey}`;

  if (pendingActivityKeys.has(pageVisitActivityKey)) {
    return null;
  }

  pendingActivityKeys.add(pageVisitActivityKey);

  return { activityKey, pageVisitActivityKey };
}

function markActivityRecorded(reservation: ActivityReservation) {
  pendingActivityKeys.delete(reservation.pageVisitActivityKey);

  const visitState = getPageVisitState();
  if (!visitState || visitState.recordedKeys.includes(reservation.activityKey)) {
    return;
  }

  writePageVisitState(visitState.visitId, [
    ...visitState.recordedKeys,
    reservation.activityKey,
  ]);
}

function releaseActivityReservation(reservation: ActivityReservation) {
  pendingActivityKeys.delete(reservation.pageVisitActivityKey);
}

function createActivityKey(activity: MeaningfulActivity) {
  return JSON.stringify([
    window.location.pathname,
    window.location.search,
    activity.activityType,
    activity.resourceType ?? null,
    activity.resourceId ?? null,
  ]);
}

function getPageVisitState() {
  const state = history.state;
  const stateObject = isHistoryStateObject(state) ? state : {};
  const visitId =
    typeof stateObject[ACTIVITY_VISIT_STATE_FIELD] === "string"
      ? stateObject[ACTIVITY_VISIT_STATE_FIELD]
      : createVisitId();
  const recordedKeys = Array.isArray(stateObject[ACTIVITY_KEYS_STATE_FIELD])
    ? stateObject[ACTIVITY_KEYS_STATE_FIELD].filter(
        (key): key is string => typeof key === "string",
      )
    : [];

  if (stateObject[ACTIVITY_VISIT_STATE_FIELD] !== visitId) {
    writePageVisitState(visitId, recordedKeys);
  }

  return { visitId, recordedKeys };
}

function writePageVisitState(visitId: string, recordedKeys: string[]) {
  const state = history.state;
  const stateObject = isHistoryStateObject(state) ? state : {};

  history.replaceState(
    {
      ...stateObject,
      [ACTIVITY_KEYS_STATE_FIELD]: recordedKeys,
      [ACTIVITY_VISIT_STATE_FIELD]: visitId,
    },
    "",
    window.location.href,
  );
}

function isHistoryStateObject(value: unknown): value is ActivityHistoryState {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function createVisitId() {
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}
