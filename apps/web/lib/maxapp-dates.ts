// Delivery-date rules for the MAX mini app — must mirror the bot exactly
// (kb_date_options): Mon–Fri before 10:00 MSK → "today" is available,
// otherwise "tomorrow"; on Friday after 10:00 / weekend → next Monday.
// Pure functions only: the client renders the options and the server
// re-validates the submitted date, so both sides always agree.

export const DELIVERY_CUTOFF_HOUR = 10; // Moscow time

export interface DeliveryDateOption {
  value: "today" | "tomorrow" | "custom";
  label: string;
  iso: string; // YYYY-MM-DD, "" for "custom"
}

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

// Returns a Date whose *local* fields read as Moscow wall-clock time, so
// getDay()/getHours() below are MSK without depending on the server TZ.
export function mskNow(now: Date = new Date()): Date {
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000;
  return new Date(utcMs + 3 * 3_600_000); // MSK = UTC+3, no DST
}

function addDays(d: Date, days: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

function nextWorkingDay(d: Date): Date {
  const next = new Date(d);
  while (next.getDay() === 0 || next.getDay() === 6) next.setDate(next.getDate() + 1);
  return next;
}

function formatDayMonth(d: Date): string {
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" }).format(d);
}

/**
 * Checkout date options, same rules as the bot:
 * - Mon–Thu before 10:00 MSK: [Сегодня, Завтра]
 * - Mon–Thu from 10:00 MSK:   [Завтра]
 * - Friday before 10:00 MSK:  [Сегодня, В понедельник]
 * - Friday from 10:00 MSK:    [В понедельник]
 * - Saturday/Sunday:          [В понедельник]
 * Always ends with "Другая дата".
 */
export function deliveryDateOptions(now: Date = new Date()): DeliveryDateOption[] {
  const msk = mskNow(now);
  const weekday = msk.getDay(); // 0 = Sunday … 6 = Saturday
  const beforeCutoff = msk.getHours() < DELIVERY_CUTOFF_HOUR;
  const isWorkingDay = weekday >= 1 && weekday <= 5;
  const options: DeliveryDateOption[] = [];

  if (isWorkingDay && beforeCutoff) {
    options.push({ value: "today", label: "Сегодня", iso: isoDate(msk) });
  }

  if (weekday === 5 || weekday === 6 || weekday === 0) {
    // Fri/Sat/Sun → the next working day is Monday.
    const monday = nextWorkingDay(addDays(msk, 1));
    options.push({
      value: "tomorrow",
      label: `В понедельник, ${formatDayMonth(monday)}`,
      iso: isoDate(monday),
    });
  } else {
    options.push({ value: "tomorrow", label: "Завтра", iso: isoDate(addDays(msk, 1)) });
  }

  options.push({ value: "custom", label: "Другая дата", iso: "" });
  return options;
}

/** Earliest bookable date — the <input type="date" min> bound. */
export function earliestDeliveryDate(now: Date = new Date()): string {
  const first = deliveryDateOptions(now).find((option) => option.iso !== "");
  return first ? first.iso : isoDate(mskNow(now));
}

/** Strict YYYY-MM-DD parse; rejects impossible dates like 2026-13-45. */
export function parseIsoDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * Server-side guard (client validation alone is not enough): the submitted
 * date must be one of the offered options or a later valid date. That rejects
 * "today" after 10:00 MSK (earliest becomes tomorrow) and past dates.
 */
export function isDeliveryDateAllowed(iso: string, now: Date = new Date()): boolean {
  if (!parseIsoDate(iso)) return false;
  const options = deliveryDateOptions(now);
  if (options.some((option) => option.iso === iso)) return true;
  return iso >= earliestDeliveryDate(now);
}
