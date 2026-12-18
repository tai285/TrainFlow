// Business times are Malaysia time (UTC+8, no daylight saving). The API stores UTC.
const MY_OFFSET_MS = 8 * 60 * 60 * 1000;

/** "2026-12-20T09:00" typed in a datetime-local input (Malaysia time) -> ISO string with offset. */
export const localInputToIso = (v: string) => `${v.length === 16 ? `${v}:00` : v}+08:00`;

/** ISO (UTC) -> value for a datetime-local input, shown in Malaysia time. */
export const isoToLocalInput = (iso: string) => new Date(new Date(iso).getTime() + MY_OFFSET_MS).toISOString().slice(0, 16);
