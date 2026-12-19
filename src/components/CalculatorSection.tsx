"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CalendarPlus,
  Check,
  FileText,
  Link2,
  Loader2,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import {
  ADDON_OPTIONS,
  CLEANING_FEE_RUB,
  HALLS,
  HallId,
  INDIVIDUAL_TERMS_MIN_SETS,
  PRINT_PACK_OPTIONS,
  RENTAL_SETS,
  SEATING_FORMATS,
  SITE_CONTACTS,
  SeatingFormat,
  SetId,
  getAddonOptionsForHall,
  getSeatingFormatsForHall,
} from "@/data/halls";
import {
  DaySetSelection,
  calculateSetRentalPrice,
  formatDaysRu,
  formatPoolsRu,
  formatRub,
  formatSetsRu,
  getSetById,
  hasMiddayGap,
  sortSetIds,
} from "@/lib/pricing";
import {
  BusyInterval,
  DayAvailability,
  findFirstAvailableSet,
  getSetAvailability,
} from "@/lib/schedule";
import { buildGoogleCalendarUrl, buildIcsContent } from "@/lib/calendar";
import { validateRussianInnChecksum } from "@/lib/inn";
import { reachGoal } from "@/lib/analytics";
import { useHallSelection } from "@/components/HallSelectionContext";
import { ProposalModal } from "@/components/ProposalModal";
import {
  SHOW_SEATING_SCHEME,
  SeatingDiagram,
} from "@/components/SeatingDiagram";

interface CalculatorSectionProps {
  enablePrintPack?: boolean;
}

interface DayRowState {
  uid: string;
  date: string;
  setIds: SetId[];
}

interface BookingResult {
  bookingId: string;
  total: number;
  summaryText: string;
  telegramDispatched?: boolean;
}

const VALID_SEATING: SeatingFormat[] = [
  "theater",
  "negotiations",
  "buffet",
  "groups",
];

const NO_GAP_MESSAGE =
  "Бронирование в течение одного дня доступно только подряд, без разрыва в середине дня";

function getLongestContiguousFreeSets(freeSetIds: SetId[]): SetId[] {
  if (freeSetIds.length === 3) return ["morning", "day", "evening"];
  if (freeSetIds.includes("morning") && freeSetIds.includes("day")) {
    return ["morning", "day"];
  }
  if (freeSetIds.includes("day") && freeSetIds.includes("evening")) {
    return ["day", "evening"];
  }
  return freeSetIds.length > 0 ? [freeSetIds[0]] : [];
}

function quoteFormatLabel(label?: string): string {
  if (!label) return "";
  return label.startsWith("«") ? label : `«${label}»`;
}

const VALID_SET_IDS: SetId[] = ["morning", "day", "evening"];

function getTomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().split("T")[0];
}

function getTodayIso(): string {
  return new Date().toISOString().split("T")[0];
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return getTomorrowIso();
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().split("T")[0];
}

function makeUid(): string {
  return Math.random().toString(36).slice(2, 9);
}

function formatPhoneMask(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("8")) digits = "7" + digits.slice(1);
  if (!digits.startsWith("7")) digits = "7" + digits;
  digits = digits.slice(0, 11);

  let result = "+7";
  if (digits.length > 1) result += " (" + digits.slice(1, 4);
  if (digits.length >= 4) result += ")";
  if (digits.length > 4) result += " " + digits.slice(4, 7);
  if (digits.length > 7) result += "-" + digits.slice(7, 9);
  if (digits.length > 9) result += "-" + digits.slice(9, 11);
  return result;
}

