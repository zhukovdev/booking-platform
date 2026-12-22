import {
  AddonOption,
  CLEANING_FEE_RUB,
  HALLS,
  Hall,
  HallId,
  INDIVIDUAL_TERMS_MIN_SETS,
  PRINT_PACK_OPTIONS,
  RENTAL_SETS,
  RentalSetSpec,
  SetId,
  getAddonOptionsForHall,
} from "@/data/halls";

export interface DaySetSelection {
  date: string;
  setIds: SetId[];
}

export interface RentalPool {
  date: string;
  setIds: SetId[];
  sets: RentalSetSpec[];
  startTime: string;
  endTime: string;
  startHour: number;
  endHour: number;
  hours: number;
  setsSubtotal: number;
  cleaningFee: number;
}

export interface ComputedAddonLine {
  option: AddonOption;
  quantity: number;
  quantityLabel: string;
  lineTotal: number;
  displayPrice: string;
}

export interface PriceBreakdown {
  hall: Hall;
  daySelections: DaySetSelection[];
  pools: RentalPool[];
  activeDaysCount: number;
  totalSets: number;
  totalHours: number;
  poolsCount: number;
  hasSplitDayPools: boolean;
  setsTotal: number;
  cleaningTotal: number;
  qualifiesForIndividualTerms: boolean;
  selectedAddonIds: string[];
  addonLines: ComputedAddonLine[];
  addonsTotal: number;
  hasOnRequestAddons: boolean;
  hasFromPriceAddons: boolean;
  selectedPrintIds: string[];
  printTotal: number;
  grandTotal: number;
}

const SET_ORDER: SetId[] = ["morning", "day", "evening"];

export function getHallById(id: HallId): Hall {
  return HALLS.find((h) => h.id === id) ?? HALLS[0];
}

export function getSetById(id: SetId): RentalSetSpec {
  return RENTAL_SETS.find((s) => s.id === id) ?? RENTAL_SETS[0];
}

export function sortSetIds(ids: SetId[]): SetId[] {
  const unique = Array.from(new Set(ids)).filter((id): id is SetId =>
    SET_ORDER.includes(id)
  );
  return unique.sort((a, b) => SET_ORDER.indexOf(a) - SET_ORDER.indexOf(b));
}

/**
 * Проверяет, есть ли разрыв в середине дня («Утро» + «Вечер» без «Дня»).
 * Бронирование в пределах одного дня доступно только подряд.
 */
export function hasMiddayGap(ids: SetId[]): boolean {
  const sorted = sortSetIds(ids);
  return (
    sorted.includes("morning") &&
    sorted.includes("evening") &&
    !sorted.includes("day")
  );
}

export function normalizeDaySelections(
  raw: DaySetSelection[]
): DaySetSelection[] {
  const byDate = new Map<string, SetId[]>();
  for (const item of raw) {
    if (!item.date || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
    const prev = byDate.get(item.date) ?? [];
    const merged = sortSetIds([...prev, ...item.setIds]);
    if (merged.length > 0) {
      byDate.set(item.date, merged);
    }
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, setIds]) => ({ date, setIds }));
}

/**
 * Разбивает выбранные сеты по дням на непрерывные блоки (пулы) аренды.
 * Смежные сеты внутри одного дня (например, 09–14 + 14–19 = 09–19) склеиваются
 * в один пул с единым финальным клинингом (+1 000 ₽).
 * Разорванные сеты внутри дня (09–14 и 19–23) или разные дни образуют отдельные пулы.
 */
export function buildRentalPools(
  hall: Hall,
  daySelections: DaySetSelection[]
): RentalPool[] {
  const normalized = normalizeDaySelections(daySelections);
  const pools: RentalPool[] = [];

  for (const day of normalized) {
    const specs = day.setIds.map(getSetById);
    let currentGroup: RentalSetSpec[] = [];

    const flushGroup = (group: RentalSetSpec[]) => {
      if (group.length === 0) return;
      const first = group[0];
      const last = group[group.length - 1];
      const hours = group.reduce((sum, s) => sum + s.hours, 0);
      const setsSubtotal = group.reduce(
        (sum, s) => sum + hall.pricing.sets[s.id],
        0
      );
      pools.push({
        date: day.date,
        setIds: group.map((s) => s.id),
        sets: group,
        startTime: first.startTime,
        endTime: last.endTime,
        startHour: first.startHour,
        endHour: last.endHour,
        hours,
        setsSubtotal,
        cleaningFee: CLEANING_FEE_RUB,
      });
    };

    for (const spec of specs) {
      const prev = currentGroup[currentGroup.length - 1];
      if (!prev || prev.endHour === spec.startHour) {
        currentGroup.push(spec);
      } else {
        flushGroup(currentGroup);
        currentGroup = [spec];
      }
    }
    flushGroup(currentGroup);
  }

  return pools;
}

