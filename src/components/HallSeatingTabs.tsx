"use client";

import { useState } from "react";
import {
  HallId,
  SeatingFormat,
  getSeatingFormatsForHall,
} from "@/data/halls";
import {
  SHOW_SEATING_SCHEME,
  SeatingDiagram,
} from "@/components/SeatingDiagram";

interface HallSeatingTabsProps {
  hallId: HallId;
  areaSqm: number;
  seatingCapacity: Record<SeatingFormat, number>;
}

export function HallSeatingTabs({
  hallId,
  areaSqm,
  seatingCapacity,
}: HallSeatingTabsProps) {
  const formats = getSeatingFormatsForHall(hallId);
  const [active, setActive] = useState<SeatingFormat>(
    formats[0]?.id ?? "negotiations"
  );

  const safeActive = formats.some((f) => f.id === active)
    ? active
    : (formats[0]?.id ?? "negotiations");
  const cap = seatingCapacity[safeActive];

  const gridClass =
    formats.length === 2
      ? "grid-cols-1 sm:grid-cols-2"
      : "grid-cols-1 sm:grid-cols-3";

  return (
    <div className="space-y-3">
      {SHOW_SEATING_SCHEME ? (
        <div className={`grid gap-2 ${gridClass}`}>
          {formats.map((fmt) => {
            const fmtCap = seatingCapacity[fmt.id];
            const isSelected = safeActive === fmt.id;
            return (
              <button
                key={fmt.id}
                type="button"
                onClick={() => setActive(fmt.id)}
                className={`p-2.5 border text-left rounded-[2px] transition-colors cursor-pointer ${
                  isSelected
                    ? "border-accent bg-subtle"
                    : "border-hairline bg-surface hover:border-ink"
                }`}
              >
                <span className="block text-xs font-medium text-ink">
                  {fmt.label}
                </span>
                <span className="block text-[11px] text-muted tabular-nums">
                  до {fmtCap} чел.
                </span>
                <span className="mt-1 block text-[11px] leading-snug text-muted">
                  {fmt.description}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <dl className={`grid gap-2 ${gridClass}`}>
          {formats.map((fmt) => {
            const fmtCap = seatingCapacity[fmt.id];
            return (
              <div
                key={fmt.id}
                className="p-3 border border-hairline bg-canvas/50 rounded-[2px]"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-xs font-medium text-ink">{fmt.label}</dt>
                  <dd className="text-[11px] text-muted tabular-nums shrink-0">
                    до {fmtCap} чел.
                  </dd>
                </div>
                <dd className="mt-1.5 text-[11px] leading-snug text-muted">
                  {fmt.description}
                </dd>
              </div>
            );
          })}
        </dl>
      )}

      {hallId === "maly" && (
        <p className="text-[11px] leading-relaxed text-muted">
          В «Малом зале» используются комбинации прямоугольных столов 120×60 см
          (посадка: 2 человека по длинной стороне и 1 по короткой).
        </p>
      )}

      {SHOW_SEATING_SCHEME && (
        <SeatingDiagram
          hallId={hallId}
          seating={safeActive}
          capacity={cap}
          areaSqm={areaSqm}
        />
      )}
    </div>
  );
}
