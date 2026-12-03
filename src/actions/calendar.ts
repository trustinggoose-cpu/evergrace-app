"use server";

import { requireViewer } from "@/lib/auth";
import { createEvent, markComplete, removeEvent } from "@/lib/calendar";
import { calendarEventIdSchema, calendarEventSchema } from "@/lib/validation";

import type { ActionResult } from "./member";

/**
 * Calendar server actions. Each one follows the member-action recipe: check
 * the viewer, validate with Zod, delegate to `src/lib/calendar.ts`, return a
 * plain result the form can show. Page refreshing is an observer's job.
 */

export async function createCalendarEvent(input: unknown): Promise<ActionResult> {
  const viewer = await requireViewer();
  const parsed = calendarEventSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Please check the form." };
  }

  const result = await createEvent(viewer, parsed.data);
  return result.ok ? { ok: true } : { ok: false, message: result.message };
}

export async function removeCalendarEvent(input: unknown): Promise<ActionResult> {
  const viewer = await requireViewer();
  const { eventId } = calendarEventIdSchema.parse(input);

  const result = await removeEvent(viewer, eventId);
  return result.ok ? { ok: true } : { ok: false, message: result.message };
}

export async function completeCalendarEvent(input: unknown): Promise<ActionResult> {
  const viewer = await requireViewer();
  const { eventId } = calendarEventIdSchema.parse(input);

  const result = await markComplete(viewer, eventId);
  return result.ok ? { ok: true } : { ok: false, message: result.message };
}

