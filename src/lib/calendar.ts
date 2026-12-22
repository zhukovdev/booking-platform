import { SITE_CONTACTS } from "@/data/halls";

export interface CalendarSlotItem {
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
}

export interface CalendarEventInput {
  bookingId: string;
  hallName: string;
  floor: number;
  date: string; // primary YYYY-MM-DD
  startTime: string; // primary HH:MM
  endTime: string; // primary HH:MM
  slots?: CalendarSlotItem[];
  seatingLabel: string;
  totalFormatted: string;
}

function toCompactDateTime(dateIso: string, timeHm: string): string {
  const [y, m, d] = dateIso.split("-");
  const [hh, mm] = timeHm.split(":");
  return `${y}${m}${d}T${hh}${mm}00`;
}

export function buildIcsContent(ev: CalendarEventInput): string {
  const dtStamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

  const summary = `Аренда зала «${ev.hallName}» — Площадка (${ev.bookingId})`;
  const description = [
    `Номер заявки: ${ev.bookingId}`,
    `Зал: «${ev.hallName}», ${ev.floor} этаж`,
    `Рассадка: ${ev.seatingLabel}`,
    `Расчёт: ${ev.totalFormatted}`,
    `Телефон площадки: ${SITE_CONTACTS.phoneDisplay}`,
  ].join("\\n");

  const items: CalendarSlotItem[] =
    ev.slots && ev.slots.length > 0
      ? ev.slots
      : [{ date: ev.date, startTime: ev.startTime, endTime: ev.endTime }];

  const vevents = items.map((slot, idx) => {
    const dtStart = toCompactDateTime(slot.date, slot.startTime);
    const dtEnd = toCompactDateTime(slot.date, slot.endTime);
    const uidSuffix = items.length > 1 ? `-${idx + 1}` : "";
    return [
      "BEGIN:VEVENT",
      `UID:${ev.bookingId}${uidSuffix}@example.com`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=Europe/Moscow:${dtStart}`,
      `DTEND;TZID=Europe/Moscow:${dtEnd}`,
      `SUMMARY:${summary}`,
      `LOCATION:${SITE_CONTACTS.address} (${ev.floor} этаж)`,
      `DESCRIPTION:${description}`,
      "END:VEVENT",
    ].join("\r\n");
  });

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Booking Platform//example.com//RU",
    "CALSCALE:GREGORIAN",
    ...vevents,
    "END:VCALENDAR",
  ].join("\r\n");
}

export function buildGoogleCalendarUrl(ev: CalendarEventInput): string {
  const dtStart = toCompactDateTime(ev.date, ev.startTime);
  const dtEnd = toCompactDateTime(ev.date, ev.endTime);
  const text = `Аренда зала «${ev.hallName}» — Площадка`;
  const extraSlots =
    ev.slots && ev.slots.length > 1
      ? ` Все блоки бронирования: ${ev.slots
          .map((s) => `${s.date} (${s.startTime}–${s.endTime})`)
          .join(", ")}.`
      : "";
  const details = `Бронь ${ev.bookingId}. Зал «${ev.hallName}» (${ev.floor} этаж), рассадка: ${ev.seatingLabel}.${extraSlots} Контакт: ${SITE_CONTACTS.phoneDisplay}`;

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text,
    dates: `${dtStart}/${dtEnd}`,
    ctz: "Europe/Moscow",
    location: SITE_CONTACTS.address,
    details,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
