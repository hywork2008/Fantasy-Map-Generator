/** Months counted from year 0, for cooldowns. */

export function ordinalMonth(year: number, month: number): number {
  return year * 12 + month;
}
