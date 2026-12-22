export type MetrikaGoal =
  | "hall_select"
  | "calc_share_url"
  | "proposal_open"
  | "booking_submit"
  | "calendar_ics_download"
  | "guest_memo_copy";

const METRIKA_COUNTER_ID = 10000000;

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
      window.ym(METRIKA_COUNTER_ID, "reachGoal", goal, params);
    } catch {
      // Ignore analytics errors
    }
  }
}
