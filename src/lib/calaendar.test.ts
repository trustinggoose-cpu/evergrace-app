import { describe, expect, it } from "vitest";

import { createCalendarSubject, type CalendarChange } from "./calendar-subject";
import {
  buildMonthGrid,
  eventTitle,
  isEventPast,
  isReminderDue,
  localDayKey,
  monthParam,
  parseMonthParam,
  shiftMonth,
} from "./domain";

const NOW = new Date(2026, 11, 2, 9, 0, 0); // 2 Dec 2026, 09:00 local

function minutesFromNow(minutes: number): Date {
  return new Date(NOW.getTime() + minutes * 60_000);
}

const plannedVideo = {
  kind: "VIDEO" as const,
  status: "PLANNED" as const,
  notificationOn: true,
};

describe("month helpers", () => {
  it("builds whole weeks that start on Sunday and pad with neighbouring days", () => {
    const weeks = buildMonthGrid(2026, 12); // 1 Dec 2026 is a Tuesday
    expect(weeks).toHaveLength(5);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks[0]![0]).toEqual({ key: "2026-11-29", day: 29, inMonth: false });
    expect(weeks[0]![2]).toEqual({ key: "2026-12-01", day: 1, inMonth: true });
    expect(weeks[4]![6]).toEqual({ key: "2027-01-02", day: 2, inMonth: false });
  });

  it("counts every day of the month exactly once as in-month", () => {
    const inMonth = buildMonthGrid(2028, 2).flat().filter((cell) => cell.inMonth);
    expect(inMonth).toHaveLength(29); // 2028 is a leap year
  });

  it("rolls the year when moving past either end", () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(shiftMonth(2026, 6, 0)).toEqual({ year: 2026, month: 6 });
  });

  it("reads ?month=YYYY-MM and falls back to the current month", () => {
    expect(parseMonthParam("2027-03", NOW)).toEqual({ year: 2027, month: 3 });
    expect(parseMonthParam("2027-13", NOW)).toEqual({ year: 2026, month: 12 });
    expect(parseMonthParam("garbage", NOW)).toEqual({ year: 2026, month: 12 });
    expect(parseMonthParam(undefined, NOW)).toEqual({ year: 2026, month: 12 });
    expect(monthParam(2026, 3)).toBe("2026-03");
  });

  it("makes a local day key that matches the grid's keys", () => {
    expect(localDayKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});

describe("event rules", () => {
  it("knows when an event is in the past", () => {
    expect(isEventPast(minutesFromNow(-1), NOW)).toBe(true);
    expect(isEventPast(minutesFromNow(1), NOW)).toBe(false);
  });

  it("titles a video event by its video and a message event by its text", () => {
    expect(eventTitle({ kind: "VIDEO", message: null, video: { title: "Seated Balance" } })).toBe(
      "Seated Balance",
    );
    expect(eventTitle({ kind: "MESSAGE", message: "  Stretch  ", video: null })).toBe("Stretch");
    expect(eventTitle({ kind: "MESSAGE", message: null })).toBe("Message");
  });
});

describe("reminders", () => {
  it("is due inside the lookahead window", () => {
    expect(isReminderDue({ ...plannedVideo, scheduledAt: minutesFromNow(10) }, NOW)).toBe(true);
    expect(isReminderDue({ ...plannedVideo, scheduledAt: minutesFromNow(15) }, NOW)).toBe(true);
  });

  it("is not due too early, or long after the event", () => {
    expect(isReminderDue({ ...plannedVideo, scheduledAt: minutesFromNow(16) }, NOW)).toBe(false);
    expect(isReminderDue({ ...plannedVideo, scheduledAt: minutesFromNow(-30) }, NOW)).toBe(true);
    expect(isReminderDue({ ...plannedVideo, scheduledAt: minutesFromNow(-61) }, NOW)).toBe(false);
  });

  it("is never due for finished events, switched-off reminders, or messages", () => {
    const scheduledAt = minutesFromNow(5);
    expect(isReminderDue({ ...plannedVideo, status: "COMPLETED", scheduledAt }, NOW)).toBe(false);
    expect(isReminderDue({ ...plannedVideo, status: "SKIPPED", scheduledAt }, NOW)).toBe(false);
    expect(isReminderDue({ ...plannedVideo, notificationOn: false, scheduledAt }, NOW)).toBe(false);
    expect(isReminderDue({ ...plannedVideo, kind: "MESSAGE", scheduledAt }, NOW)).toBe(false);
  });
});

describe("calendar subject (Observer pattern)", () => {
  type Seen = { event: string; change: CalendarChange };

  it("tells every registered observer about a change", async () => {
    const subject = createCalendarSubject<string>();
    const a: Seen[] = [];
    const b: Seen[] = [];
    subject.addObserver((event, change) => void a.push({ event, change }));
    subject.addObserver((event, change) => void b.push({ event, change }));

    await subject.notify("e1", "ADDED");

    expect(a).toEqual([{ event: "e1", change: "ADDED" }]);
    expect(b).toEqual([{ event: "e1", change: "ADDED" }]);
  });

  it("stops telling an observer once it is removed", async () => {
    const subject = createCalendarSubject<string>();
    const seen: Seen[] = [];
    const unsubscribe = subject.addObserver((event, change) => void seen.push({ event, change }));

    await subject.notify("e1", "ADDED");
    unsubscribe();
    await subject.notify("e1", "REMOVED");

    expect(seen).toHaveLength(1);
    expect(subject.observerCount()).toBe(0);
  });

  it("does not register the same observer twice", async () => {
    const subject = createCalendarSubject<string>();
    const seen: Seen[] = [];
    const observer = (event: string, change: CalendarChange) => void seen.push({ event, change });
    subject.addObserver(observer);
    subject.addObserver(observer);

    await subject.notify("e1", "COMPLETED");

    expect(seen).toHaveLength(1);
  });

  it("lets one observer fail without stopping the others", async () => {
    const errors: unknown[] = [];
    const subject = createCalendarSubject<string>((error) => errors.push(error));
    const seen: Seen[] = [];
    subject.addObserver(() => {
      throw new Error("boom");
    });
    subject.addObserver(async () => {
      throw new Error("async boom");
    });
    subject.addObserver((event, change) => void seen.push({ event, change }));

    await subject.notify("e1", "ADDED");

    expect(seen).toHaveLength(1);
    expect(errors).toHaveLength(2);
  });

  it("allows an observer to unregister itself while being notified", async () => {
    const subject = createCalendarSubject<string>();
    const seen: string[] = [];
    const once = () => {
      seen.push("once");
      subject.removeObserver(once);
    };
    subject.addObserver(once);
    subject.addObserver(() => void seen.push("always"));

    await subject.notify("e1", "ADDED");
    await subject.notify("e2", "ADDED");

    expect(seen).toEqual(["once", "always", "always"]);
  });
});

