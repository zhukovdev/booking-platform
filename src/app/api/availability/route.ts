import { NextResponse } from "next/server";
import { DatabaseOperationError } from "@/lib/db";
import { getHallDayAvailability } from "@/lib/schedule.server";
import { AvailabilityQuerySchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = AvailabilityQuerySchema.safeParse({
    hallId: searchParams.get("hallId") ?? "",
    date: searchParams.get("date") ?? "",
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Invalid hallId or date (expected YYYY-MM-DD)",
      },
      { status: 400 }
    );
  }

  try {
    const availability = await getHallDayAvailability(
      parsed.data.hallId,
      parsed.data.date
    );
    return NextResponse.json(availability, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof DatabaseOperationError) {
      return NextResponse.json(
        { error: "Сервис расписания временно недоступен" },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    throw err;
  }
}
