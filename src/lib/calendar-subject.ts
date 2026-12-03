/**
 * The Observer pattern's Subject for the video calendar.
 *
 * Deliberately free of Prisma, React, and Next so it can be unit-tested
 * (src/lib/calendar.test.ts). `calendar.ts` owns the one real instance and
 * registers the concrete observers; actions never call a reaction directly,
 * so adding a new one (an email, a log line) means registering a function,
 * not editing the action — the coupling `setVideoStatus` → `fanOutNewVideo`
 * has today.
 */

export type CalendarChange = "ADDED" | "REMOVED" | "COMPLETED";

/** Any function with this shape is an observer — no interface to implement. */
export type CalendarObserver<E> = (event: E, change: CalendarChange) => void | Promise<void>;

export function createCalendarSubject<E>(
  onError: (error: unknown) => void = (error) => console.error("[calendar] observer failed", error),
) {
  const observers: CalendarObserver<E>[] = [];

  return {
    /** Register an observer. Returns a function that unregisters it. */
    addObserver(observer: CalendarObserver<E>): () => void {
      if (!observers.includes(observer)) observers.push(observer);
      return () => this.removeObserver(observer);
    },

    removeObserver(observer: CalendarObserver<E>): void {
      const index = observers.indexOf(observer);
      if (index !== -1) observers.splice(index, 1);
    },

    observerCount(): number {
      return observers.length;
    },

    /**
     * Tell every observer about a change. Loops over a copy, so an observer
     * may unregister itself, and one failing observer never stops the others:
     * the change has already been saved, so a broken reminder must not turn
     * into a failed request.
     */
    async notify(event: E, change: CalendarChange): Promise<void> {
      const results = await Promise.allSettled(
        [...observers].map(async (observer) => observer(event, change)),
      );
      for (const result of results) {
        if (result.status === "rejected") onError(result.reason);
      }
    },
  };
}

