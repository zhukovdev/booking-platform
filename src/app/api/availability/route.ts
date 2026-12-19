import { NextResponse } from "next/server";
import { HallId } from "@/data/halls";
import { getHallDayAvailability } from "@/lib/schedule.server";

const VALID_HALLS: HallId[] = ["alpha", "beta", "maly"];

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const hallId = searchParams.get("hallId") as HallId | null;
  const date = searchParams.get("date");

  if (!hallId || !VALID_HALLS.includes(hallId)) {
    return NextResponse.json({ error: "Invalid hallId" }, { status: 400 });
  }
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json(
      { error: "Invalid date format (expected YYYY-MM-DD)" },
      { status: 400 }
    );
  }

  const availability = await getHallDayAvailability(hallId, date);
  return NextResponse.json(availability);
}
