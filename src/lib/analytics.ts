export type MetrikaGoal =
  | "hall_select"
  | "calc_share_url"
  | "proposal_open"
  | "booking_submit"
  | "calendar_ics_download"
  | "guest_memo_copy";

const METRIKA_COUNTER_ID = Number(process.env.NEXT_PUBLIC_METRIKA_ID ?? 0);

declare global {
  interface Window {
    ym?: (
      counterId: number,
      action: string,
      target: string,
      params?: Record<string, unknown>
    ) => void;
  }
}

export function reachGoal(
  goal: MetrikaGoal,
  params?: Record<string, unknown>
): void {
  if (typeof window === "undefined") return;
  if (typeof window.ym === "function") {
    try {
      if (METRIKA_COUNTER_ID) window.ym(METRIKA_COUNTER_ID, "reachGoal", goal, params);
    } catch {
      // Ignore analytics errors
    }
  }
}
