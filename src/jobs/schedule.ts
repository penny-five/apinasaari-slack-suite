import { toZonedDateTime } from "../lib/time";

type DayOfWeek = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";

// ISO 8601 dayOfWeek from Temporal.ZonedDateTime is 1 (Mon) through 7 (Sun).
const ISO_WEEKDAYS: Record<number, DayOfWeek> = {
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
  7: "Sun",
};

export type JobSchedule =
  | { readonly kind: "hourly" }
  | { readonly kind: "daily"; readonly hours: readonly number[] }
  | {
      readonly kind: "weekly";
      readonly daysOfWeek: readonly DayOfWeek[];
      readonly hours: readonly number[];
    };

interface LocalDateParts {
  readonly weekday: DayOfWeek;
  readonly hour: number;
}

export class ScheduleMatcher {
  private readonly timeZone: string;

  public constructor(timeZone: string) {
    if (timeZone.trim().length === 0) {
      throw new Error("ScheduleMatcher requires a non-empty IANA timeZone");
    }
    this.timeZone = timeZone;
  }

  public getLocalParts(instant: Temporal.Instant): LocalDateParts {
    const zoned = toZonedDateTime(instant, this.timeZone);
    const weekday = ISO_WEEKDAYS[zoned.dayOfWeek];

    if (!weekday) {
      throw new Error(`Unexpected ISO dayOfWeek ${zoned.dayOfWeek} for ${instant.toString()}`);
    }

    return {
      weekday,
      hour: zoned.hour,
    };
  }

  public isDue(schedule: JobSchedule, now: Temporal.Instant): boolean {
    if (schedule.kind === "hourly") {
      return true;
    }

    const local = this.getLocalParts(now);

    if (schedule.kind === "daily") {
      return schedule.hours.includes(local.hour);
    }

    return schedule.daysOfWeek.includes(local.weekday) && schedule.hours.includes(local.hour);
  }
}
