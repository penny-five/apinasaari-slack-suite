import { describe, expect, it } from "vitest";
import { instantFromIso } from "../lib/time";
import { type JobSchedule, ScheduleMatcher } from "./schedule";

describe("ScheduleMatcher", () => {
  it("matches Europe/Helsinki hours across winter (UTC+2) and summer DST (UTC+3)", () => {
    const matcher = new ScheduleMatcher("Europe/Helsinki");
    const epicSchedule: JobSchedule = {
      kind: "weekly",
      daysOfWeek: ["Thu"],
      hours: [18],
    };

    // Thursday 2026-01-15 16:00 UTC === 18:00 Europe/Helsinki (UTC+2)
    expect(matcher.isDue(epicSchedule, instantFromIso("2026-01-15T16:00:00Z"))).toBe(true);
    expect(matcher.isDue(epicSchedule, instantFromIso("2026-01-15T15:00:00Z"))).toBe(false);

    // Thursday 2026-07-16 15:00 UTC === 18:00 Europe/Helsinki (UTC+3 DST)
    expect(matcher.isDue(epicSchedule, instantFromIso("2026-07-16T15:00:00Z"))).toBe(true);
    expect(matcher.isDue(epicSchedule, instantFromIso("2026-07-16T16:00:00Z"))).toBe(false);
  });
});