function formatDateRu(isoDate: string): string {
  if (!isoDate) return "Не выбрана";
  const [y, m, d] = isoDate.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}.${m}.${y}`;
}

function serializeDaysParam(days: DaySetSelection[]): string {
  return days
    .filter((d) => d.date && d.setIds.length > 0)
    .map((d) => `${d.date}:${d.setIds.join(".")}`)
    .join(",");
}

function parseDaysParam(raw: string | null): DayRowState[] | null {
  if (!raw) return null;
  const rows: DayRowState[] = [];
  for (const chunk of raw.split(",")) {
    const [datePart, setsPart] = chunk.trim().split(":");
    if (!datePart || !/^\d{4}-\d{2}-\d{2}$/.test(datePart)) continue;
    const parsedSets = sortSetIds(
      (setsPart ?? "morning")
        .split(".")
        .filter((s): s is SetId => VALID_SET_IDS.includes(s as SetId))
    );
    if (parsedSets.length > 0) {
      const normalizedSets = hasMiddayGap(parsedSets)
        ? (["morning", "day", "evening"] as SetId[])
        : parsedSets;
      rows.push({ uid: makeUid(), date: datePart, setIds: normalizedSets });
    }
  }
  return rows.length > 0 ? rows : null;
}

export function CalculatorSection({
  enablePrintPack = true,
}: CalculatorSectionProps) {
  const { selectedHallId, selectHall: onSelectHall } = useHallSelection();

  const [dayRows, setDayRows] = useState<DayRowState[]>(() => [
    { uid: "day-initial", date: getTomorrowIso(), setIds: ["morning"] },
  ]);
  const [guests, setGuests] = useState<number>(18);
  const [seating, setSeating] = useState<SeatingFormat>("negotiations");
  const [gapHintByRow, setGapHintByRow] = useState<Record<string, string>>({});
  const [addons, setAddons] = useState<string[]>([]);
  const [setupNote, setSetupNote] = useState<string>("");
  const [printItems, setPrintItems] = useState<string[]>([]);
  const [requestIndividualTerms, setRequestIndividualTerms] =
    useState<boolean>(false);

  const [payerType, setPayerType] = useState<"individual" | "company">(
    "individual"
  );
  const [inn, setInn] = useState<string>("");
  const [companyName, setCompanyName] = useState<string>("");
  const [innStatus, setInnStatus] = useState<{
    checksumOk: boolean;
    entityKind: string;
  } | null>(null);

  const [name, setName] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [contactMethod, setContactMethod] = useState<
    "telegram" | "whatsapp" | "call"
  >("telegram");
  const [websiteHoneypot, setWebsiteHoneypot] = useState<string>("");

  const [busyByDate, setBusyByDate] = useState<Record<string, BusyInterval[]>>(
    {}
  );
  const [loadingDates, setLoadingDates] = useState<Record<string, boolean>>({});

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<BookingResult | null>(null);
  const [proposalOpen, setProposalOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  // Hydrate calculator state from URL params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    const parsedDays = parseDaysParam(params.get("days"));
    if (parsedDays) {
      setDayRows(parsedDays);
    } else {
      const legacyDate = params.get("date");
      const legacySetsRaw = params.get("sets");
      if (legacyDate && /^\d{4}-\d{2}-\d{2}$/.test(legacyDate)) {
        const legacySets = legacySetsRaw
          ? sortSetIds(
              legacySetsRaw
                .split(",")
                .filter((s): s is SetId => VALID_SET_IDS.includes(s as SetId))
            )
          : (["morning"] as SetId[]);
        setDayRows([
          {
            uid: makeUid(),
            date: legacyDate,
            setIds: legacySets.length > 0 ? legacySets : ["morning"],
          },
        ]);
      }
    }

    const g = Number(params.get("guests"));
    if (g >= 2 && g <= 50) setGuests(g);

    const rawSeat = params.get("seating");
    const mappedSeat = (
      rawSeat === "roundtable" ? "negotiations" : rawSeat
    ) as SeatingFormat | null;
    if (mappedSeat && VALID_SEATING.includes(mappedSeat)) {
      setSeating(mappedSeat);
    }

    const ad = params.get("addons");
    if (ad) {
      const validIds = ADDON_OPTIONS.map((a) => a.id);
      setAddons(
        ad
          .split(",")
          .map((s) => s.trim())
          .filter((id) => validIds.includes(id))
      );
    }

    const noteParam = params.get("note");
    if (noteParam) {
      setSetupNote(noteParam.slice(0, 400));
    }

    const pr = params.get("print");
    if (pr && enablePrintPack) {
      const validPrintIds = PRINT_PACK_OPTIONS.map((p) => p.id);
      setPrintItems(
        pr
          .split(",")
          .map((s) => s.trim())
          .filter((id) => validPrintIds.includes(id))
      );
    }
  }, [enablePrintPack]);

  const uniqueDatesKey = useMemo(() => {
    const dates = Array.from(
      new Set(dayRows.map((r) => r.date).filter(Boolean))
    ).sort();
    return dates.join(",");
  }, [dayRows]);

  const fetchDatesAvailability = useCallback(
    (hallId: HallId, datesCsv: string) => {
      const dates = datesCsv.split(",").filter(Boolean);
      if (dates.length === 0) return () => {};
      const controller = new AbortController();

      setLoadingDates((prev) => {
        const next = { ...prev };
        for (const d of dates) next[d] = true;
        return next;
      });

      Promise.all(
        dates.map(async (targetDate) => {
          try {
            const res = await fetch(
              `/api/availability?hallId=${encodeURIComponent(
                hallId
              )}&date=${encodeURIComponent(targetDate)}`,
              { cache: "no-store", signal: controller.signal }
            );
            const data: DayAvailability | null = res.ok
              ? await res.json()
              : null;
            return {
              date: targetDate,
              intervals: data?.busyIntervals ?? [],
            };
          } catch {
            return { date: targetDate, intervals: [] as BusyInterval[] };
          }
        })
      ).then((results) => {
        if (controller.signal.aborted) return;
        setBusyByDate((prev) => {
          const next = { ...prev };
          for (const item of results) {
            next[item.date] = item.intervals;
          }
          return next;
        });
        setLoadingDates((prev) => {
          const next = { ...prev };
          for (const item of results) {
            next[item.date] = false;
          }
          return next;
        });
      });

      return () => {
        controller.abort();
      };
    },
    []
  );

  useEffect(() => {
    return fetchDatesAvailability(selectedHallId, uniqueDatesKey);
  }, [selectedHallId, uniqueDatesKey, fetchDatesAvailability]);

  useEffect(() => {
    if (payerType !== "company") return;
    if (inn.length !== 10 && inn.length !== 12) {
      setInnStatus(null);
      return;
    }
    const controller = new AbortController();
    fetch(`/api/inn?inn=${inn}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (controller.signal.aborted || !data) return;
        setInnStatus({
          checksumOk: Boolean(data.checksumOk),
          entityKind: String(data.entityKind ?? ""),
        });
        if (data.companyName) {
          setCompanyName(String(data.companyName));
        }
      })
      .catch(() => {});
    return () => {
      controller.abort();
    };
  }, [inn, payerType]);

  const activePrintItems = useMemo(
    () => (enablePrintPack ? printItems : []),
    [enablePrintPack, printItems]
  );

  const daySelections: DaySetSelection[] = useMemo(
    () => dayRows.map((r) => ({ date: r.date, setIds: r.setIds })),
    [dayRows]
  );

  const breakdown = useMemo(
    () =>
      calculateSetRentalPrice(
        selectedHallId,
        daySelections,
        addons,
        activePrintItems
      ),
    [selectedHallId, daySelections, addons, activePrintItems]
  );

  // Check if any duplicate dates or busy conflicts exist
  const duplicateDateExists = useMemo(() => {
    const seen = new Set<string>();
    for (const r of dayRows) {
      if (!r.date) continue;
      if (seen.has(r.date)) return true;
      seen.add(r.date);
    }
    return false;
  }, [dayRows]);

  const conflictingSelections = useMemo(() => {
    const conflicts: { date: string; setId: SetId; label: string }[] = [];
    for (const day of breakdown.daySelections) {
      const intervals = busyByDate[day.date] ?? [];
      for (const setId of day.setIds) {
        const st = getSetAvailability(setId, intervals);
        if (!st.available) {
          const spec = getSetById(setId);
          conflicts.push({
            date: day.date,
            setId,
            label: `${formatDateRu(day.date)} · ${spec.shortLabel} (${spec.timeLabel})`,
          });
        }
      }
    }
    return conflicts;
  }, [breakdown.daySelections, busyByDate]);

  const hasEmptyDayRow = useMemo(
    () => dayRows.some((r) => !r.date || r.setIds.length === 0),
    [dayRows]
  );

  const hasGapInSelection = useMemo(
    () => dayRows.some((r) => hasMiddayGap(r.setIds)),
    [dayRows]
  );

  const allSlotsValid =
    breakdown.totalSets > 0 &&
    !hasEmptyDayRow &&
    !duplicateDateExists &&
    !hasGapInSelection &&
    conflictingSelections.length === 0;

  const hallSeatingFormats = useMemo(
    () => getSeatingFormatsForHall(selectedHallId),
    [selectedHallId]
  );

  const hallAddonOptions = useMemo(
    () => getAddonOptionsForHall(selectedHallId),
    [selectedHallId]
  );

  // При смене зала держим выбранный формат в пределах доступных форматов этого зала
  useEffect(() => {
    if (!hallSeatingFormats.some((f) => f.id === seating)) {
      setSeating(hallSeatingFormats[0]?.id ?? "negotiations");
    }
  }, [hallSeatingFormats, seating]);

  useEffect(() => {
    setGapHintByRow({});
  }, [selectedHallId]);

  const currentSeatingCapacity = breakdown.hall.seatingCapacity[seating];

  const capacitySuggestion = useMemo(() => {
    if (guests <= currentSeatingCapacity) return null;

    const fittingInSameHall = hallSeatingFormats.find(
      (f) => f.id !== seating && breakdown.hall.seatingCapacity[f.id] >= guests
    );
    if (fittingInSameHall) {
      return {
        message: `В формате ${quoteFormatLabel(
          SEATING_FORMATS.find((s) => s.id === seating)?.label
        )} зал «${breakdown.hall.name}» вмещает до ${currentSeatingCapacity} гостей.`,
        actionLabel: `Переключить на ${quoteFormatLabel(fittingInSameHall.label)} (до ${breakdown.hall.seatingCapacity[fittingInSameHall.id]} мест)`,
        apply: () => setSeating(fittingInSameHall.id),
      };
    }

    const suitableHall = HALLS.find((h) => h.maxCapacity >= guests);
    if (suitableHall && suitableHall.id !== selectedHallId) {
      const targetFormats = getSeatingFormatsForHall(suitableHall.id);
      const targetSeating: SeatingFormat =
        targetFormats.some((f) => f.id === seating) &&
        suitableHall.seatingCapacity[seating] >= guests
          ? seating
          : (targetFormats.find(
              (f) => suitableHall.seatingCapacity[f.id] >= guests
            )?.id ?? "negotiations");
      return {
        message: `Зал «${breakdown.hall.name}» вмещает максимум ${breakdown.hall.maxCapacity} гостей.`,
        actionLabel: `Переключить на зал «${suitableHall.name}» (до ${suitableHall.maxCapacity} мест)`,
        apply: () => {
          onSelectHall(suitableHall.id);
          setSeating(targetSeating);
        },
      };
    }

    return {
      message: `Один зал вмещает до 50 гостей.`,
      actionLabel: null,
      apply: null,
    };
  }, [
    guests,
    currentSeatingCapacity,
    hallSeatingFormats,
    breakdown.hall,
    seating,
    selectedHallId,
    onSelectHall,
  ]);

  const clearRowGapHint = (uid: string) => {
    setGapHintByRow((prev) => {
      if (!prev[uid]) return prev;
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  };

  const handleRowDateChange = (uid: string, nextDate: string) => {
    clearRowGapHint(uid);
    setDayRows((prev) =>
      prev.map((row) => (row.uid === uid ? { ...row, date: nextDate } : row))
    );
  };

  const handleToggleSet = (uid: string, date: string, setId: SetId) => {
    const currentRow = dayRows.find((r) => r.uid === uid);
    if (!currentRow) return;

    const intervals = busyByDate[date] ?? [];
    const dayAvailable = getSetAvailability("day", intervals).available;
    const exists = currentRow.setIds.includes(setId);

    if (!exists) {
      const candidate = sortSetIds([...currentRow.setIds, setId]);
      if (hasMiddayGap(candidate)) {
        if (dayAvailable) {
          setGapHintByRow((prev) => ({
            ...prev,
            [uid]: NO_GAP_MESSAGE,
          }));
          setDayRows((prev) =>
            prev.map((row) =>
              row.uid === uid
                ? { ...row, setIds: ["morning", "day", "evening"] }
                : row
            )
          );
        } else {
          setGapHintByRow((prev) => ({
            ...prev,
            [uid]: `${NO_GAP_MESSAGE} — дневной сет уже занят.`,
          }));
        }
        return;
      }

      clearRowGapHint(uid);
      setDayRows((prev) =>
        prev.map((row) =>
          row.uid === uid ? { ...row, setIds: candidate } : row
        )
      );
      return;
    }

    const candidate = currentRow.setIds.filter((s) => s !== setId);
    if (hasMiddayGap(candidate)) {
      setGapHintByRow((prev) => ({
        ...prev,
        [uid]: `${NO_GAP_MESSAGE}. Сначала снимите «Утро» или «Вечер».`,
      }));
      return;
    }

    clearRowGapHint(uid);
    setDayRows((prev) =>
      prev.map((row) => (row.uid === uid ? { ...row, setIds: candidate } : row))
    );
  };

  const handleSelectFullDayOnRow = (uid: string, date: string) => {
    const intervals = busyByDate[date] ?? [];
    const freeSetIds = RENTAL_SETS.filter(
      (s) => getSetAvailability(s.id, intervals).available
    ).map((s) => s.id);
    const targetSets = getLongestContiguousFreeSets(freeSetIds);
    if (targetSets.length === 0) return;

    clearRowGapHint(uid);
    setDayRows((prev) =>
      prev.map((row) => {
        if (row.uid !== uid) return row;
        const allTargetSelected =
          targetSets.every((id) => row.setIds.includes(id)) &&
          row.setIds.length === targetSets.length;
        return {
          ...row,
          setIds: allTargetSelected ? [targetSets[0]] : targetSets,
        };
      })
    );
  };

  const handleAddDayRow = () => {
    if (dayRows.length >= 7) return;
    const lastRow = dayRows[dayRows.length - 1];
    const baseDate = lastRow?.date || getTomorrowIso();
    const usedDates = new Set(dayRows.map((r) => r.date));
    let candidate = addDaysIso(baseDate, 1);
    let guard = 0;
    while (usedDates.has(candidate) && guard < 14) {
      candidate = addDaysIso(candidate, 1);
      guard++;
    }
    const defaultSets: SetId[] =
      lastRow && lastRow.setIds.length > 0 ? [...lastRow.setIds] : ["morning"];
    setDayRows((prev) => [
      ...prev,
      { uid: makeUid(), date: candidate, setIds: defaultSets },
    ]);
  };

  const handleRemoveDayRow = (uid: string) => {
    setDayRows((prev) =>
      prev.length <= 1 ? prev : prev.filter((r) => r.uid !== uid)
    );
  };

  const handleApplySuggestedFreeSet = (uid: string, date: string) => {
    const freeSet = findFirstAvailableSet(busyByDate[date] ?? []);
    if (!freeSet) return;
    setDayRows((prev) =>
      prev.map((r) => (r.uid === uid ? { ...r, setIds: [freeSet] } : r))
    );
  };

  const toggleAddon = (id: string) => {
    setAddons((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const togglePrintItem = (id: string) => {
    setPrintItems((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const scheduleSummaryLines = useMemo(() => {
    if (breakdown.daySelections.length === 0) {
      return ["Сеты не выбраны"];
    }
    return breakdown.daySelections.map((d) => {
      if (d.setIds.length === 3) {
        return `${formatDateRu(d.date)} · Весь день: 3 сета (09:00–23:00)`;
      }
      const labels = d.setIds
        .map((id) => {
          const spec = getSetById(id);
          return `${spec.shortLabel} (${spec.timeLabel})`;
        })
        .join(" + ");
      return `${formatDateRu(d.date)} · ${labels}`;
    });
  }, [breakdown.daySelections]);

  const volumeLabel = useMemo(() => {
    if (breakdown.totalSets === 0) return "Сеты не выбраны";
    if (breakdown.pools.length === 1) {
      return `${formatSetsRu(breakdown.totalSets)} · ${breakdown.pools[0].startTime}–${breakdown.pools[0].endTime}`;
    }
    return `${formatSetsRu(breakdown.totalSets)} · ${formatDaysRu(breakdown.activeDaysCount)}`;
  }, [breakdown.totalSets, breakdown.pools, breakdown.activeDaysCount]);

  const primaryPool = breakdown.pools[0];
  const primaryDateIso =
    primaryPool?.date || dayRows[0]?.date || getTomorrowIso();
  const primaryStartTime = primaryPool?.startTime || "09:00";
  const primaryEndTime = primaryPool?.endTime || "14:00";

  const handleOpenProposal = () => {
    reachGoal("proposal_open", {
      hallId: selectedHallId,
      total: breakdown.grandTotal,
    });
    setProposalOpen(true);

    void fetch("/api/proposals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        hallId: selectedHallId,
        daySelections: breakdown.daySelections,
        guests,
        seating,
        addons,
        setupNote: addons.includes("custom_setup") ? setupNote.trim() : undefined,
        requestIndividualTerms:
          breakdown.qualifiesForIndividualTerms && requestIndividualTerms,
        printItems: activePrintItems,
        payerType,
        inn: payerType === "company" ? inn : undefined,
        companyName: payerType === "company" ? companyName : undefined,
      }),
    }).catch(() => {});
  };

  const handleCopyShareLink = async () => {
    const params = new URLSearchParams({
      hall: selectedHallId,
      days: serializeDaysParam(breakdown.daySelections),
      guests: String(guests),
      seating,
    });
    if (addons.length > 0) {
      params.set("addons", addons.join(","));
    }
    if (addons.includes("custom_setup") && setupNote.trim()) {
      params.set("note", setupNote.trim().slice(0, 200));
    }
    if (activePrintItems.length > 0) {
      params.set("print", activePrintItems.join(","));
    }
    const shareUrl = `${window.location.origin}/?${params.toString()}#calculator`;
    window.history.replaceState(null, "", `/?${params.toString()}#calculator`);

    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      reachGoal("calc_share_url", {
        hallId: selectedHallId,
        sets: breakdown.totalSets,
      });
      setTimeout(() => setShareCopied(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const selectedSeatingSpec =
    SEATING_FORMATS.find((s) => s.id === seating) ?? SEATING_FORMATS[0];
  const selectedSeatingLabel = selectedSeatingSpec.label;

  const selectedPrintsList = PRINT_PACK_OPTIONS.filter((p) =>
    activePrintItems.includes(p.id)
  );

  const handleDownloadIcs = () => {
    if (!result) return;
    const ics = buildIcsContent({
      bookingId: result.bookingId,
      hallName: breakdown.hall.name,
      floor: breakdown.hall.floor,
      date: primaryDateIso,
      startTime: primaryStartTime,
      endTime: primaryEndTime,
      slots: breakdown.pools.map((p) => ({
        date: p.date,
        startTime: p.startTime,
        endTime: p.endTime,
      })),
      seatingLabel: selectedSeatingLabel,
      totalFormatted: formatRub(breakdown.grandTotal),
    });
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${result.bookingId}-shchepkina8.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    reachGoal("calendar_ics_download");
  };

  const handleSubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);

    if (breakdown.totalSets === 0 || hasEmptyDayRow) {
      setErrorMsg("Выберите дату и хотя бы один сет для каждого дня.");
      return;
    }
    if (duplicateDateExists) {
      setErrorMsg(
        "Эта дата добавлена дважды — отметьте нужные сеты в одной карточке дня."
      );
      return;
    }
    if (hasGapInSelection) {
      setErrorMsg(`${NO_GAP_MESSAGE}.`);
      return;
    }
    if (conflictingSelections.length > 0) {
      setErrorMsg(
        `Сет уже занят или в резерве: ${conflictingSelections[0].label}. Выберите свободное время.`
      );
      return;
    }
    if (name.trim().length < 2) {
      setErrorMsg("Укажите ваше имя, чтобы мы знали, как к вам обращаться.");
      return;
    }
    const phoneDigits = phone.replace(/\D/g, "");
    if (phoneDigits.length < 11) {
      setErrorMsg(
        "Введите номер телефона полностью: +7 (___) ___-__-__."
      );
      return;
    }
    if (payerType === "company") {
      const innDigits = inn.replace(/\D/g, "");
      if (innDigits.length !== 10 && innDigits.length !== 12) {
        setErrorMsg(
          "Для счёта укажите ИНН из 10 или 12 цифр."
        );
        return;
      }
      if (!validateRussianInnChecksum(innDigits)) {
        setErrorMsg(
          "Проверьте контрольные цифры ИНН — в номере есть опечатка."
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/booking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hallId: selectedHallId,
          daySelections: breakdown.daySelections,
          guests,
          seating,
          addons,
          setupNote: addons.includes("custom_setup")
            ? setupNote.trim()
            : undefined,
          requestIndividualTerms:
            breakdown.qualifiesForIndividualTerms && requestIndividualTerms,
          printItems: activePrintItems,
          payerType,
          inn: payerType === "company" ? inn.replace(/\D/g, "") : undefined,
          companyName: payerType === "company" ? companyName.trim() : undefined,
          name: name.trim(),
          phone,
          contactMethod,
          website: websiteHoneypot,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        setErrorMsg(
          data.error || "Проверьте заполненные поля и попробуйте снова."
        );
        if (response.status === 409) {
          fetchDatesAvailability(selectedHallId, uniqueDatesKey);
        }
        return;
      }

      reachGoal("booking_submit", {
        hallId: selectedHallId,
        total: data.total,
        sets: breakdown.totalSets,
      });

      setResult({
        bookingId: data.bookingId,
        total: data.total,
        summaryText: data.summaryText,
        telegramDispatched: data.telegramDispatched,
      });

      fetchDatesAvailability(selectedHallId, uniqueDatesKey);
    } catch {
      setErrorMsg(
        "Сетевая ошибка при отправке заявки. Позвоните нам по номеру +7 (000) 000-00-00 или напишите в Telegram."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const telegramShareHref = result
    ? `https://t.me/share/url?url=${encodeURIComponent(
        "https://example.com"
      )}&text=${encodeURIComponent(result.summaryText)}`
    : SITE_CONTACTS.telegramUrl;

  const googleCalendarHref = result
    ? buildGoogleCalendarUrl({
        bookingId: result.bookingId,
        hallName: breakdown.hall.name,
        floor: breakdown.hall.floor,
        date: primaryDateIso,
        startTime: primaryStartTime,
        endTime: primaryEndTime,
        slots: breakdown.pools.map((p) => ({
          date: p.date,
          startTime: p.startTime,
          endTime: p.endTime,
        })),
        seatingLabel: selectedSeatingLabel,
        totalFormatted: formatRub(breakdown.grandTotal),
      })
    : "#";

  return (
    <section id="calculator" className="border-b border-hairline">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
        {/* Section header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs text-muted mb-2.5">
              02 / Расчёт сметы и бронирование
            </p>
            <h2 className="font-serif text-[28px] sm:text-[38px] font-medium leading-[1.12] tracking-[-0.01em] text-ink text-balance">
              Расчёт аренды и смета для руководителя
            </h2>
          </div>
          <p className="text-sm text-muted max-w-md leading-relaxed">
            Отметьте зал, даты и нужное оснащение — смета пересчитается сразу.
            Готовый расчёт можно отправить как заявку или скачать в PDF для
            согласования.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
        >
          {/* Hidden anti-spam honeypot */}
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={websiteHoneypot}
            onChange={(e) => setWebsiteHoneypot(e.target.value)}
            className="hidden"
            aria-hidden="true"
          />

          {/* Left column: Configurator Steps */}
          <div className="lg:col-span-7 bg-surface border border-hairline divide-y divide-hairline">
            {/* Step 1: Hall */}
            <div className="p-6 sm:p-8">
              <div className="flex items-baseline justify-between mb-4">
                <label className="text-xs uppercase tracking-[0.12em] text-muted font-medium">
                  1. Зал
                </label>
                <span className="text-xs text-muted tabular-nums">
                  {breakdown.hall.areaSqm} м² · {breakdown.hall.floor} этаж
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {HALLS.map((hall) => {
                  const active = hall.id === selectedHallId;
                  return (
                    <button
                      key={hall.id}
                      type="button"
                      onClick={() => onSelectHall(hall.id)}
                      className={`text-left p-4 border rounded-[2px] transition-colors cursor-pointer ${
                        active
                          ? "border-accent bg-subtle"
                          : "border-hairline bg-surface hover:border-ink"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-serif text-xl font-semibold text-ink">
                          «{hall.name}»
                        </span>
                        {active && (
                          <span
                            className="h-2 w-2 bg-accent shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <p className="mt-1 text-xs text-muted tabular-nums">
                        {hall.areaSqm} м² · до {hall.maxCapacity} мест
                      </p>
                      <p className="mt-1 text-xs font-medium text-ink tabular-nums">
                        {formatRub(hall.pricing.setPrice)} / сет
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Dates & Set Selection (09–14, 14–19, 19–23) */}
            <div className="p-6 sm:p-8">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                <label className="text-xs uppercase tracking-[0.12em] text-muted font-medium">
                  2. Даты и сеты (09:00–23:00)
                </label>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 bg-canvas/50 border border-hairline inline-block" />
                    Свободно
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 bg-surface border-[1.5px] border-ink inline-block" />
                    Выбрано
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 bg-surface border border-accent/60 inline-block" />
                    Занято / Резерв
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                {dayRows.map((row, rowIndex) => {
                  const intervals = busyByDate[row.date] ?? [];
                  const isLoading = Boolean(loadingDates[row.date]);
                  const freeSetIds = RENTAL_SETS.filter(
                    (s) => getSetAvailability(s.id, intervals).available
                  ).map((s) => s.id);
                  const contiguousFreeSetIds =
                    getLongestContiguousFreeSets(freeSetIds);
                  const allFreeSelected =
                    contiguousFreeSetIds.length > 0 &&
                    contiguousFreeSetIds.every((id) => row.setIds.includes(id)) &&
                    row.setIds.length === contiguousFreeSetIds.length;
                  const dayBusy = !getSetAvailability("day", intervals).available;
                  const rowHasGapBlockedOption =
                    dayBusy &&
                    (row.setIds.includes("morning") ||
                      row.setIds.includes("evening")) &&
                    !row.setIds.includes("day");
                  const rowGapHint = gapHintByRow[row.uid];

                  const rowConflict = row.setIds.some(
                    (id) => !getSetAvailability(id, intervals).available
                  );

                  return (
                    <div
                      key={row.uid}
                      className="p-4 sm:p-5 bg-canvas border border-hairline space-y-4"
                    >
                      {/* Row Top Bar: Date picker + Full Day quick preset + Remove */}
                      <div className="flex flex-wrap items-end justify-between gap-3">
                        <div className="w-full sm:w-auto sm:min-w-[210px]">
                          <label className="block text-xs text-muted mb-1">
                            {dayRows.length > 1
                              ? `День ${rowIndex + 1}`
                              : "Дата встречи"}
                          </label>
                          <input
                            type="date"
                            min={getTodayIso()}
                            value={row.date}
                            onChange={(e) =>
                              handleRowDateChange(row.uid, e.target.value)
                            }
                            className="w-full h-10 px-3 border border-hairline bg-surface text-sm text-ink tabular-nums rounded-[2px] focus:outline-none focus:border-ink"
                          />
                        </div>

                        <div className="flex items-center gap-2 w-full sm:w-auto">
                          <button
                            type="button"
                            disabled={contiguousFreeSetIds.length === 0}
                            onClick={() =>
                              handleSelectFullDayOnRow(row.uid, row.date)
                            }
                            className={`flex-1 sm:flex-none min-h-[40px] h-10 px-3.5 text-xs font-medium border rounded-[2px] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              allFreeSelected && contiguousFreeSetIds.length === 3
                                ? "border-accent bg-subtle text-ink"
                                : "border-hairline bg-surface text-ink hover:border-ink"
                            }`}
                          >
                            {contiguousFreeSetIds.length === 3
                              ? allFreeSelected
                                ? "✓ Весь день (3 сета)"
                                : "Весь день · 3 сета"
                              : contiguousFreeSetIds.length === 2
                                ? `Подряд (${contiguousFreeSetIds.length} сета)`
                                : contiguousFreeSetIds.length === 1
                                  ? "Свободный сет"
                                  : "Нет свободных сетов"}
                          </button>

                          {dayRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveDayRow(row.uid)}
                              aria-label="Удалить день"
                              title="Удалить этот день из расчёта"
                              className="h-10 w-10 inline-flex items-center justify-center border border-hairline bg-surface text-muted hover:text-accent hover:border-accent rounded-[2px] transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 3 Set Cards */}
                      <div
                        className={`grid grid-cols-1 sm:grid-cols-3 gap-2.5 transition-opacity ${
                          isLoading ? "opacity-60" : "opacity-100"
                        }`}
                      >
                        {RENTAL_SETS.map((setSpec) => {
                          const selected = row.setIds.includes(setSpec.id);
                          const status = getSetAvailability(
                            setSpec.id,
                            intervals
                          );
                          const isBusy = !status.available;
                          const isConflict = selected && isBusy && !result;
                          const isGapBlocked =
                            !selected &&
                            !isBusy &&
                            dayBusy &&
                            ((setSpec.id === "evening" &&
                              row.setIds.includes("morning")) ||
                              (setSpec.id === "morning" &&
                                row.setIds.includes("evening")));
                          const price = breakdown.hall.pricing.sets[setSpec.id];

                          return (
                            <button
                              key={setSpec.id}
                              type="button"
                              aria-pressed={selected}
                              disabled={(isBusy && !selected) || isGapBlocked}
                              title={
                                isGapBlocked
                                  ? `${NO_GAP_MESSAGE} (дневной сет занят)`
                                  : undefined
                              }
                              onClick={() =>
                                handleToggleSet(row.uid, row.date, setSpec.id)
                              }
                              className={`min-h-[68px] p-4 sm:p-3.5 border rounded-[2px] text-left transition-colors flex flex-col justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 ${
                                isConflict
                                  ? "border-accent ring-1 ring-accent bg-surface text-accent cursor-pointer"
                                  : isBusy
                                    ? "border-accent/45 bg-surface/60 text-accent/80 cursor-not-allowed"
                                    : isGapBlocked
                                      ? "border-hairline bg-canvas/30 text-muted/70 cursor-not-allowed opacity-70"
                                      : selected
                                        ? "border-ink ring-[1.5px] ring-ink bg-surface text-ink cursor-pointer"
                                        : "border-hairline bg-canvas/50 text-ink hover:bg-surface hover:border-ink/70 cursor-pointer"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium">
                                  {setSpec.shortLabel}
                                </span>
                                {isConflict ? (
                                  <span className="text-[11px] font-medium text-accent">
                                    Занято
                                  </span>
                                ) : isBusy ? (
                                  <span className="text-[11px] text-accent/80">
                                    {status.kind === "hold"
                                      ? "Резерв"
                                      : "Занято"}
                                  </span>
                                ) : isGapBlocked ? (
                                  <span className="text-[11px] text-muted">
                                    Без разрыва
                                  </span>
                                ) : selected ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-accent">
                                    <Check className="h-3.5 w-3.5" />
                                    Выбран
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-muted">
                                    Свободно
                                  </span>
                                )}
                              </div>

                              <div className="tabular-nums">
                                <span className="block font-serif text-lg sm:text-xl font-semibold leading-tight">
                                  {setSpec.timeLabel}
                                </span>
                                <span
                                  className={`block text-xs mt-0.5 ${
                                    isConflict
                                      ? "text-accent font-medium"
                                      : isBusy
                                        ? "text-accent/75"
                                        : isGapBlocked
                                          ? "text-muted/70"
                                          : selected
                                            ? "text-ink font-semibold"
                                            : "text-muted font-medium"
                                  }`}
                                >
                                  {formatRub(price)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {rowGapHint && (
                        <p className="text-xs text-muted leading-relaxed pt-1">
                          {rowGapHint}
                        </p>
                      )}

                      {!rowGapHint && rowHasGapBlockedOption && (
                        <p className="text-xs text-muted leading-relaxed pt-1">
                          Сет «День» занят — выбрать «Утро» и «Вечер»
                          одновременно нельзя ({NO_GAP_MESSAGE.toLowerCase()}).
                        </p>
                      )}

                      {!result && rowConflict && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline text-xs">
                          <span className="inline-flex items-center gap-1.5 text-accent">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              На {formatDateRu(row.date)} выбран занятый сет.
                            </span>
                          </span>
                          {freeSetIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleApplySuggestedFreeSet(row.uid, row.date)
                              }
                              className="font-medium text-ink underline underline-offset-4 hover:text-accent cursor-pointer"
                            >
                              Выбрать свободный
                            </button>
                          )}
                        </div>
                      )}

                      {row.setIds.length === 0 && (
                        <p className="text-xs text-accent">
                          Выберите хотя бы один сет на {formatDateRu(row.date)}.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Multi-day Add button */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={dayRows.length >= 7}
                  onClick={handleAddDayRow}
                  className="inline-flex items-center gap-1.5 border border-hairline bg-surface px-4 py-2.5 text-xs font-medium text-ink rounded-[2px] hover:border-ink transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5 text-accent" />
                  <span>Добавить ещё день</span>
                </button>
                <span className="text-xs text-muted tabular-nums">
                  Выбрано: {volumeLabel}
                </span>
              </div>

              {duplicateDateExists && (
                <p className="mt-3 text-xs text-accent">
                  Эта дата уже добавлена выше — отметьте нужные сеты в одной
                  карточке дня.
                </p>
              )}

              {hasGapInSelection && (
                <p className="mt-3 text-xs text-accent">
                  {NO_GAP_MESSAGE}.
                </p>
              )}

              {/* 3+ Sets Individual Terms Callout (Dynamic only for 3+ sets) */}
              {breakdown.qualifiesForIndividualTerms && (
                <div className="mt-4 p-4 border border-accent bg-subtle/50 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-accent">
                      От {INDIVIDUAL_TERMS_MIN_SETS} сетов · индивидуальные
                      условия
                    </span>
                    <span className="text-xs font-medium text-ink tabular-nums">
                      В расчёте: {formatSetsRu(breakdown.totalSets)}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink">
                    При заказе от 3 сетов мы готовы обсудить персональные
                    условия аренды с управляющим.
                  </p>
                  <label className="flex items-center gap-2.5 pt-1 text-xs font-medium text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requestIndividualTerms}
                      onChange={(e) =>
                        setRequestIndividualTerms(e.target.checked)
                      }
                      className="h-4 w-4 accent-[#7F291E] cursor-pointer"
                    />
                    <span>
                      Хочу обсудить индивидуальные условия с управляющим
                    </span>
                  </label>
                </div>
              )}
            </div>

            {/* Step 3: Guests & Seating Format */}
            <div className="p-6 sm:p-8">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
                <label className="text-xs uppercase tracking-[0.12em] text-muted font-medium">
                  3. Рассадка и число гостей
                </label>
                <span className="text-xs text-muted tabular-nums">
                  До {currentSeatingCapacity} чел. в этом формате
                </span>
              </div>
              <p className="text-xs text-muted leading-relaxed mb-4">
                Бесплатно заказчик может самостоятельно сделать расстановку
                предоставленных столов и стульев. Если нужна подготовка и любая
                расстановка зала к мероприятию силами площадки — отметьте опцию
                в шаге 4 (1 000 ₽).
                {selectedHallId === "maly" &&
                  " В «Малом зале» доступны комбинации прямоугольных столов 120×60 см (посадка: 2 человека по длинной стороне и 1 по короткой)."}
              </p>

              <div className="mb-5">
                <div className="flex items-baseline justify-between text-sm mb-2">
                  <label htmlFor="booking-guests" className="text-muted">
                    Гостей на встрече
                  </label>
                  <span className="font-medium text-ink tabular-nums">
                    {guests} чел.
                  </span>
                </div>
                <input
                  id="booking-guests"
                  type="range"
                  min={4}
                  max={50}
                  step={1}
                  value={guests}
                  onChange={(e) => setGuests(Number(e.target.value))}
                  className="w-full accent-[#7F291E] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-muted tabular-nums mt-1">
                  <span>4 чел.</span>
                  <span>20 чел.</span>
                  <span>35 чел.</span>
                  <span>50 чел.</span>
                </div>
              </div>

              {capacitySuggestion && (
                <div className="mb-5 p-3.5 border border-accent bg-accent/5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-accent">
                    {capacitySuggestion.message}
                  </span>
                  {capacitySuggestion.actionLabel &&
                    capacitySuggestion.apply && (
                      <button
                        type="button"
                        onClick={capacitySuggestion.apply}
                        className="font-medium text-ink underline underline-offset-4 hover:text-accent cursor-pointer"
                      >
                        {capacitySuggestion.actionLabel}
                      </button>
                    )}
                </div>
              )}

              <div
                className={
                  SHOW_SEATING_SCHEME
                    ? "grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch"
                    : ""
                }
              >
                <div
                  className={
                    SHOW_SEATING_SCHEME
                      ? "md:col-span-6 grid grid-cols-2 gap-2.5"
                      : `grid gap-2.5 ${
                          hallSeatingFormats.length === 2
                            ? "grid-cols-1 sm:grid-cols-2"
                            : "grid-cols-1 sm:grid-cols-3"
                        }`
                  }
                >
                  {hallSeatingFormats.map((fmt) => {
                    const active = seating === fmt.id;
                    const cap = breakdown.hall.seatingCapacity[fmt.id];
                    const tooSmall = guests > cap;
                    return (
                      <button
                        key={fmt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSeating(fmt.id)}
                        className={`p-3.5 border rounded-[2px] text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                          active
                            ? "border-accent bg-subtle"
                            : "border-hairline bg-surface hover:border-ink"
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="block text-sm font-medium text-ink">
                            {fmt.label}
                          </span>
                          <span
                            className={`block text-xs tabular-nums shrink-0 ${
                              tooSmall ? "text-accent" : "text-muted"
                            }`}
                          >
                            до {cap} чел.
                          </span>
                        </div>
                        <span className="block text-xs leading-snug text-muted">
                          {fmt.description}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {SHOW_SEATING_SCHEME && (
                  <div className="md:col-span-6">
                    <SeatingDiagram
                      hallId={selectedHallId}
                      seating={seating}
                      capacity={currentSeatingCapacity}
                      areaSqm={breakdown.hall.areaSqm}
                    />
                  </div>
                )}
              </div>

              <div className="mt-3 px-3.5 py-2.5 bg-canvas border border-hairline text-xs text-muted leading-relaxed">
                <span className="font-medium text-ink">
                  {selectedSeatingSpec.label}:
                </span>{" "}
                {selectedSeatingSpec.description}
              </div>
            </div>

            {/* Step 4: Wi-Fi, Projector / 46" Monitor, Custom Preparation & Equipment */}
            <div className="p-6 sm:p-8">
              <label className="block text-xs uppercase tracking-[0.12em] text-muted font-medium mb-4">
                {selectedHallId === "maly"
                  ? "4. Интернет, монитор 46\" и подготовка зала"
                  : "4. Интернет, экран и подготовка зала"}
              </label>
              <div className="space-y-2.5">
                {hallAddonOptions.map((option) => {
                  const checked = addons.includes(option.id);
                  const computedLine = breakdown.addonLines.find(
                    (l) => l.option.id === option.id
                  );

                  let dynamicBadge = option.priceLabel;
                  if (checked && computedLine && computedLine.lineTotal > 0) {
                    if (
                      option.billingMode === "per_set" &&
                      breakdown.totalSets > 1
                    ) {
                      dynamicBadge = `${option.priceLabel} (${computedLine.displayPrice})`;
                    } else if (
                      option.billingMode === "per_day" &&
                      breakdown.activeDaysCount > 1
                    ) {
                      dynamicBadge = `${option.priceLabel}/день (${computedLine.displayPrice})`;
                    }
                  }

                  return (
                    <div
                      key={option.id}
                      className={`border rounded-[2px] transition-colors ${
                        checked
                          ? "border-accent bg-subtle/70"
                          : "border-hairline bg-surface hover:border-ink/60"
                      }`}
                    >
                      <label className="flex items-start gap-3.5 p-3.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAddon(option.id)}
                          className="mt-0.5 h-4 w-4 accent-[#7F291E] shrink-0 cursor-pointer"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-sm font-medium text-ink">
                              {option.title}
                            </span>
                            <span className="text-xs font-medium text-ink tabular-nums">
                              {dynamicBadge}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted">
                            {option.description}
                          </p>
                        </div>
                      </label>

                      {option.allowCustomNote && checked && (
                        <div className="px-3.5 pb-3.5 pt-1 pl-11">
                          <label
                            htmlFor="custom-setup-note"
                            className="block text-[11px] text-muted mb-1"
                          >
                            Как подготовить зал? Опишите расстановку столов,
                            зону регистрации или фуршета
                          </label>
                          <textarea
                            id="custom-setup-note"
                            rows={2}
                            maxLength={400}
                            placeholder="Например: стулья полукругом на 25 мест без столов, отдельный стол у входа для бейджей..."
                            value={setupNote}
                            onChange={(e) => setSetupNote(e.target.value)}
                            className="w-full p-2.5 border border-hairline bg-surface text-xs text-ink rounded-[2px] focus:outline-none focus:border-ink"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Delicate Block: "Полиграфия к утру на стол" (Controlled by /admin toggle) */}
            {enablePrintPack && (
              <div className="p-6 sm:p-8 bg-canvas/45">
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
                  <span className="text-xs uppercase tracking-[0.12em] text-accent font-medium">
                    Печать материалов к началу встречи
                  </span>
                  <span className="text-[11px] text-muted">
                    По желанию · войдёт в общую смету
                  </span>
                </div>
                <p className="text-xs text-muted leading-relaxed mb-4">
                  Напечатаем по вашему макету или списку гостей и разложим в
                  зале до вашего приезда — не придётся заезжать в типографию.
                </p>

                <div className="space-y-2.5">
                  {PRINT_PACK_OPTIONS.map((item) => {
                    const checked = activePrintItems.includes(item.id);
                    return (
                      <label
                        key={item.id}
                        className={`flex items-start gap-3.5 p-3.5 border rounded-[2px] cursor-pointer transition-colors ${
                          checked
                            ? "border-accent bg-surface"
                            : "border-hairline bg-surface/80 hover:border-ink/60"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePrintItem(item.id)}
                          className="mt-0.5 h-4 w-4 accent-[#7F291E] shrink-0 cursor-pointer"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-sm font-medium text-ink">
                              {item.title}
                            </span>
                            <span className="text-xs font-medium text-ink tabular-nums">
                              +{formatRub(item.price)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted">
                            {item.description}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Step 5: Payer type & INN Lookup */}
            <div className="p-6 sm:p-8">
              <label className="block text-xs uppercase tracking-[0.12em] text-muted font-medium mb-4">
                5. Оплата и закрывающие документы
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPayerType("individual")}
                  className={`p-3.5 border rounded-[2px] text-left transition-colors cursor-pointer ${
                    payerType === "individual"
                      ? "border-accent bg-subtle"
                      : "border-hairline bg-surface hover:border-ink"
                  }`}
                >
                  <span className="block text-sm font-medium text-ink">
                    Физлицо · карта или СБП
                  </span>
                  <span className="block text-xs text-muted mt-0.5">
                    Оплата после подтверждения брони
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPayerType("company")}
                  className={`p-3.5 border rounded-[2px] text-left transition-colors cursor-pointer ${
                    payerType === "company"
                      ? "border-accent bg-subtle"
                      : "border-hairline bg-surface hover:border-ink"
                  }`}
                >
                  <span className="block text-sm font-medium text-ink">
                    Юрлицо или ИП · счёт по ИНН
                  </span>
                  <span className="block text-xs text-muted mt-0.5">
                    Договор и закрывающие акты
                  </span>
                </button>
              </div>

              {payerType === "company" && (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="booking-inn"
                      className="block text-xs text-muted mb-1.5"
                    >
                      ИНН организации или ИП
                    </label>
                    <input
                      id="booking-inn"
                      type="text"
                      inputMode="numeric"
                      maxLength={12}
                      placeholder="7701234567"
                      value={inn}
                      onChange={(e) =>
                        setInn(e.target.value.replace(/\D/g, "").slice(0, 12))
                      }
                      className="w-full h-11 px-3 border border-hairline bg-canvas/40 text-sm text-ink tabular-nums rounded-[2px] focus:outline-none focus:border-ink"
                    />
                    {innStatus && (
                      <p
                        className={`mt-1 text-[11px] ${
                          innStatus.checksumOk ? "text-success" : "text-accent"
                        }`}
                      >
                        {innStatus.checksumOk
                          ? `✓ ИНН проверен (${innStatus.entityKind})`
                          : "Похоже на опечатку в ИНН — проверьте цифры"}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="booking-company"
                      className="block text-xs text-muted mb-1.5"
                    >
                      Название компании (для КП и счёта)
                    </label>
                    <input
                      id="booking-company"
                      type="text"
                      placeholder="ООО «Название» или ИП"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full h-11 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px] focus:outline-none focus:border-ink"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Step 6: Contacts */}
            <div className="p-6 sm:p-8">
              <label className="block text-xs uppercase tracking-[0.12em] text-muted font-medium mb-4">
                6. Ваши контакты
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="booking-name"
                    className="block text-xs text-muted mb-1.5"
                  >
                    Имя*
                  </label>
                  <input
                    id="booking-name"
                    type="text"
                    placeholder="Алексей"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full h-11 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px] focus:outline-none focus:border-ink"
                  />
                </div>
                <div>
                  <label
                    htmlFor="booking-phone"
                    className="block text-xs text-muted mb-1.5"
                  >
                    Телефон*
                  </label>
                  <input
                    id="booking-phone"
                    type="tel"
                    placeholder="+7 (999) 123-45-67"
                    value={phone}
                    onChange={(e) => setPhone(formatPhoneMask(e.target.value))}
                    className="w-full h-11 px-3 border border-hairline bg-canvas/40 text-sm text-ink tabular-nums rounded-[2px] focus:outline-none focus:border-ink"
                  />
                </div>
              </div>

              <div className="mt-4">
                <span className="block text-xs text-muted mb-2">
                  Где удобнее ответить
                </span>
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      { id: "telegram", label: "Telegram" },
                      { id: "whatsapp", label: "WhatsApp" },
                      { id: "call", label: "Звонок" },
                    ] as const
                  ).map((method) => (
                    <button
                      key={method.id}
                      type="button"
                      onClick={() => setContactMethod(method.id)}
                      className={`py-2.5 px-3 border text-sm rounded-[2px] transition-colors cursor-pointer ${
                        contactMethod === method.id
                          ? "border-accent bg-subtle text-ink font-medium"
                          : "border-hairline bg-surface text-muted hover:border-ink hover:text-ink"
                      }`}
                    >
                      {method.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Right column: Sticky Estimate & Executive КП ("Чек") */}
          <aside className="lg:col-span-5 lg:sticky lg:top-24 bg-surface border border-hairline lg:flex lg:flex-col lg:max-h-[calc(100vh-7rem)] lg:overflow-hidden">
            {result ? (
              <div className="p-6 sm:p-8 lg:overflow-y-auto">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-success uppercase tracking-[0.1em]">
                  <Check className="h-4 w-4" />
                  <span>Заявка принята · сеты в резерве</span>
                </div>
                <h3 className="mt-2 font-serif text-3xl font-semibold text-ink">
                  Бронь <span className="tabular-nums">{result.bookingId}</span>
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-muted">
                  Мы получили ваш расчёт и скоро свяжемся с вами для
                  подтверждения
                  {breakdown.qualifiesForIndividualTerms &&
                  requestIndividualTerms
                    ? " и обсуждения индивидуальных условий."
                    : "."}
                </p>

                <pre className="mt-5 p-4 bg-canvas border border-hairline text-xs leading-relaxed text-ink whitespace-pre-wrap break-words overflow-x-auto font-sans tabular-nums">
                  {result.summaryText}
                </pre>

                <div className="mt-6 flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={handleOpenProposal}
                    className="inline-flex items-center justify-center gap-2 bg-ink text-surface px-5 py-3.5 text-sm font-medium rounded-[2px] hover:bg-accent transition-colors cursor-pointer"
                  >
                    <FileText className="h-4 w-4" />
                    <span>Скачать КП для согласования</span>
                  </button>

                  <a
                    href={telegramShareHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 border border-ink bg-surface text-ink px-5 py-3 text-xs font-medium rounded-[2px] hover:bg-subtle transition-colors"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Отправить расчёт в Telegram</span>
                  </a>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleDownloadIcs}
                      className="inline-flex items-center justify-center gap-1.5 border border-hairline bg-canvas text-ink px-3 py-2.5 text-xs font-medium rounded-[2px] hover:border-ink transition-colors cursor-pointer"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      <span>В календарь (.ics)</span>
                    </button>
                    <a
                      href={googleCalendarHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 border border-hairline bg-canvas text-ink px-3 py-2.5 text-xs font-medium rounded-[2px] hover:border-ink transition-colors"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      <span>Google Календарь</span>
                    </a>
                  </div>

                  <button
                    type="button"
                    onClick={() => setResult(null)}
                    className="inline-flex items-center justify-center text-muted py-2 text-xs hover:text-ink transition-colors cursor-pointer"
                  >
                    Собрать ещё один расчёт
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col min-h-0 flex-1">
                {/* Fixed Header */}
                <div className="shrink-0 flex items-center justify-between px-6 pt-6 sm:px-7 sm:pt-7 pb-4 border-b border-hairline">
                  <h3 className="font-serif text-2xl sm:text-[28px] font-semibold leading-none text-ink">
                    Смета мероприятия
                  </h3>
                  {allSlotsValid ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
                      <span className="h-2 w-2 rounded-full bg-success" />
                      Сеты свободны
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-accent">
                      <span className="h-2 w-2 rounded-full bg-accent" />
                      Проверьте сеты
                    </span>
                  )}
                </div>

                {/* Scrollable Middle */}
                <div className="flex-1 min-h-0 lg:overflow-y-auto px-6 sm:px-7 py-5 space-y-5">
                  {/* Selected configuration summary */}
                  <dl className="space-y-2.5 text-sm pb-5 border-b border-hairline tabular-nums">
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted">Зал</dt>
                      <dd className="font-medium text-ink text-right">
                        «{breakdown.hall.name}» ({breakdown.hall.areaSqm} м²)
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted shrink-0">Даты и сеты</dt>
                      <dd className="font-medium text-ink text-right text-xs leading-relaxed">
                        {scheduleSummaryLines.map((line, i) => (
                          <span key={i} className="block">
                            {line}
                          </span>
                        ))}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted">Объём</dt>
                      <dd className="font-medium text-ink text-right">
                        {volumeLabel}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted">Рассадка</dt>
                      <dd className="font-medium text-ink text-right">
                        {selectedSeatingLabel} · ~{guests} чел.
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted">Оплата</dt>
                      <dd className="font-medium text-ink text-right">
                        {payerType === "company"
                          ? companyName.trim() || "Счёт по ИНН"
                          : "Карта или СБП"}
                      </dd>
                    </div>
                  </dl>

                  {/* Price breakdown */}
                  <div className="space-y-2.5 text-sm tabular-nums">
                    <div className="flex justify-between gap-4">
                      <span className="text-muted">
                        Аренда зала ({formatSetsRu(breakdown.totalSets)})
                        <span className="block text-xs">
                          {breakdown.totalSets} ×{" "}
                          {formatRub(breakdown.hall.pricing.setPrice)}
                        </span>
                      </span>
                      <span className="font-medium text-ink shrink-0">
                        {formatRub(breakdown.setsTotal)}
                      </span>
                    </div>

                    {breakdown.poolsCount > 0 && (
                      <div className="flex justify-between gap-4">
                        <span className="text-muted">
                          Финальная уборка
                          <span className="block text-xs leading-snug">
                            {breakdown.poolsCount === 1
                              ? "Один раз за весь непрерывный блок внутри дня"
                              : `${formatPoolsRu(breakdown.poolsCount)} × ${formatRub(CLEANING_FEE_RUB)} — по числу отдельных заездов`}
                          </span>
                        </span>
                        <span className="font-medium text-ink shrink-0">
                          +{formatRub(breakdown.cleaningTotal)}
                        </span>
                      </div>
                    )}

                    {breakdown.addonLines.length > 0 && (
                      <div className="pt-1.5 space-y-1.5">
                        {breakdown.addonLines.map((line) => (
                          <div
                            key={line.option.id}
                            className="flex justify-between gap-4 text-xs"
                          >
                            <span className="text-muted">
                              {line.option.title}
                              {line.quantity > 1
                                ? ` (${line.quantityLabel})`
                                : ""}
                            </span>
                            <span className="font-medium text-ink shrink-0">
                              {line.displayPrice}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedPrintsList.length > 0 && (
                      <div className="pt-1.5 space-y-1.5">
                        {selectedPrintsList.map((p) => (
                          <div
                            key={p.id}
                            className="flex justify-between gap-4 text-xs"
                          >
                            <span className="text-muted">
                              Полиграфия: {p.title}
                            </span>
                            <span className="font-medium text-ink shrink-0">
                              +{formatRub(p.price)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Fixed Bottom: Grand Total + CTAs */}
                <div className="shrink-0 border-t border-hairline bg-surface px-6 sm:px-7 py-5">
                  <div className="flex items-baseline justify-between gap-4">
                    <div>
                      <span className="block text-xs text-muted">
                        Итого по смете
                      </span>
                      {breakdown.hasOnRequestAddons && (
                        <span className="block text-[11px] text-muted mt-0.5">
                          + доп. услуги по запросу
                        </span>
                      )}
                    </div>
                    <span className="font-serif text-[28px] sm:text-4xl font-semibold text-ink tabular-nums whitespace-nowrap shrink-0">
                      {breakdown.hasFromPriceAddons ? "от " : ""}
                      {formatRub(breakdown.grandTotal)}
                    </span>
                  </div>

                  {errorMsg && (
                    <div
                      role="alert"
                      className="mt-4 p-3 border border-accent bg-accent/5 text-xs text-accent leading-relaxed"
                    >
                      {errorMsg}
                    </div>
                  )}

                  <div className="mt-4 flex flex-col gap-2">
                    <button
                      type="submit"
                      disabled={submitting || !allSlotsValid}
                      className="w-full inline-flex items-center justify-center gap-2 bg-ink text-surface px-6 py-3.5 text-sm font-medium rounded-[2px] hover:bg-accent transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Отправляем заявку...</span>
                        </>
                      ) : (
                        <span>Забронировать выбранные сеты</span>
                      )}
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleOpenProposal}
                        className="inline-flex items-center justify-center gap-1.5 border border-ink bg-surface text-ink px-3 py-2.5 text-xs font-medium rounded-[2px] hover:bg-subtle transition-colors cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5 text-accent shrink-0" />
                        <span>КП PDF / печать</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleCopyShareLink}
                        className="inline-flex items-center justify-center gap-1.5 border border-hairline bg-canvas/60 text-muted px-3 py-2.5 text-xs rounded-[2px] hover:border-ink hover:text-ink transition-colors cursor-pointer"
                      >
                        {shareCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-success shrink-0" />
                            <span>Скопировано</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Ссылка на расчёт</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
                    Отправляя заявку, вы соглашаетесь с{" "}
                    <Link
                      href="/privacy"
                      className="underline hover:text-ink transition-colors"
                    >
                      политикой обработки персональных данных
                    </Link>
                    . Оплата — только после подтверждения брони.
                  </p>
                </div>
              </div>
            )}
          </aside>
        </form>
      </div>

      {/* Printable Executive КП Modal */}
      <ProposalModal
        open={proposalOpen}
        onClose={() => setProposalOpen(false)}
        breakdown={breakdown}
        scheduleSummaryLines={scheduleSummaryLines}
        primaryDateFormatted={formatDateRu(primaryDateIso)}
        guests={guests}
        seatingLabel={selectedSeatingLabel}
        payerType={payerType}
        inn={inn}
        companyName={companyName}
        setupNote={addons.includes("custom_setup") ? setupNote : ""}
        requestIndividualTerms={
          breakdown.qualifiesForIndividualTerms && requestIndividualTerms
        }
        bookingId={result?.bookingId}
      />

      {/* Mobile sticky summary bar */}
      {!result && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface border-t border-hairline px-4 py-3">
          <div className="mx-auto max-w-[1280px] flex items-center justify-between gap-3">
            <div className="tabular-nums">
              <span className="block text-[11px] text-muted">
                «{breakdown.hall.name}» · {formatSetsRu(breakdown.totalSets)}
              </span>
              <span className="block font-serif text-xl sm:text-2xl font-semibold text-ink leading-tight">
                {breakdown.hasFromPriceAddons ? "от " : ""}
                {formatRub(breakdown.grandTotal)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleOpenProposal}
                className="inline-flex items-center justify-center border border-ink bg-canvas text-ink px-3 py-2.5 text-xs font-medium rounded-[2px]"
              >
                КП PDF
              </button>
              <a
                href="#calculator"
                onClick={(e) => {
                  if (
                    allSlotsValid &&
                    name.trim().length >= 2 &&
                    phone.replace(/\D/g, "").length >= 11
                  ) {
                    e.preventDefault();
                    void handleSubmit();
                  } else {
                    e.preventDefault();
                    document
                      .getElementById("booking-name")
                      ?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }
                }}
                className="inline-flex items-center justify-center bg-ink text-surface px-4 py-2.5 text-xs font-medium rounded-[2px]"
              >
                Бронь
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
