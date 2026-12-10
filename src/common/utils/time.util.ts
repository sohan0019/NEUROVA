export function minutesBetween(earlierIso: string, laterIso: string): number {
  return Math.floor((Date.parse(laterIso) - Date.parse(earlierIso)) / 60_000);
}