export function calculateSetRentalPrice(
  hallId: HallId,
  daySelections: DaySetSelection[],
  selectedAddonIds: string[],
  selectedPrintIds: string[] = []
): PriceBreakdown {
  const hall = getHallById(hallId);
  const normalizedDays = normalizeDaySelections(daySelections);
  const pools = buildRentalPools(hall, normalizedDays);

  const activeDaysCount = normalizedDays.length;
  const totalSets = normalizedDays.reduce(
    (sum, d) => sum + d.setIds.length,
    0
  );
  const totalHours = pools.reduce((sum, p) => sum + p.hours, 0);
  const poolsCount = pools.length;
  const hasSplitDayPools = poolsCount > activeDaysCount;

  const setsTotal = pools.reduce((sum, p) => sum + p.setsSubtotal, 0);
  const cleaningTotal = poolsCount * CLEANING_FEE_RUB;
  const qualifiesForIndividualTerms = totalSets >= INDIVIDUAL_TERMS_MIN_SETS;

  const hallAddons = getAddonOptionsForHall(hallId);
  const selectedAddons = hallAddons.filter((a) =>
    selectedAddonIds.includes(a.id)
  );

  const addonLines: ComputedAddonLine[] = selectedAddons.map((option) => {
    if (option.billingMode === "on_request" || option.price === 0) {
      return {
        option,
        quantity: 1,
        quantityLabel: "1 усл.",
        lineTotal: 0,
        displayPrice: option.priceLabel,
      };
    }

    if (option.billingMode === "per_set") {
      const qty = Math.max(1, totalSets);
      const total = option.price * qty;
      return {
        option,
        quantity: qty,
        quantityLabel: formatSetsRu(qty),
        lineTotal: total,
        displayPrice: `+${formatRub(total)}`,
      };
    }

    if (option.billingMode === "per_day") {
      const qty = Math.max(1, activeDaysCount);
      const total = option.price * qty;
      return {
        option,
        quantity: qty,
        quantityLabel: formatDaysRu(qty),
        lineTotal: total,
        displayPrice: `+${formatRub(total)}`,
      };
    }

    // per_booking
    return {
      option,
      quantity: 1,
      quantityLabel: "1 усл.",
      lineTotal: option.price,
      displayPrice: option.isFromPrice
        ? `от ${formatRub(option.price)}`
        : `+${formatRub(option.price)}`,
    };
  });

  const addonsTotal = addonLines.reduce((sum, line) => sum + line.lineTotal, 0);
  const hasOnRequestAddons = addonLines.some(
    (l) => l.option.billingMode === "on_request"
  );
  const hasFromPriceAddons = addonLines.some((l) =>
    Boolean(l.option.isFromPrice)
  );

  const selectedPrints = PRINT_PACK_OPTIONS.filter((p) =>
    selectedPrintIds.includes(p.id)
  );
  const printTotal = selectedPrints.reduce((sum, p) => sum + p.price, 0);

  return {
    hall,
    daySelections: normalizedDays,
    pools,
    activeDaysCount,
    totalSets,
    totalHours,
    poolsCount,
    hasSplitDayPools,
    setsTotal,
    cleaningTotal,
    qualifiesForIndividualTerms,
    selectedAddonIds,
    addonLines,
    addonsTotal,
    hasOnRequestAddons,
    hasFromPriceAddons,
    selectedPrintIds,
    printTotal,
    grandTotal: setsTotal + cleaningTotal + addonsTotal + printTotal,
  };
}

export function formatRub(amount: number): string {
  return new Intl.NumberFormat("ru-RU").format(amount) + " ₽";
}

