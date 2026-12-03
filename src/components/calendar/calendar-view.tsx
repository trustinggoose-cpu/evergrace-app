"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition, type FormEvent } from "react";

import {
  completeCalendarEvent,
  createCalendarEvent,
  removeCalendarEvent,
} from "@/actions/calendar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import {
  buildMonthGrid,
  EVENT_STATUS_LABEL,
  eventTitle,
  formatDuration,
  isEventPast,
  localDayKey,
  type EventKind,
} from "@/lib/domain";
import type { CalendarEventItem, SchedulableVideo } from "@/lib/queries";
import { cn } from "@/lib/utils";

const WEEKDAYS = [
  { short: "Sun", long: "Sunday" },
  { short: "Mon", long: "Monday" },
  { short: "Tue", long: "Tuesday" },
  { short: "Wed", long: "Wednesday" },
  { short: "Thu", long: "Thursday" },
  { short: "Fri", long: "Friday" },
  { short: "Sat", long: "Saturday" },
];

type Feedback = { ok: boolean; message: string } | null;

function dayLabel(key: string): string {
  return new Date(`${key}T00:00:00`).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/**
 * The month grid, the chosen day's events, and the add-event form.
 *
 * Replaces the Swing `CalendarWindow` + `MonthCalendarPanel`. Events arrive as
 * ISO timestamps and are grouped by the *browser's* local day, so everything
 * time-dependent renders only after mount — the server has no idea which time
 * zone the member is in, and rendering there would cause a hydration mismatch.
 */
export function CalendarView({
  year,
  month,
  events,
  videos,
}: {
  year: number;
  month: number;
  events: CalendarEventItem[];
  videos: SchedulableVideo[];
}) {
  const [mounted, setMounted] = useState(false);
  const [selectedKey, setSelectedKey] = useState(`${year}-${String(month).padStart(2, "0")}-01`);
  const [kind, setKind] = useState<EventKind>("VIDEO");
  const [videoId, setVideoId] = useState(videos[0]?.id ?? "");
  const [text, setText] = useState("");
  const [time, setTime] = useState("09:00");
  const [notificationOn, setNotificationOn] = useState(true);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    // Open on today when it is in the month being shown.
    const today = localDayKey(new Date());
    if (today.startsWith(`${year}-${String(month).padStart(2, "0")}`)) setSelectedKey(today);
    setMounted(true);
  }, [year, month]);

  const weeks = useMemo(() => buildMonthGrid(year, month), [year, month]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const event of events) {
      const key = localDayKey(new Date(event.scheduledAt));
      map.set(key, [...(map.get(key) ?? []), event]);
    }
    return map;
  }, [events]);

  if (!mounted) {
    return (
      <p className="text-[1.15em] text-muted" role="status">
        Loading your calendar…
      </p>
    );
  }

  const todayKey = localDayKey(new Date());
  const dayEvents = eventsByDay.get(selectedKey) ?? [];

  function run(action: () => Promise<{ ok: boolean; message?: string }>, success: string) {
    startTransition(async () => {
      const result = await action();
      setFeedback({
        ok: result.ok,
        message: result.ok ? success : (result.message ?? "Something went wrong."),
      });
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const when = new Date(`${selectedKey}T${time}`);
    if (Number.isNaN(when.getTime())) {
      setFeedback({ ok: false, message: "Please choose a valid time." });
      return;
    }
    run(
      () =>
        createCalendarEvent({
          kind,
          videoId: kind === "VIDEO" ? videoId : undefined,
          message: kind === "MESSAGE" ? text : undefined,
          scheduledAt: when.toISOString(),
          notificationOn,
        }),
      "Added to your calendar.",
    );
    if (kind === "MESSAGE") setText("");
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
      {/* Month grid */}
      <Card className="p-4 sm:p-6">
        <table className="w-full table-fixed border-separate border-spacing-1.5">
          <caption className="sr-only">Pick a day to see or add its events.</caption>
          <thead>
            <tr>
              {WEEKDAYS.map((day) => (
                <th
                  key={day.long}
                  scope="col"
                  abbr={day.long}
                  className="pb-1 text-[0.9em] font-bold text-muted"
                >
                  {day.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]!.key}>
                {week.map((cell) => {
                  const count = eventsByDay.get(cell.key)?.length ?? 0;
                  const selected = cell.key === selectedKey;
                  return (
                    <td key={cell.key} className="p-0">
                      <button
                        type="button"
                        onClick={() => setSelectedKey(cell.key)}
                        aria-pressed={selected}
                        aria-current={cell.key === todayKey ? "date" : undefined}
                        aria-label={`${dayLabel(cell.key)}, ${count} event${count === 1 ? "" : "s"}`}
                        className={cn(
                          "flex min-h-[64px] w-full flex-col items-center justify-start gap-1 rounded-control border-2 px-1 py-2 font-semibold transition-colors",
                          selected
                            ? "border-accent bg-accent-soft text-accent-dark"
                            : "border-line bg-bg hover:bg-accent-soft",
                          !cell.inMonth && "text-muted opacity-70",
                          cell.key === todayKey && !selected && "border-accent-dark",
                        )}
                      >
                        <span>{cell.day}</span>
                        {count > 0 ? (
                          <span className="rounded-full bg-accent px-2 text-[0.75em] font-bold text-white">
                            {count}
                          </span>
                        ) : null}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {/* Chosen day: its events, then the form */}
      <div className="flex flex-col gap-6">
        <Card>
          <h2 className="m-0 mb-4 text-[1.4em]">{dayLabel(selectedKey)}</h2>

          {dayEvents.length === 0 ? (
            <p className="m-0 text-muted">Nothing planned for this day yet.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {dayEvents.map((item) => {
                const title = eventTitle(item);
                const past = isEventPast(new Date(item.scheduledAt));
                return (
                  <li key={item.id} className="rounded-control border-2 border-line bg-bg p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-bold">{timeLabel(item.scheduledAt)}</span>
                      <span className="text-[0.9em] font-semibold text-muted">
                        {EVENT_STATUS_LABEL[item.status]}
                        {item.status === "PLANNED" && past ? " · Past due" : ""}
                      </span>
                    </div>

                    {item.video ? (
                      <Link
                        href={`/library/${item.video.slug}`}
                        className="mt-1 block text-[1.1em] font-semibold underline"
                      >
                        {title}
                      </Link>
                    ) : (
                      <p className="m-0 mt-1 text-[1.1em]">{title}</p>
                    )}

                    {item.video ? (
                      <p className="m-0 mt-1 text-[0.95em] text-muted">
                        {formatDuration(item.video.duration)} · {item.percentWatched ?? 0}% watched
                        {item.notificationOn ? " · Reminder on" : ""}
                      </p>
                    ) : null}

                    <div className="mt-3 flex flex-wrap gap-2">
                      {item.status === "PLANNED" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() =>
                            run(
                              () => completeCalendarEvent({ eventId: item.id }),
                              "Marked as done.",
                            )
                          }
                        >
                          Mark complete
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={pending}
                        aria-label={`Remove ${title}`}
                        onClick={() =>
                          run(() => removeCalendarEvent({ eventId: item.id }), "Removed.")
                        }
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="m-0 mb-4 text-[1.4em]">Add to {dayLabel(selectedKey)}</h2>
          <form onSubmit={submit} className="flex flex-col gap-4">
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-2 font-semibold">What would you like to add?</legend>
              <div className="flex flex-wrap gap-5">
                {(["VIDEO", "MESSAGE"] as const).map((option) => (
                  <label key={option} className="flex min-h-touch items-center gap-2 font-semibold">
                    <input
                      type="radio"
                      name="kind"
                      value={option}
                      checked={kind === option}
                      onChange={() => setKind(option)}
                      className="h-5 w-5"
                    />
                    {option === "VIDEO" ? "A video" : "A short message"}
                  </label>
                ))}
              </div>
            </fieldset>

            {kind === "VIDEO" ? (
              <Field
                label="Video"
                htmlFor="calendar-video"
                error={videos.length === 0 ? "No videos are available on your plan yet." : undefined}
              >
                <Select
                  id="calendar-video"
                  value={videoId}
                  onChange={(e) => setVideoId(e.target.value)}
                  disabled={videos.length === 0}
                >
                  {videos.map((video) => (
                    <option key={video.id} value={video.id}>
                      {video.title} ({formatDuration(video.duration)})
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Field label="Message" htmlFor="calendar-message" hint="Up to 200 characters.">
                <Input
                  id="calendar-message"
                  value={text}
                  maxLength={200}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="e.g. Stretch before breakfast"
                />
              </Field>
            )}

            <Field label="Time" htmlFor="calendar-time">
              <Input
                id="calendar-time"
                type="time"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </Field>

            <label className="flex min-h-touch items-center gap-3 font-semibold">
              <input
                type="checkbox"
                checked={notificationOn}
                onChange={(e) => setNotificationOn(e.target.checked)}
                disabled={kind === "MESSAGE"}
                className="h-5 w-5"
              />
              <span>
                Remind me
                {kind === "MESSAGE" ? (
                  <span className="block text-[0.9em] font-normal text-muted">
                    Reminders are sent for videos only.
                  </span>
                ) : null}
              </span>
            </label>

            <Button type="submit" disabled={pending || (kind === "VIDEO" && !videoId)}>
              {pending ? "Saving…" : "Add to calendar"}
            </Button>
          </form>
        </Card>

        <p
          role="status"
          aria-live="polite"
          className={cn(
            "m-0 min-h-[1.5em] font-semibold",
            feedback && (feedback.ok ? "text-success" : "text-warn"),
          )}
        >
          {feedback?.message}
        </p>
      </div>
    </div>
  );
}
