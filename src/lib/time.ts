export const nowInstant = (): Temporal.Instant => Temporal.Now.instant();

export const instantFromEpochMs = (epochMilliseconds: number): Temporal.Instant => {
  return Temporal.Instant.fromEpochMilliseconds(epochMilliseconds);
};

export const instantFromIso = (isoTimestamp: string): Temporal.Instant => {
  return Temporal.Instant.from(isoTimestamp);
};

export const toEpochSeconds = (instant: Temporal.Instant): number => {
  return Math.floor(instant.epochMilliseconds / 1000);
};

export const elapsedMilliseconds = (later: Temporal.Instant, earlier: Temporal.Instant): number => {
  return later.epochMilliseconds - earlier.epochMilliseconds;
};

export const toZonedDateTime = (
  instant: Temporal.Instant,
  timeZone: string,
): Temporal.ZonedDateTime => {
  return instant.toZonedDateTimeISO(timeZone);
};
