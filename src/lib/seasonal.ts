/**
 * Returns true during the Christmas season (December 1 – December 31 each year),
 * and automatically returns false starting January 1.
 */
export function isChristmasSeason(date: Date = new Date()): boolean {
  return date.getMonth() === 11; // 0-indexed: 11 = December
}
