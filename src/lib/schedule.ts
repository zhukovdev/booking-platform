import { HallId, RENTAL_SETS, SetId } from "@/data/halls";

export type BusyKind = "booked" | "hold";

export interface BusyInterval {
  startHour: number; // can be fractional, e.g. 10.5 = 10:30
  endHour: number; // exclusive, e.g. 14.0 = 14:00
  kind: BusyKind;
  label?: string;
}

export interface DayAvailability {
  hallId: HallId;
  date: string;
  source: "supabase" | "memory-demo";
  openHour: number;
  closeHour: number;
  busyIntervals: BusyInterval[];
}

export interface SetAvailabilityState {
  setId: SetId;
  available: boolean;
  kind?: BusyKind;
  label?: string;
}

export function isRangeAvailable(
  startHourDecimal: number,
  durationHours: number,
  busyIntervals: BusyInterval[]
): boolean {
  const endHourDecimal = startHourDecimal + durationHours;
  if (startHourDecimal < 9 || endHourDecimal > 23) return false;
  return !busyIntervals.some(
    (b) => startHourDecimal < b.endHour && endHourDecimal > b.startHour
  );
}

export function getSetAvailability(
  setId: SetId,
  busyIntervals: BusyInterval[]
): SetAvailabilityState {
  const spec = RENTAL_SETS.find((s) => s.id === setId);
  if (!spec) {
    return { setId, available: false };
  }

  const overlapping = busyIntervals.filter(
    (b) => spec.startHour < b.endHour && spec.endHour > b.startHour
  );

  if (overlapping.length === 0) {
    return { setId, available: true };
  }

  const bookedItem = overlapping.find((b) => b.kind === "booked");
  const chosen = bookedItem ?? overlapping[0];
  return {
    setId,
    available: false,
    kind: chosen.kind,
    label: chosen.label,
  };
}

export function findFirstAvailableSet(
  busyIntervals: BusyInterval[]
): SetId | null {
  for (const s of RENTAL_SETS) {
    if (getSetAvailability(s.id, busyIntervals).available) {
      return s.id;
    }
  }
  return null;
}
