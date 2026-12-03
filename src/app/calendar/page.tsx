import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { CalendarView } from "@/components/calendar/calendar-view";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { ReadAloudHeading } from "@/components/preferences-provider";
import { ButtonLink } from "@/components/ui/button";
import { getViewer } from "@/lib/auth";
import { monthParam, parseMonthParam, shiftMonth } from "@/lib/domain";
import { getCalendarMonth, getSchedulableVideos } from "@/lib/queries";

export const metadata: Metadata = { title: "Your calendar" };

/** The month shown comes from `?month=YYYY-MM`, so any month is linkable. */
export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const [{ month: monthRaw }, viewer] = await Promise.all([searchParams, getViewer()]);
  if (!viewer) redirect("/login?next=/calendar");

  const { year, month } = parseMonthParam(monthRaw);
  const [events, videos] = await Promise.all([
    getCalendarMonth(viewer, year, month),
    getSchedulableVideos(viewer),
  ]);

  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const heading = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <main className="shell pb-20 pt-11">
      <ReadAloudHeading text="Your calendar" />

      <h1 className="m-0 mb-1.5 text-[2.4em]">Your calendar</h1>
      <p className="mb-8 text-[1.25em] text-muted">
        Plan which videos to practise and when. Pick a day, then add a video or a short note.
      </p>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <ButtonLink
          href={`/calendar?month=${monthParam(prev.year, prev.month)}`}
          variant="outline"
          size="md"
          aria-label="Previous month"
        >
          <ChevronLeftIcon />
        </ButtonLink>
        <h2 className="m-0 min-w-[10ch] text-center text-[1.6em]" aria-live="polite">
          {heading}
        </h2>
        <ButtonLink
          href={`/calendar?month=${monthParam(next.year, next.month)}`}
          variant="outline"
          size="md"
          aria-label="Next month"
        >
          <ChevronRightIcon />
        </ButtonLink>
      </div>

      {/* Keyed by month so switching months resets the selected day. */}
      <CalendarView key={`${year}-${month}`} year={year} month={month} events={events} videos={videos} />
    </main>
  );
}
