import { HallId, SeatingFormat } from "@/data/halls";

/**
 * Временный флаг отображения графической SVG-схемы рассадки.
 * Установите true после доработки масштаба схем, чтобы вернуть план зала.
 */
export const SHOW_SEATING_SCHEME = false;

interface SeatingDiagramProps {
  hallId?: HallId;
  seating: SeatingFormat;
  capacity: number;
  areaSqm: number;
}

/**
 * Архитектурная чертёжная схема рассадки (вид сверху).
 * Для «Малого зала» (hallId === "maly") физических круглых столов нет:
 * отрисовываются только комбинации прямоугольных столов 120×60 см
 * (посадка: 2 человека по длинной стороне и 1 по короткой).
 */
export function SeatingDiagram({
  hallId,
  seating,
  capacity,
  areaSqm,
}: SeatingDiagramProps) {
  if (!SHOW_SEATING_SCHEME) return null;

  const isMaly = hallId === "maly";

  return (
    <div className="bg-canvas border border-hairline p-4 flex flex-col justify-between">
      <div className="flex items-center justify-between text-[11px] text-muted mb-2 tabular-nums">
        <span className="uppercase tracking-[0.1em]">
          {isMaly ? "Схема · столы 120×60 см" : "Схема зала"}
        </span>
        <span>
          {areaSqm} м² · до {capacity} мест
        </span>
      </div>

      <svg
        viewBox="0 0 280 164"
        role="img"
        aria-label={`Схема рассадки: ${seating}`}
        className="w-full h-auto"
      >
        {/* Outer architectural walls */}
        <rect
          x="10"
          y="10"
          width="260"
          height="144"
          fill="#FFFFFF"
          stroke="#1A1917"
          strokeWidth="1.2"
        />

        {/* Windows along top wall */}
        <line x1="55" y1="10" x2="105" y2="10" stroke="#DDD8CE" strokeWidth="4" />
        <line x1="135" y1="10" x2="185" y2="10" stroke="#DDD8CE" strokeWidth="4" />
        <line x1="210" y1="10" x2="250" y2="10" stroke="#DDD8CE" strokeWidth="4" />

        {/* Entrance door at bottom-right */}
        <line x1="226" y1="154" x2="252" y2="154" stroke="#FFFFFF" strokeWidth="2.5" />
        <path
          d="M 226 154 A 24 24 0 0 1 250 130"
          fill="none"
          stroke="#635F58"
          strokeWidth="0.8"
          strokeDasharray="2 2"
        />
        <line x1="226" y1="154" x2="226" y2="130" stroke="#1A1917" strokeWidth="1" />

        {/* Screen / 46" Monitor + flipchart on left wall */}
        <line
          x1="18"
          y1={isMaly ? "58" : "42"}
          x2="18"
          y2={isMaly ? "104" : "118"}
          stroke="#7F291E"
          strokeWidth="2.5"
        />
        <rect
          x="22"
          y="24"
          width="10"
          height="10"
          fill="none"
          stroke="#635F58"
          strokeWidth="0.9"
        />

        {/* ==================== МАЛЫЙ ЗАЛ: СТОЛЫ 120×60 СМ ==================== */}
        {isMaly && seating === "negotiations" && (
          <g stroke="#1A1917" strokeWidth="1">
            {/* Линия из двух состыкованных прямоугольных столов 120×60 см */}
            <rect x="64" y="63" width="76" height="38" fill="#EDEAE2" />
            <rect x="140" y="63" width="76" height="38" fill="#EDEAE2" />
            {/* По 2 человека на длинную сторону каждого модуля 120 см */}
            {[74, 110, 150, 186].map((x) => (
              <g key={x} fill="#F6F4EF">
                <rect x={x} y="47" width="16" height="10" rx="1" />
                <rect x={x} y="107" width="16" height="10" rx="1" />
              </g>
            ))}
            {/* По 1 человеку с коротких торцов 60 см */}
            <rect x="48" y="74" width="10" height="16" rx="1" fill="#F6F4EF" />
            <rect x="222" y="74" width="10" height="16" rx="1" fill="#F6F4EF" />
          </g>
        )}

        {isMaly && seating === "groups" && (
          <g stroke="#1A1917" strokeWidth="1">
            {/* 4 отдельных прямоугольных стола 120×60 см (рабочие группы: 2 по длинной, 1 по короткой) */}
            {[
              [66, 36],
              [154, 36],
              [66, 100],
              [154, 100],
            ].map(([tx, ty], idx) => (
              <g key={idx}>
                <rect x={tx} y={ty} width="56" height="28" fill="#EDEAE2" />
                {/* 2 по длинным сторонам */}
                <rect x={tx + 8} y={ty - 11} width="14" height="8" rx="1" fill="#F6F4EF" />
                <rect x={tx + 34} y={ty - 11} width="14" height="8" rx="1" fill="#F6F4EF" />
                <rect x={tx + 8} y={ty + 31} width="14" height="8" rx="1" fill="#F6F4EF" />
                <rect x={tx + 34} y={ty + 31} width="14" height="8" rx="1" fill="#F6F4EF" />
                {/* 1 по короткой стороне */}
                <rect x={tx + 59} y={ty + 7} width="8" height="14" rx="1" fill="#F6F4EF" />
              </g>
            ))}
          </g>
        )}

        {/* ==================== ЗАЛЫ АЛЬФА И БЕТА ==================== */}
        {/* 1. ТЕАТР */}
        {!isMaly && seating === "theater" && (
          <g stroke="#1A1917" strokeWidth="1" fill="#F6F4EF">
            <rect x="38" y="68" width="12" height="28" fill="#EDEAE2" />
            {[74, 102, 130, 158, 186, 214].map((x) =>
              [34, 52, 70, 94, 112, 130].map((y) => (
                <rect
                  key={`${x}-${y}`}
                  x={x}
                  y={y}
                  width="11"
                  height="11"
                  rx="1"
                />
              ))
            )}
          </g>
        )}

        {/* 2. ПЕРЕГОВОРЫ */}
        {!isMaly && seating === "negotiations" && (
          <g stroke="#1A1917" strokeWidth="1">
            <path
              d="M 62 42 H 214 V 58 H 78 V 106 H 214 V 122 H 62 Z"
              fill="#EDEAE2"
            />
            {[94, 122, 150, 178, 204].map((cx) => (
              <g key={cx} fill="#F6F4EF">
                <rect x={cx - 6} y="27" width="12" height="10" rx="1" />
                <rect x={cx - 6} y="127" width="12" height="10" rx="1" />
              </g>
            ))}
            {[56, 82, 104].map((cy) => (
              <rect
                key={cy}
                x="46"
                y={cy - 5}
                width="11"
                height="11"
                rx="1"
                fill="#F6F4EF"
              />
            ))}
          </g>
        )}

        {/* 4. ФУРШЕТ */}
        {!isMaly && seating === "buffet" && (
          <g stroke="#1A1917" strokeWidth="1">
            <rect
              x="56"
              y="20"
              width="168"
              height="14"
              fill="#EDEAE2"
            />
            {[
              [84, 72],
              [142, 66],
              [198, 74],
              [112, 114],
              [172, 114],
            ].map(([cx, cy], idx) => (
              <g key={idx}>
                <circle cx={cx} cy={cy} r="13" fill="#EDEAE2" />
                <circle cx={cx} cy={cy} r="3" fill="#1A1917" />
              </g>
            ))}
          </g>
        )}
      </svg>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5 bg-accent" />
          {isMaly ? 'Монитор 46" и спикер' : "Экран и спикер"}
        </span>
        <span>
          {isMaly
            ? "Стол 120×60 см: 2 по длинной, 1 по короткой"
            : "Вход справа снизу · окна во двор"}
        </span>
      </div>
    </div>
  );
}
