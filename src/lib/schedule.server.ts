import { HallId } from "@/data/halls";
import {
  isSupabaseConfigured,
  listActiveBookingsForHallDate,
  listManualBlocksForHallDate,
} from "@/lib/db";
import { BusyInterval, DayAvailability } from "@/lib/schedule";

function timeStrToDecimal(timeStr: string): number {
  const [h, m] = timeStr.split(":");
  return Number(h) + Number(m || 0) / 60;
}

/**
 * Возвращает реальную занятость зала на дату строго из Supabase
 * (активные заявки: pending = Холд, confirmed = Забронировано + ручные блокировки).
 * Режим сетов площадки: 09:00–23:00.
 */
export async function getHallDayAvailability(
  hallId: HallId,
  date: string
): Promise<DayAvailability> {
  const [activeBookings, manualBlocks] = await Promise.all([
    listActiveBookingsForHallDate(hallId, date),
    listManualBlocksForHallDate(hallId, date),
  ]);

  const bookingIntervals: BusyInterval[] = activeBookings.map((b) => {
    const startHour = timeStrToDecimal(b.startTime);
    return {
      startHour,
      endHour: startHour + b.hours,
      kind: b.status === "confirmed" ? "booked" : "hold",
      label:
        b.status === "confirmed"
          ? "Забронировано"
          : "Ожидает подтверждения",
    };
  });

  const manualIntervals: BusyInterval[] = manualBlocks.map((m) => ({
    startHour: m.startHour,
    endHour: m.endHour,
    kind: "booked",
    label: m.note || "Закрыто администратором",
  }));

  return {
    hallId,
    date,
    source: isSupabaseConfigured() ? "supabase" : "memory-demo",
    openHour: 9,
    closeHour: 23,
    busyIntervals: [...manualIntervals, ...bookingIntervals],
  };
}