export function formatHoursRu(hours: number): string {
  const mod10 = hours % 10;
  const mod100 = hours % 100;
  if (mod10 === 1 && mod100 !== 11) return `${hours} час`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${hours} часа`;
  }
  return `${hours} часов`;
}

export function formatSetsRu(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} сет`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} сета`;
  }
  return `${count} сетов`;
}

export function formatDaysRu(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} день`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} дня`;
  }
  return `${count} дней`;
}

export function formatPoolsRu(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} блок`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} блока`;
  }
  return `${count} блоков`;
}

// ============================================================================
// Обратно-совместимая упаковка метаданных сетов в поле addons_json (PostgreSQL)
// ============================================================================

const META_PREFIX = "__meta:";

export interface BookingMetaInput {
  addonIds: string[];
  poolSetIds: SetId[];
  groupId?: string;
  totalSetsInBooking?: number;
  requestIndividualTerms?: boolean;
  setupNote?: string;
}

export interface DecodedBookingMeta {
  addonIds: string[];
  poolSetIds: SetId[];
  groupId: string | null;
  totalSetsInBooking: number | null;
  requestIndividualTerms: boolean;
  setupNote: string | null;
}

export function encodeBookingAddonsWithMeta(input: BookingMetaInput): string[] {
  const cleanAddons = input.addonIds.filter((a) => !a.startsWith(META_PREFIX));
  const meta: string[] = [];

  if (input.poolSetIds.length > 0) {
    meta.push(`${META_PREFIX}sets:${input.poolSetIds.join(",")}`);
  }
  if (input.groupId) {
    meta.push(`${META_PREFIX}group:${input.groupId}`);
  }
  if (input.totalSetsInBooking && input.totalSetsInBooking > 0) {
    meta.push(`${META_PREFIX}total_sets:${input.totalSetsInBooking}`);
  }
  if (input.requestIndividualTerms) {
    meta.push(`${META_PREFIX}vip_req:1`);
  }
  if (input.setupNote && input.setupNote.trim()) {
    meta.push(
      `${META_PREFIX}note:${input.setupNote.trim().slice(0, 400)}`
    );
  }

  return [...cleanAddons, ...meta];
}

export function decodeBookingAddonsWithMeta(
  raw: string[]
): DecodedBookingMeta {
  const addonIds: string[] = [];
  let poolSetIds: SetId[] = [];
  let groupId: string | null = null;
  let totalSetsInBooking: number | null = null;
  let requestIndividualTerms = false;
  let setupNote: string | null = null;

  for (const item of raw) {
    if (!item.startsWith(META_PREFIX)) {
      addonIds.push(item);
      continue;
    }
    const payload = item.slice(META_PREFIX.length);
    if (payload.startsWith("sets:")) {
      const parts = payload
        .slice("sets:".length)
        .split(",")
        .filter((s): s is SetId =>
          ["morning", "day", "evening"].includes(s)
        );
      poolSetIds = sortSetIds(parts);
    } else if (payload.startsWith("group:")) {
      groupId = payload.slice("group:".length) || null;
    } else if (payload.startsWith("total_sets:")) {
      const n = Number(payload.slice("total_sets:".length));
      if (Number.isFinite(n) && n > 0) totalSetsInBooking = n;
    } else if (payload === "vip_req:1") {
      requestIndividualTerms = true;
    } else if (payload.startsWith("note:")) {
      setupNote = payload.slice("note:".length) || null;
    }
  }

  return {
    addonIds,
    poolSetIds,
    groupId,
    totalSetsInBooking,
    requestIndividualTerms,
    setupNote,
  };
}

export function inferSetLabelsFromBooking(
  startTime: string,
  hours: number,
  explicitSetIds: SetId[]
): string {
  if (explicitSetIds.length === 3) {
    return "Полный день · 3 сета (09:00–23:00)";
  }
  if (explicitSetIds.length > 0) {
    return explicitSetIds
      .map((id) => {
        const s = getSetById(id);
        return `${s.shortLabel} (${s.timeLabel})`;
      })
      .join(" + ");
  }
  const [hStr, mStr] = (startTime || "09:00").split(":");
  const startMin = Number(hStr) * 60 + Number(mStr || 0);
  const endMin = Math.min(23 * 60, startMin + hours * 60);
  const endH = String(Math.floor(endMin / 60)).padStart(2, "0");
  const endM = String(endMin % 60).padStart(2, "0");
  return `${startTime}–${endH}:${endM} (${formatHoursRu(hours)})`;
}

/**
 * Какие сеты покрывает строка брони (start_time + hours).
 * Считается по пересечению интервалов — так же, как SQL-функция
 * public.booking_row_set_ids, поэтому старые почасовые заявки тоже занимают сет.
 */
export function setIdsForTimeRange(startTime: string, hours: number): SetId[] {
  const [hStr, mStr] = (startTime || "09:00").split(":");
  const start = Number(hStr) + Number(mStr || 0) / 60;
  const end = start + Number(hours || 0);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return [];
  return RENTAL_SETS.filter(
    (s) => start < s.endHour && end > s.startHour
  ).map((s) => s.id);
}

/** Номер заявки целиком для строки брони (общий для всех блоков сетов). */
export function getBookingGroupId(b: {
  id: string;
  groupId?: string | null;
  addons: string[];
}): string {
  return b.groupId || decodeBookingAddonsWithMeta(b.addons).groupId || b.id;
}
