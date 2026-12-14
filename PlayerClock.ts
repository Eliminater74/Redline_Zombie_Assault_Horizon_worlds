/**
 * Wall-clock zones for the HUD.
 * Horizon's Date is the server clock, so each player stores a zone index
 * and the offset is applied here. US and Europe follow daylight saving.
 * Index 0 is US Eastern.
 */

export type ClockZone = {
  name: string;
  /** Minutes from UTC while standard time is in effect. Negative is behind UTC. */
  standardMinutes: number;
  dst: 'us' | 'eu' | 'au' | 'none';
};

export const CLOCK_ZONES: ClockZone[] = [
  { name: 'EASTERN', standardMinutes: -300, dst: 'us' },
  { name: 'CENTRAL', standardMinutes: -360, dst: 'us' },
  { name: 'MOUNTAIN', standardMinutes: -420, dst: 'us' },
  { name: 'ARIZONA', standardMinutes: -420, dst: 'none' },
  { name: 'PACIFIC', standardMinutes: -480, dst: 'us' },
  { name: 'ALASKA', standardMinutes: -540, dst: 'us' },
  { name: 'HAWAII', standardMinutes: -600, dst: 'none' },
  { name: 'UTC', standardMinutes: 0, dst: 'none' },
  { name: 'UK', standardMinutes: 0, dst: 'eu' },
  { name: 'EUROPE', standardMinutes: 60, dst: 'eu' },
  { name: 'INDIA', standardMinutes: 330, dst: 'none' },
  { name: 'CHINA', standardMinutes: 480, dst: 'none' },
  { name: 'JAPAN', standardMinutes: 540, dst: 'none' },
  { name: 'SYDNEY', standardMinutes: 600, dst: 'au' },
];

export function clockZoneAt(index: number): ClockZone {
  const i = Math.floor(index);
  if (i >= 0 && i < CLOCK_ZONES.length) return CLOCK_ZONES[i];
  return CLOCK_ZONES[0];
}

export function nextClockZone(index: number): number {
  const i = Math.floor(index);
  const base = i >= 0 && i < CLOCK_ZONES.length ? i : 0;
  return (base + 1) % CLOCK_ZONES.length;
}

/** Minutes to add to UTC to get this zone's wall clock. */
export function zoneOffsetMinutes(zone: ClockZone, utcMs: number): number {
  if (zone.dst === 'us' && usDaylight(utcMs, zone.standardMinutes)) return zone.standardMinutes + 60;
  if (zone.dst === 'eu' && euDaylight(utcMs)) return zone.standardMinutes + 60;
  if (zone.dst === 'au' && sydneyDaylight(utcMs)) return zone.standardMinutes + 60;
  return zone.standardMinutes;
}

/** 12-hour clock for a UTC instant shifted into the zone. */
export function formatZoneTime(utcMs: number, offsetMinutes: number): string {
  const local = new Date(utcMs + offsetMinutes * 60000);
  let h = local.getUTCHours();
  const m = pad2(local.getUTCMinutes());
  const s = pad2(local.getUTCSeconds());
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m}:${s} ${ampm}`;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function nthSunday(year: number, month: number, n: number): number {
  const firstDow = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const firstSunday = firstDow === 0 ? 1 : 1 + (7 - firstDow);
  return firstSunday + (n - 1) * 7;
}

function lastSunday(year: number, month: number): number {
  const last = new Date(Date.UTC(year, month + 1, 0));
  return last.getUTCDate() - last.getUTCDay();
}

/** US daylight time. standardMinutes is the zone's standard offset, such as -300 for Eastern. */
function usDaylight(utcMs: number, standardMinutes: number): boolean {
  const year = new Date(utcMs).getUTCFullYear();
  const startDay = nthSunday(year, 2, 2);
  const endDay = nthSunday(year, 10, 1);
  // 2:00 AM standard time, and 2:00 AM daylight time, expressed in UTC.
  const startUtc = Date.UTC(year, 2, startDay, 2, 0, 0) - standardMinutes * 60000;
  const endUtc = Date.UTC(year, 10, endDay, 2, 0, 0) - (standardMinutes + 60) * 60000;
  return utcMs >= startUtc && utcMs < endUtc;
}

/** UK and central Europe: last Sunday of March 01:00 UTC through last Sunday of October 01:00 UTC. */
function euDaylight(utcMs: number): boolean {
  const year = new Date(utcMs).getUTCFullYear();
  const start = Date.UTC(year, 2, lastSunday(year, 2), 1, 0, 0);
  const end = Date.UTC(year, 9, lastSunday(year, 9), 1, 0, 0);
  return utcMs >= start && utcMs < end;
}

/** Sydney: first Sunday of October 02:00 standard through first Sunday of April 03:00 daylight. */
function sydneyDaylight(utcMs: number): boolean {
  const year = new Date(utcMs).getUTCFullYear();
  const oct = nthSunday(year, 9, 1);
  const apr = nthSunday(year, 3, 1);
  const start = Date.UTC(year, 9, oct, 2, 0, 0) - 10 * 3600000;
  const end = Date.UTC(year, 3, apr, 3, 0, 0) - 11 * 3600000;
  return utcMs >= start || utcMs < end;
}
