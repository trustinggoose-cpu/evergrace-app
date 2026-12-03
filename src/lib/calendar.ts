import "server-only";

import type { CalendarEvent } from "@prisma/client";
import { revalidatePath } from "next/cache";

import type { Viewer } from "./auth";
import { createCalendarSubject } from "./calendar-subject";
import { prisma } from "./db";
import {
  canView,
  isReminderDue,
  REMINDER_GRACE_MINUTES,
  REMINDER_LOOKAHEAD_MINUTES,
  type AccessLevel,
  type EventKind,
  type EventStatus,
} from "./domain";
import type { CalendarEventInput } from "./validation";

/**
 * Video calendar service — the Mini-Project's `CalendarService` (the Subject).
 *
 * Every change is saved first, then announced to the observers registered at
 * the bottom of this file. The server actions call these functions and nothing
 * else, so a new reaction to a calendar change never touches an action.
 */

export const calendarSubject = createCalendarSubject<CalendarEvent>();

export type CalendarResult = { ok: true; event: CalendarEvent } | { ok: false; message: string };

export async function createEvent(
  viewer: Viewer,
  input: CalendarEventInput,
): Promise<CalendarResult> {
  const videoId = input.kind === "VIDEO" ? input.videoId : undefined;

  if (input.kind === "VIDEO") {
    const video = videoId
      ? await prisma.video.findUnique({
          where: { id: videoId },
          select: { access: true, status: true },
        })
      : null;
    if (!video || video.status !== "PUBLISHED") {
      return { ok: false, message: "That video isn’t available." };
    }
    // The access rule is enforced here, not just by the form's choices.
    if (!canView({ access: video.access as AccessLevel }, viewer)) {
      return { ok: false, message: "Your plan doesn’t include that video." };
    }
  }

  const event = await prisma.calendarEvent.create({
    data: {
      creatorId: viewer.id,
      kind: input.kind,
      videoId: videoId ?? null,
      message: input.kind === "MESSAGE" ? (input.message ?? null) : null,
      scheduledAt: new Date(input.scheduledAt),
      notificationOn: input.notificationOn,
    },
  });

  await calendarSubject.notify(event, "ADDED");
  return { ok: true, event };
}

/** Events are personal: only their creator can change or remove them. */
export async function removeEvent(viewer: Viewer, eventId: string): Promise<CalendarResult> {
  const event = await prisma.calendarEvent.findFirst({
    where: { id: eventId, creatorId: viewer.id },
  });
  if (!event) return { ok: false, message: "That event no longer exists." };

  await prisma.calendarEvent.delete({ where: { id: event.id } });
  await calendarSubject.notify(event, "REMOVED");
  return { ok: true, event };
}

export async function markComplete(viewer: Viewer, eventId: string): Promise<CalendarResult> {
  const existing = await prisma.calendarEvent.findFirst({
    where: { id: eventId, creatorId: viewer.id },
  });
  if (!existing) return { ok: false, message: "That event no longer exists." };
  if ((existing.status as EventStatus) === "COMPLETED") return { ok: true, event: existing };

  const event = await prisma.calendarEvent.update({
    where: { id: existing.id },
    data: { status: "COMPLETED" },
  });
  await calendarSubject.notify(event, "COMPLETED");
  return { ok: true, event };
}

// ---------------------------------------------------------------------------
// Reminders
//
// Serverless hosting forgets in-memory timers between requests, so the Java
// `ScheduledExecutorService` has no equivalent here. A reminder is a
// Notification row (shown by the header bell), written either right away when
// an event is added close to its start, or by the cron route that calls
// `sendDueReminders` every few minutes.
// ---------------------------------------------------------------------------

const REMINDER_REASON = "Your scheduled session is about to start";

export async function deliverReminder(
  event: CalendarEvent,
  now: Date = new Date(),
): Promise<boolean> {
  if (
    !event.videoId ||
    !isReminderDue(
      {
        kind: event.kind as EventKind,
        status: event.status as EventStatus,
        notificationOn: event.notificationOn,
        scheduledAt: event.scheduledAt,
      },
      now,
    )
  ) {
    return false;
  }

  // Both paths can reach the same event; only the first one writes.
  const since = new Date(event.scheduledAt.getTime() - (REMINDER_LOOKAHEAD_MINUTES + 1) * 60_000);
  const already = await prisma.notification.findFirst({
    where: {
      userId: event.creatorId,
      videoId: event.videoId,
      reason: REMINDER_REASON,
      createdAt: { gte: since },
    },
    select: { id: true },
  });
  if (already) return false;

  await prisma.notification.create({
    data: { userId: event.creatorId, videoId: event.videoId, reason: REMINDER_REASON },
  });
  return true;
}

/** Called by the cron route. Returns how many reminders were written. */
export async function sendDueReminders(now: Date = new Date()): Promise<number> {
  const due = await prisma.calendarEvent.findMany({
    where: {
      kind: "VIDEO",
      status: "PLANNED",
      notificationOn: true,
      scheduledAt: {
        gte: new Date(now.getTime() - REMINDER_GRACE_MINUTES * 60_000),
        lte: new Date(now.getTime() + REMINDER_LOOKAHEAD_MINUTES * 60_000),
      },
    },
  });

  let sent = 0;
  for (const event of due) {
    if (await deliverReminder(event, now)) sent += 1;
  }
  return sent;
}

// ---------------------------------------------------------------------------
// Observers
// ---------------------------------------------------------------------------

/** Mini-Project `ListRefreshObserver`: redraw the calendar after any change. */
calendarSubject.addObserver(async () => {
  revalidatePath("/calendar");
});

/** Mini-Project `ReminderObserver`: an event added close to its start reminds at once. */
calendarSubject.addObserver(async (event, change) => {
  if (change === "ADDED") await deliverReminder(event);
});

/** Mini-Project `ConsoleLogObserver`: a development aid. */
calendarSubject.addObserver((event, change) => {
  if (process.env.NODE_ENV === "development") {
    console.log(`[calendar] ${change} ${event.kind} event ${event.id}`);
  }
});

