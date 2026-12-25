"use client";

import { useCallback } from "react";
import {
  MeaningfulActivityEffect,
  recordActivityWithOneOnlineRetry,
  type ActivityRecordResult,
  type MeaningfulActivity,
} from "@/components/MeaningfulActivityBehavior";
import {
  recordScopedCalendarViewedAction,
  recordScopedConcertDetailViewedAction,
  recordScopedRehearsalDetailViewedAction,
  type ScopedPlanningActivityResult,
} from "@/lib/actions/scoped-planning";

export function ScopedCalendarActivityTracker({
  organizationId,
}: Readonly<{ organizationId: string }>) {
  return (
    <ScopedPlanningActivityTracker
      activity={{ activityType: "calendar_viewed" }}
      organizationId={organizationId}
    />
  );
}

export function ScopedRehearsalActivityTracker({
  organizationId,
  rehearsalId,
}: Readonly<{ organizationId: string; rehearsalId: string }>) {
  return (
    <ScopedPlanningActivityTracker
      activity={{
        activityType: "rehearsal_detail_viewed",
        resourceId: rehearsalId,
        resourceType: "rehearsal",
      }}
      organizationId={organizationId}
    />
  );
}

export function ScopedConcertActivityTracker({
  concertId,
  organizationId,
}: Readonly<{ concertId: string; organizationId: string }>) {
  return (
    <ScopedPlanningActivityTracker
      activity={{
        activityType: "concert_detail_viewed",
        resourceId: concertId,
        resourceType: "concert",
      }}
      organizationId={organizationId}
    />
  );
}

function ScopedPlanningActivityTracker({
  activity,
  organizationId,
}: Readonly<{ activity: MeaningfulActivity; organizationId: string }>) {
  const recordActivity = useScopedPlanningActivityRecorder(organizationId);

  return (
    <MeaningfulActivityEffect
      activity={activity}
      recordActivity={recordActivity}
    />
  );
}

function useScopedPlanningActivityRecorder(organizationId: string) {
  return useCallback(
    async (activity: MeaningfulActivity): Promise<ActivityRecordResult> => {
      const invoke = toScopedPlanningActivityInvocation(
        organizationId,
        activity,
      );
      if (!invoke) {
        return { error: "Invalid scoped planning activity." };
      }

      return recordActivityWithOneOnlineRetry(
        invoke,
        "Planning activity could not be recorded.",
      );
    },
    [organizationId],
  );
}

type ScopedPlanningActivityInvocation = () => Promise<
  ScopedPlanningActivityResult
>;

function toScopedPlanningActivityInvocation(
  organizationId: string,
  activity: MeaningfulActivity,
): ScopedPlanningActivityInvocation | null {
  if (
    activity.activityType === "calendar_viewed" &&
    activity.resourceType === undefined &&
    activity.resourceId === undefined
  ) {
    return () => recordScopedCalendarViewedAction(organizationId);
  }

  if (
    activity.activityType === "rehearsal_detail_viewed" &&
    activity.resourceType === "rehearsal" &&
    activity.resourceId
  ) {
    const rehearsalId = activity.resourceId;
    return () =>
      recordScopedRehearsalDetailViewedAction(organizationId, rehearsalId);
  }

  if (
    activity.activityType === "concert_detail_viewed" &&
    activity.resourceType === "concert" &&
    activity.resourceId
  ) {
    const concertId = activity.resourceId;
    return () =>
      recordScopedConcertDetailViewedAction(organizationId, concertId);
  }

  return null;
}
