"use client";

import { CalendarPlus } from "lucide-react";
import { SITE_CONTACTS } from "@/data/halls";

interface EventIcsButtonProps {
  slug: string;
  title: string;
  hallName: string;
  floor: number;
  eventDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  organizerNote?: string | null;
}

function compactDateTime(dateIso: string, timeHm: string): string {
  const [y, m, d] = dateIso.split("-");
  const [hh, mm] = (timeHm || "10:00").split(":");
  return `${y}${m}${d}T${String(hh).padStart(2, "0")}${String(
    mm || "00"
  ).padStart(2, "0")}00`;
}

export function EventIcsButton({
  slug,
  title,
  hallName,
  floor,
  eventDate,
  startTime,
  endTime,
  organizerNote,
}: EventIcsButtonProps) {
  const handleDownload = () => {
    const dtStart = compactDateTime(eventDate, startTime);
    const dtEnd = compactDateTime(eventDate, endTime);
    const dtStamp = new Date()
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, "");

    const descLines = [
      `Зал: «${hallName}», ${floor} этаж`,
      `Адрес: ${SITE_CONTACTS.address} (метро — 5 мин пешком)`,
      organizerNote ? `Примечание: ${organizerNote}` : null,
      `Телефон площадки: ${SITE_CONTACTS.phoneDisplay}`,
    ]
      .filter(Boolean)
      .join("\\n");

    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Booking Platform//example.com//RU",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      `UID:event-${slug}@example.com`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=Europe/Moscow:${dtStart}`,
      `DTEND;TZID=Europe/Moscow:${dtEnd}`,
      `SUMMARY:${title}`,
      `LOCATION:${SITE_CONTACTS.address} (${floor} этаж, зал «${hallName}»)`,
      `DESCRIPTION:${descLines}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `event-${slug}-booking.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <button
      type="button"
      onClick={handleDownload}
      className="inline-flex items-center justify-center gap-2 bg-ink text-surface px-6 py-3.5 text-sm font-medium rounded-[2px] hover:bg-accent transition-colors cursor-pointer"
    >
      <CalendarPlus className="h-4 w-4" />
      <span>Добавить в календарь (.ics)</span>
    </button>
  );
}
