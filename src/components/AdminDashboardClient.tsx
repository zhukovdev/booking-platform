"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  Copy,
  Link2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import {
  HALLS,
  HallId,
  RENTAL_SETS,
  SEATING_FORMATS,
  SetId,
  getAddonOptionsForHall,
} from "@/data/halls";
import {
  BookingRecord,
  BookingStatus,
  ManualBlockRecord,
  VipOfferRecord,
} from "@/types/records";
import {
  decodeBookingAddonsWithMeta,
  formatRub,
  formatSetsRu,
  hasMiddayGap,
  inferSetLabelsFromBooking,
  sortSetIds,
} from "@/lib/pricing";

function futureIsoDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

export function AdminDashboardClient() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"bookings" | "vip">("bookings");
  const [storageMode, setStorageMode] = useState<"supabase" | "memory">(
    "memory"
  );
  const [gcalConfigured, setGcalConfigured] = useState(false);
  const [printPackEnabled, setPrintPackEnabled] = useState(true);

  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [blocks, setBlocks] = useState<ManualBlockRecord[]>([]);
  const [vipOffers, setVipOffers] = useState<VipOfferRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [bookingNotice, setBookingNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Telegram live setup state
  const [tgConfigured, setTgConfigured] = useState(false);
  const [tgMaskedToken, setTgMaskedToken] = useState("");
  const [tgTokenInput, setTgTokenInput] = useState("");
  const [tgChatId, setTgChatId] = useState("");
  const [tgBusy, setTgBusy] = useState(false);
  const [tgStatusMsg, setTgStatusMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Manual confirmed booking form state ("Закрыть слот вручную")
  const [manualHall, setManualHall] = useState<HallId>("alpha");
  const [manualDate, setManualDate] = useState<string>(() => futureIsoDays(1));
  const [manualSets, setManualSets] = useState<SetId[]>(["morning"]);
  const [manualClientName, setManualClientName] = useState<string>("");
  const [manualClientPhone, setManualClientPhone] = useState<string>("");
  const [manualProjector, setManualProjector] = useState<boolean>(false);
  const [manualNote, setManualNote] = useState<string>("");
  const [manualBusy, setManualBusy] = useState<boolean>(false);
  const [manualStatus, setManualStatus] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // VIP Offer generator state
  const [vipClientName, setVipClientName] = useState("");
  const [vipHallId, setVipHallId] = useState<HallId>("beta");
  const [vipDurationLabel, setVipDurationLabel] = useState(
    "Зал «Бета» (60 м²) · Полный день: 3 сета (09:00–23:00)"
  );
  const [vipPriceRub, setVipPriceRub] = useState("27000");
  const [vipValidUntil, setVipValidUntil] = useState(() => futureIsoDays(7));
  const [vipComment, setVipComment] = useState(
    "Индивидуальные условия от 3 сетов: выделенный бизнес-канал Wi-Fi, проектор с экраном, расстановка зала и финальная уборка включены в стоимость."
  );
  const [vipError, setVipError] = useState<string | null>(null);
  const [vipBusy, setVipBusy] = useState(false);

  // Inline modal / prompt state for creating /event/[slug] on a booking
  const [eventModalBooking, setEventModalBooking] =
    useState<BookingRecord | null>(null);
  const [eventTitleInput, setEventTitleInput] = useState("");
  const [eventNoteInput, setEventNoteInput] = useState("");
  const [eventBusy, setEventBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin", { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setAuthenticated(true);
        setStorageMode(data.storageMode === "supabase" ? "supabase" : "memory");
        setGcalConfigured(Boolean(data.googleCalendar?.configured));
        setPrintPackEnabled(Boolean(data.printPackEnabled));
        setBookings(data.bookings ?? []);
        setBlocks(data.blocks ?? []);
        setVipOffers(data.vipOffers ?? []);
        if (data.telegram) {
          setTgConfigured(Boolean(data.telegram.configured));
          setTgMaskedToken(String(data.telegram.maskedToken ?? ""));
          setTgChatId((prev) => prev || String(data.telegram.chatId ?? ""));
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const copyRelativeUrl = async (relativePath: string, key: string) => {
    const fullUrl = `${window.location.origin}${relativePath}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "login", password }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setAuthError(data.error || "Неверный код доступа");
      return;
    }
    setPassword("");
    await loadData();
  };

  const handleLogout = async () => {
    await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    });
    setAuthenticated(false);
  };

  const handleTogglePrintPack = async () => {
    const nextVal = !printPackEnabled;
    setPrintPackEnabled(nextVal);
    await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle_print_pack", enabled: nextVal }),
    });
  };

  const handleDetectChatId = async () => {
    setTgBusy(true);
    setTgStatusMsg(null);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "detect_chat_id",
          botToken: tgTokenInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTgStatusMsg({
          ok: false,
          text: data.error || "Не удалось определить Chat ID",
        });
        return;
      }
      setTgChatId(String(data.chatId));
      setTgConfigured(true);
      if (data.maskedToken) setTgMaskedToken(String(data.maskedToken));
      setTgTokenInput("");
      setTgStatusMsg({
        ok: true,
        text: `Найден и сохранён чат: ${data.chatTitle} (ID ${data.chatId}). Можете нажать «Сохранить и тест» для проверочного сообщения.`,
      });
    } finally {
      setTgBusy(false);
    }
  };

  const handleSaveTelegram = async (e: FormEvent) => {
    e.preventDefault();
    setTgBusy(true);
    setTgStatusMsg(null);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_telegram",
          botToken: tgTokenInput,
          chatId: tgChatId,
          sendTest: true,
          origin: window.location.origin,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTgStatusMsg({
          ok: false,
          text: data.error || "Ошибка сохранения настроек Telegram",
        });
        return;
      }

      setTgTokenInput("");
      setTgConfigured(Boolean(data.chatId));
      if (data.chatId) setTgChatId(String(data.chatId));
      if (data.maskedToken) setTgMaskedToken(String(data.maskedToken));

      if (data.testSent) {
        setTgStatusMsg({
          ok: true,
          text: `Тестовое сообщение доставлено${
            data.webhookSet && data.webhookUrl
              ? `! Webhook автоматически привязан к ${data.webhookUrl}`
              : "."
          }`,
        });
      } else {
        setTgStatusMsg({
          ok: false,
          text: `Настройки сохранены, но тест не доставлен: ${
            data.tgError || "проверьте токен и нажмите /start боту"
          }`,
        });
      }
    } finally {
      setTgBusy(false);
    }
  };

  const handleStatusChange = async (id: string, status: BookingStatus) => {
    setActionBusyId(id);
    setBookingNotice(null);
    setConfirmCancelId(null);
    try {
      const res = await fetch("/api/admin", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: id, status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBookingNotice({
          ok: false,
          text: data.error || "Не удалось обновить статус заявки",
        });
        return;
      }
      if (data.calendarWarning) {
        setBookingNotice({
          ok: false,
          text: `${data.message || "Статус обновлён"} · ⚠️ ${data.calendarWarning}`,
        });
      } else if (data.message) {
        setBookingNotice({
          ok: true,
          text: data.message,
        });
      }
      await loadData();
    } finally {
      setActionBusyId(null);
    }
  };

  const openGuestEventModal = (b: BookingRecord) => {
    const hallName = HALLS.find((h) => h.id === b.hallId)?.name ?? b.hallId;
    setEventModalBooking(b);
    setEventTitleInput(
      b.companyName
        ? `Мероприятие ${b.companyName}`
        : `Деловая встреча в зале «${hallName}»`
    );
    setEventNoteInput(
      "Сбор гостей за 15 минут до начала. На этаже организованы зерновой кофе, чай и вода."
    );
  };

  const prefillVipOfferFromBooking = (b: BookingRecord) => {
    const hall = HALLS.find((h) => h.id === b.hallId) ?? HALLS[0];
    const meta = decodeBookingAddonsWithMeta(b.addons);
    const setDesc = inferSetLabelsFromBooking(
      b.startTime,
      b.hours,
      meta.poolSetIds
    );
    const volumeStr = meta.totalSetsInBooking
      ? `${formatSetsRu(meta.totalSetsInBooking)} · с ${b.date}`
      : `${b.date} · ${setDesc}`;

    setVipClientName(
      b.companyName
        ? `${b.companyName} — ${b.customerName}`
        : b.customerName
    );
    setVipHallId(b.hallId);
    setVipDurationLabel(
      `Зал «${hall.name}» (${hall.areaSqm} м²) · ${volumeStr}`
    );
    setVipPriceRub(String(b.totalRub));
    setVipComment(
      `Персональные условия от управляющего площадки: фиксированная стоимость по вашей заявке, ${
        b.hallId === "maly" ? "монитор 46 дюймов" : "проектор с экраном"
      }, расстановка зала и финальная уборка.`
    );
    setActiveTab("vip");
  };

  const handleCreateGuestEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!eventModalBooking) return;
    setEventBusy(true);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_guest_event",
          bookingId: eventModalBooking.id,
          title: eventTitleInput,
          organizerNote: eventNoteInput,
        }),
      });
      if (res.ok) {
        setEventModalBooking(null);
        await loadData();
      }
    } finally {
      setEventBusy(false);
    }
  };

  const handleCreateVipOffer = async (e: FormEvent) => {
    e.preventDefault();
    setVipError(null);
    setVipBusy(true);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_vip_offer",
          clientName: vipClientName,
          hallId: vipHallId,
          durationLabel: vipDurationLabel,
          customPriceRub: Number(vipPriceRub.replace(/\D/g, "")),
          validUntil: vipValidUntil,
          comment: vipComment,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setVipError(data.error || "Ошибка генерации предложения");
        return;
      }
      setVipClientName("");
      await loadData();
    } finally {
      setVipBusy(false);
    }
  };

  const toggleManualSet = (setId: SetId) => {
    setManualSets((prev) => {
      const exists = prev.includes(setId);
      if (!exists) {
        const next = sortSetIds([...prev, setId]);
        if (hasMiddayGap(next)) {
          setManualStatus({
            ok: false,
            text: "Бронирование в течение одного дня доступно только подряд — добавлен дневной сет.",
          });
          return ["morning", "day", "evening"];
        }
        return next;
      }
      const next = prev.filter((id) => id !== setId);
      if (hasMiddayGap(next)) {
        setManualStatus({
          ok: false,
          text: "Нельзя оставить разрыв в середине дня — сначала снимите «Утро» или «Вечер».",
        });
        return prev;
      }
      return next;
    });
  };

  const handleCreateManualBooking = async (e: FormEvent) => {
    e.preventDefault();
    setManualStatus(null);
    if (manualSets.length === 0) {
      setManualStatus({
        ok: false,
        text: "Выберите хотя бы один сет (Утро, День или Вечер).",
      });
      return;
    }
    setManualBusy(true);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_manual_booking",
          hallId: manualHall,
          date: manualDate,
          setIds: manualSets,
          customerName: manualClientName.trim() || "Бронь по телефону",
          customerPhone: manualClientPhone.trim() || "По телефону",
          addons: manualProjector ? ["projector"] : [],
          note: manualNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setManualStatus({
          ok: false,
          text: data.error || "Не удалось закрыть слот",
        });
        return;
      }
      setManualClientName("");
      setManualClientPhone("");
      setManualNote("");
      setManualProjector(false);
      setManualStatus({
        ok: !data.calendarWarning,
        text: data.calendarWarning
          ? `Слот закрыт (${data.groupId}), но ⚠️ ${data.calendarWarning}`
          : `Слот закрыт (${data.groupId}) и синхронизирован с Google Календарём.`,
      });
      await loadData();
    } finally {
      setManualBusy(false);
    }
  };

  const handleDeleteBlock = async (id: number) => {
    await fetch(`/api/admin?id=${id}`, { method: "DELETE" });
    await loadData();
  };

  if (authenticated === null) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center text-sm text-muted">
        Загрузка панели...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-canvas flex flex-col justify-between p-4">
        <div className="mx-auto w-full max-w-[1280px] py-4 flex items-center justify-between">
          <Link
            href="/"
            className="font-serif text-2xl font-semibold tracking-[0.08em] uppercase text-ink"
          >
            ПЛОЩАДКА
          </Link>
          <Link href="/" className="text-xs text-muted hover:text-ink">
            ← На витрину
          </Link>
        </div>

        <form
          onSubmit={handleLogin}
          className="mx-auto w-full max-w-sm bg-surface border border-hairline p-8 space-y-5"
        >
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-muted">
            <Lock className="h-3.5 w-3.5" />
            <span>Панель администратора</span>
          </div>
          <h1 className="font-serif text-3xl font-medium text-ink">
            Вход в управление площадкой
          </h1>
          <div>
            <label
              htmlFor="admin-pin"
              className="block text-xs text-muted mb-1.5"
            >
              Код доступа
            </label>
            <input
              id="admin-pin"
              type="password"
              required
              autoFocus
              placeholder="••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-11 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px] focus:outline-none focus:border-ink"
            />
          </div>
          {authError && <p className="text-xs text-accent">{authError}</p>}
          <button
            type="submit"
            className="w-full bg-ink text-surface py-3 text-sm font-medium rounded-[2px] hover:bg-accent transition-colors cursor-pointer"
          >
            Войти
          </button>
        </form>

        <div className="py-4 text-center text-xs text-muted">
          Supabase Cloud + Telegram Bot Integration
        </div>
      </div>
    );
  }

  const pendingCount = bookings.filter((b) => b.status === "pending").length;
  const confirmedBookings = bookings.filter((b) => b.status === "confirmed");
  const confirmedSum = confirmedBookings.reduce(
    (sum, b) => sum + b.totalRub,
    0
  );

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-canvas border-b border-hairline">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="font-serif text-2xl font-semibold tracking-[0.08em] uppercase text-ink"
            >
              ПЛОЩАДКА
            </Link>
            <span className="hidden sm:inline-block text-xs uppercase tracking-[0.12em] text-muted border-l border-hairline pl-4">
              Управление площадкой
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] border ${
                storageMode === "supabase"
                  ? "border-success/40 bg-success/10 text-success"
                  : "border-hairline bg-subtle text-muted"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  storageMode === "supabase" ? "bg-success" : "bg-accent"
                }`}
              />
              {storageMode === "supabase" ? "Supabase" : "Демо-память"}
            </span>
            <span
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] border ${
                gcalConfigured
                  ? "border-success/40 bg-success/10 text-success"
                  : "border-hairline bg-subtle text-muted"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  gcalConfigured ? "bg-success" : "bg-muted"
                }`}
              />
              {gcalConfigured ? "Google Календарь" : "Календарь не задан"}
            </span>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 border border-hairline bg-surface px-3 py-2 text-xs text-ink hover:border-ink cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">Обновить</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 border border-hairline bg-surface px-3 py-2 text-xs text-muted hover:text-ink cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Выйти</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
        {/* Quick Demo Bar + Print-Pack Toggle */}
        <div className="bg-surface border border-hairline p-4 sm:px-6 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="text-muted uppercase tracking-[0.1em] mr-1">
              Быстрые демо-ссылки:
            </span>
            <Link
              href="/event/demo"
              target="_blank"
              className="inline-flex items-center gap-1.5 border border-hairline bg-canvas px-3 py-1.5 font-medium text-ink hover:border-ink transition-colors"
            >
              <span>Гостевое приглашение (/event/demo)</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-accent" />
            </Link>
            <Link
              href="/offer/demo"
              target="_blank"
              className="inline-flex items-center gap-1.5 border border-hairline bg-canvas px-3 py-1.5 font-medium text-ink hover:border-ink transition-colors"
            >
              <span>Персональное VIP-предложение (/offer/demo)</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-accent" />
            </Link>
          </div>

          {/* 1-Click Toggle for "Полиграфия к утру на стол" */}
          <div className="flex items-center justify-between lg:justify-end gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-hairline">
            <span className="text-xs text-muted">
              Блок «Полиграфия к утру на стол» в калькуляторе:
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={printPackEnabled}
              onClick={() => void handleTogglePrintPack()}
              className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border rounded-[2px] transition-colors cursor-pointer ${
                printPackEnabled
                  ? "bg-ink text-surface border-ink"
                  : "bg-canvas text-muted border-hairline"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  printPackEnabled ? "bg-success" : "bg-muted"
                }`}
              />
              <span>{printPackEnabled ? "Включён" : "Скрыт"}</span>
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
          <div className="bg-surface border border-hairline p-5">
            <dt className="text-xs text-muted">Всего заявок</dt>
            <dd className="mt-1 font-serif text-3xl font-semibold text-ink">
              {bookings.length}
            </dd>
          </div>
          <div className="bg-surface border border-hairline p-5">
            <dt className="text-xs text-muted">Ожидают решения</dt>
            <dd className="mt-1 font-serif text-3xl font-semibold text-accent">
              {pendingCount}
            </dd>
          </div>
          <div className="bg-surface border border-hairline p-5">
            <dt className="text-xs text-muted">Подтверждено</dt>
            <dd className="mt-1 font-serif text-3xl font-semibold text-success">
              {confirmedBookings.length}
            </dd>
          </div>
          <div className="bg-surface border border-hairline p-5">
            <dt className="text-xs text-muted">Выручка подтверждённых</dt>
            <dd className="mt-1 font-serif text-3xl font-semibold text-ink">
              {formatRub(confirmedSum)}
            </dd>
          </div>
        </dl>

        {/* Tabs Switcher */}
        <div className="flex items-center gap-2 border-b border-hairline">
          <button
            type="button"
            onClick={() => setActiveTab("bookings")}
            className={`px-5 py-3 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
              activeTab === "bookings"
                ? "border-accent text-ink"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            Заявки, расписание и Telegram ({bookings.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("vip")}
            className={`px-5 py-3 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
              activeTab === "vip"
                ? "border-accent text-ink"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            VIP-предложения /offer ({vipOffers.length})
          </button>
        </div>

        {activeTab === "bookings" ? (
          <div className="space-y-8">
            {/* Bookings Table with /event/[slug] generator */}
            <section className="bg-surface border border-hairline">
              <div className="px-6 py-4 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif text-2xl font-medium text-ink">
                    Заявки с сайта и страницы гостей
                  </h2>
                  <p className="text-xs text-muted">
                    У любой заявки можно в 1 клик сгенерировать публичную ссылку
                    приглашения для гостей арендатора (/event/[slug]).
                  </p>
                </div>
                <span className="text-xs text-muted tabular-nums">
                  Записей: {bookings.length}
                </span>
              </div>

              {bookingNotice && (
                <div
                  className={`mx-6 mt-4 px-4 py-2.5 text-xs border ${
                    bookingNotice.ok
                      ? "bg-success/10 border-success/30 text-ink"
                      : "bg-subtle border-accent/50 text-accent"
                  }`}
                >
                  {bookingNotice.text}
                </div>
              )}

              {bookings.length === 0 ? (
                <div className="p-10 text-center text-sm text-muted">
                  Новых заявок пока нет. Оформите тестовую бронь в калькуляторе
                  на главной или откройте{" "}
                  <Link
                    href="/event/demo"
                    target="_blank"
                    className="text-ink underline"
                  >
                    /event/demo
                  </Link>
                  .
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[980px] text-sm tabular-nums">
                    <thead>
                      <tr className="border-b border-hairline bg-subtle/60 text-[11px] uppercase tracking-[0.06em] text-muted">
                        <th className="py-3 px-4 font-medium">Бронь</th>
                        <th className="py-3 px-4 font-medium">Зал и дата</th>
                        <th className="py-3 px-4 font-medium">Клиент</th>
                        <th className="py-3 px-4 font-medium">Сумма</th>
                        <th className="py-3 px-4 font-medium">
                          Ссылка для гостей
                        </th>
                        <th className="py-3 px-4 font-medium">Статус</th>
                        <th className="py-3 px-4 font-medium text-right">
                          Решение
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {bookings.map((b) => {
                        const hallName =
                          HALLS.find((h) => h.id === b.hallId)?.name ?? b.hallId;
                        const seatLabel =
                          SEATING_FORMATS.find((s) => s.id === b.seating)
                            ?.label ??
                          (String(b.seating) === "roundtable"
                            ? "Переговоры"
                            : b.seating);
                        const meta = decodeBookingAddonsWithMeta(b.addons);
                        const setSummary = inferSetLabelsFromBooking(
                          b.startTime,
                          b.hours,
                          meta.poolSetIds
                        );
                        const addonBadges = getAddonOptionsForHall(b.hallId)
                          .filter((a) => meta.addonIds.includes(a.id))
                          .map((a) => a.title.split(" (")[0]);
                        const showVipBadge =
                          meta.requestIndividualTerms ||
                          (meta.totalSetsInBooking ?? 0) >= 3;

                        return (
                          <tr key={b.id} className="hover:bg-canvas/50 align-top">
                            <td className="py-3.5 px-4 font-medium text-ink">
                              {b.id}
                              <span className="block text-[11px] font-normal text-muted">
                                ~{b.guests} чел. · {seatLabel}
                              </span>
                              {b.source === "manual" && (
                                <span className="mt-1 mr-1 inline-block bg-canvas text-muted border border-hairline px-1.5 py-0.5 text-[10px] font-normal">
                                  Вручную
                                </span>
                              )}
                              {showVipBadge && (
                                <span className="mt-1 inline-block bg-subtle text-accent border border-accent/40 px-1.5 py-0.5 text-[10px] font-medium">
                                  {meta.requestIndividualTerms
                                    ? "Запрос спеццены"
                                    : `${formatSetsRu(meta.totalSetsInBooking ?? 3)}`}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 max-w-[270px]">
                              <span className="font-medium">«{hallName}»</span>
                              <span className="block text-xs text-muted">
                                {b.date} · {setSummary}
                              </span>
                              {addonBadges.length > 0 && (
                                <span className="block text-[11px] text-muted mt-0.5">
                                  Опции: {addonBadges.join(", ")}
                                </span>
                              )}
                              {meta.setupNote && (
                                <span className="block text-[11px] text-ink mt-0.5">
                                  ТЗ: {meta.setupNote}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="font-medium">
                                {b.customerName}
                              </span>
                              <span className="block text-xs text-muted">
                                {b.customerPhone} ({b.contactMethod})
                              </span>
                              {b.payerType === "company" && (
                                <span className="block text-[11px] text-accent">
                                  {b.companyName || `ИНН ${b.inn}`}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 font-medium">
                              {formatRub(b.totalRub)}
                              {showVipBadge && (
                                <button
                                  type="button"
                                  onClick={() => prefillVipOfferFromBooking(b)}
                                  className="mt-1 block text-[11px] font-normal text-accent underline underline-offset-2 hover:text-ink cursor-pointer"
                                >
                                  Выставить /offer →
                                </button>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              {b.eventSlug ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <Link
                                    href={`/event/${b.eventSlug}`}
                                    target="_blank"
                                    className="inline-flex items-center gap-1 border border-ink bg-canvas px-2.5 py-1 text-xs font-medium text-ink hover:bg-subtle"
                                  >
                                    <span>/event/{b.eventSlug}</span>
                                    <ArrowUpRight className="h-3 w-3" />
                                  </Link>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void copyRelativeUrl(
                                        `/event/${b.eventSlug}`,
                                        `ev-${b.id}`
                                      )
                                    }
                                    title="Скопировать ссылку приглашения"
                                    className="inline-flex h-7 w-7 items-center justify-center border border-hairline bg-surface text-ink hover:border-ink cursor-pointer"
                                  >
                                    {copiedKey === `ev-${b.id}` ? (
                                      <Check className="h-3 w-3 text-success" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openGuestEventModal(b)}
                                  className="inline-flex items-center gap-1 border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink hover:border-ink cursor-pointer"
                                >
                                  <Link2 className="h-3 w-3 text-accent" />
                                  <span>Создать /event</span>
                                </button>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              {b.status === "confirmed" && (
                                <div>
                                  <span className="inline-block bg-success/10 text-success border border-success/30 px-2 py-0.5 text-xs">
                                    Подтверждено
                                  </span>
                                  {b.googleEventId && (
                                    <span className="block text-[10px] text-muted mt-1">
                                      В Google Календаре
                                    </span>
                                  )}
                                  {b.confirmedBy && (
                                    <span className="block text-[10px] text-muted">
                                      {b.confirmedBy}
                                    </span>
                                  )}
                                </div>
                              )}
                              {b.status === "pending" && (
                                <span className="inline-block bg-subtle text-accent border border-accent/40 px-2 py-0.5 text-xs">
                                  Резерв
                                </span>
                              )}
                              {b.status === "cancelled" && (
                                <div>
                                  <span className="inline-block bg-canvas text-muted border border-hairline px-2 py-0.5 text-xs">
                                    Отменено
                                  </span>
                                  {b.cancelledBy && (
                                    <span className="block text-[10px] text-muted mt-1">
                                      {b.cancelledBy}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {b.status === "pending" && (
                                  <button
                                    type="button"
                                    disabled={actionBusyId === b.id}
                                    onClick={() =>
                                      void handleStatusChange(b.id, "confirmed")
                                    }
                                    className="inline-flex items-center gap-1 bg-ink text-surface px-2.5 py-1.5 text-xs rounded-[2px] hover:bg-success transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <Check className="h-3 w-3" />
                                    <span>Подтвердить</span>
                                  </button>
                                )}
                                {b.status === "pending" && (
                                  <button
                                    type="button"
                                    disabled={actionBusyId === b.id}
                                    onClick={() =>
                                      void handleStatusChange(b.id, "cancelled")
                                    }
                                    className="inline-flex items-center gap-1 border border-hairline bg-surface text-muted px-2.5 py-1.5 text-xs rounded-[2px] hover:border-accent hover:text-accent transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <X className="h-3 w-3" />
                                    <span>Отклонить</span>
                                  </button>
                                )}
                                {b.status === "confirmed" &&
                                  (confirmCancelId === b.id ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={actionBusyId === b.id}
                                        onClick={() =>
                                          void handleStatusChange(
                                            b.id,
                                            "cancelled"
                                          )
                                        }
                                        className="inline-flex items-center gap-1 bg-accent text-surface px-2.5 py-1.5 text-xs rounded-[2px] hover:bg-ink transition-colors cursor-pointer disabled:opacity-50"
                                      >
                                        <span>Точно отменить?</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmCancelId(null)}
                                        className="inline-flex items-center border border-hairline bg-surface text-muted px-2 py-1.5 text-xs rounded-[2px] hover:text-ink cursor-pointer"
                                      >
                                        <span>Нет</span>
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={actionBusyId === b.id}
                                      onClick={() => setConfirmCancelId(b.id)}
                                      className="inline-flex items-center gap-1 border border-hairline bg-surface text-muted px-2.5 py-1.5 text-xs rounded-[2px] hover:border-accent hover:text-accent transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                      <X className="h-3 w-3" />
                                      <span>Отменить бронь</span>
                                    </button>
                                  ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Manual Confirmed Booking Form ("Закрыть слот вручную") */}
            <section className="bg-surface border border-hairline p-6 sm:p-8">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div>
                  <h2 className="font-serif text-2xl font-medium text-ink">
                    Закрыть слот вручную (бронь по телефону)
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    Создаёт подтверждённую бронь в БД с проверкой конфликтов,
                    закрывает сет на сайте и сразу отправляет событие в Google
                    Календарь.
                  </p>
                </div>

                {/* Set Selection Pills */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                  <span className="text-muted mr-1">Сеты:</span>
                  {RENTAL_SETS.map((s) => {
                    const active = manualSets.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleManualSet(s.id)}
                        className={`px-2.5 py-1.5 border rounded-[2px] transition-colors cursor-pointer ${
                          active
                            ? "border-ink bg-ink text-surface font-medium"
                            : "border-hairline bg-canvas text-ink hover:border-ink"
                        }`}
                      >
                        {s.shortLabel} ({s.timeLabel})
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() =>
                      setManualSets(["morning", "day", "evening"])
                    }
                    className={`px-2.5 py-1.5 border rounded-[2px] transition-colors cursor-pointer ${
                      manualSets.length === 3
                        ? "border-accent bg-subtle text-ink font-medium"
                        : "border-hairline bg-canvas text-ink hover:border-ink"
                    }`}
                  >
                    Весь день (3 сета)
                  </button>
                </div>
              </div>

              <form
                onSubmit={handleCreateManualBooking}
                className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs text-muted mb-1">Зал</label>
                  <select
                    value={manualHall}
                    onChange={(e) => setManualHall(e.target.value as HallId)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px]"
                  >
                    {HALLS.map((h) => (
                      <option key={h.id} value={h.id}>
                        «{h.name}»
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">Дата</label>
                  <input
                    type="date"
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink tabular-nums rounded-[2px]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">
                    Имя клиента / компания
                  </label>
                  <input
                    type="text"
                    placeholder="Бронь по телефону"
                    value={manualClientName}
                    onChange={(e) => setManualClientName(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">
                    Телефон
                  </label>
                  <input
                    type="tel"
                    placeholder="+7 (___) ___-__-__"
                    value={manualClientPhone}
                    onChange={(e) => setManualClientPhone(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink tabular-nums rounded-[2px]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted mb-1">
                    Комментарий
                  </label>
                  <input
                    type="text"
                    placeholder="Примечание к слоту"
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={manualBusy}
                  className="h-10 inline-flex items-center justify-center gap-1.5 bg-ink text-surface px-4 text-xs font-medium rounded-[2px] hover:bg-accent transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>
                    {manualBusy ? "Сохранение..." : "Закрыть слот вручную"}
                  </span>
                </button>
              </form>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-muted cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={manualProjector}
                    onChange={(e) => setManualProjector(e.target.checked)}
                    className="accent-ink"
                  />
                  <span>
                    {manualHall === "maly"
                      ? "Нужен монитор 46 дюймов"
                      : "Нужен проектор с экраном (учитывать в проверке конфликтов оборудования)"}
                  </span>
                </label>
              </div>

              {manualStatus && (
                <p
                  className={`mt-3 text-xs px-3 py-2 border ${
                    manualStatus.ok
                      ? "bg-success/10 border-success/30 text-ink"
                      : "bg-subtle border-accent/50 text-accent"
                  }`}
                >
                  {manualStatus.text}
                </p>
              )}

              {blocks.length > 0 && (
                <div className="mt-6 pt-4 border-t border-hairline flex flex-wrap gap-2">
                  {blocks.map((b) => {
                    const hallName =
                      HALLS.find((h) => h.id === b.hallId)?.name ?? b.hallId;
                    return (
                      <div
                        key={b.id}
                        className="inline-flex items-center gap-2.5 bg-canvas border border-hairline px-3 py-1.5 text-xs tabular-nums"
                      >
                        <span className="font-medium">«{hallName}»</span>
                        <span className="text-muted">
                          {b.date} · {String(b.startHour).padStart(2, "0")}:00–
                          {String(b.endHour).padStart(2, "0")}:00
                        </span>
                        {b.note && (
                          <span className="text-muted">({b.note})</span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteBlock(b.id)}
                          title="Снять блокировку"
                          className="text-muted hover:text-accent cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Telegram Bot Setup with Auto HTTPS Webhook */}
            <section className="bg-surface border border-hairline p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif text-2xl font-medium text-ink">
                    Telegram-бот (заявки, КП и VIP-подтверждения)
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    На боевом домене Vercel адрес Webhook собирается и
                    подключается автоматически при сохранении.
                  </p>
                </div>
                {tgConfigured ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success bg-success/10 border border-success/30 px-2.5 py-1">
                    <Check className="h-3.5 w-3.5" />
                    Подключён ({tgMaskedToken})
                  </span>
                ) : (
                  <span className="text-xs text-muted bg-canvas border border-hairline px-2.5 py-1">
                    Токен ещё не задан
                  </span>
                )}
              </div>

              <form
                onSubmit={handleSaveTelegram}
                className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-end"
              >
                <div className="lg:col-span-5">
                  <label className="block text-xs text-muted mb-1">
                    Токен бота от @BotFather{" "}
                    {tgMaskedToken && `(сохранён: ${tgMaskedToken})`}
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={
                      tgMaskedToken
                        ? "Токен уже сохранён (вставьте новый при замене)"
                        : "123456789:AAF..."
                    }
                    value={tgTokenInput}
                    onChange={(e) => setTgTokenInput(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-xs font-mono text-ink rounded-[2px]"
                  />
                </div>

                <div className="lg:col-span-4">
                  <div className="flex items-baseline justify-between mb-1">
                    <label className="text-xs text-muted">
                      Chat ID получателя
                    </label>
                    <button
                      type="button"
                      disabled={tgBusy}
                      onClick={() => void handleDetectChatId()}
                      className="text-[11px] text-accent underline underline-offset-2 hover:text-ink cursor-pointer"
                    >
                      Найти автоматически
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="Например: 412890123"
                    value={tgChatId}
                    onChange={(e) => setTgChatId(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink tabular-nums rounded-[2px]"
                  />
                </div>

                <div className="lg:col-span-3">
                  <button
                    type="submit"
                    disabled={tgBusy}
                    className="w-full h-10 inline-flex items-center justify-center gap-1.5 bg-ink text-surface px-4 text-xs font-medium rounded-[2px] hover:bg-accent transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Сохранить и тест</span>
                  </button>
                </div>
              </form>

              {tgStatusMsg && (
                <p
                  className={`mt-3 text-xs ${
                    tgStatusMsg.ok ? "text-success" : "text-accent"
                  }`}
                >
                  {tgStatusMsg.text}
                </p>
              )}
            </section>
          </div>
        ) : (
          /* TAB 2: VIP OFFERS GENERATOR (/offer/[slug]) */
          <div className="space-y-8">
            <section className="bg-surface border border-hairline p-6 sm:p-8">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
                <div>
                  <h2 className="font-serif text-2xl font-medium text-ink">
                    Новое персональное VIP-предложение
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    Генерирует именную закрытую страницу /offer/[slug] с
                    зафиксированной ценой и кнопкой мгновенного акцепта в
                    Telegram.
                  </p>
                </div>
                <Link
                  href="/offer/demo"
                  target="_blank"
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:text-ink underline underline-offset-4"
                >
                  <span>Посмотреть эталон /offer/demo</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <form
                onSubmit={handleCreateVipOffer}
                className="grid grid-cols-1 md:grid-cols-12 gap-4"
              >
                <div className="md:col-span-5">
                  <label className="block text-xs text-muted mb-1">
                    Имя клиента или компании*
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="ООО «Вектор» — Анна Иванова"
                    value={vipClientName}
                    onChange={(e) => setVipClientName(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px]"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs text-muted mb-1">Зал</label>
                  <select
                    value={vipHallId}
                    onChange={(e) => {
                      const nextId = e.target.value as HallId;
                      setVipHallId(nextId);
                      const h = HALLS.find((item) => item.id === nextId);
                      if (h) {
                        setVipDurationLabel(
                          `Зал «${h.name}» (${h.areaSqm} м²) · Полный день: 3 сета (09:00–23:00)`
                        );
                      }
                    }}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px]"
                  >
                    {HALLS.map((h) => (
                      <option key={h.id} value={h.id}>
                        «{h.name}» ({h.areaSqm} м²)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs text-muted mb-1">
                    Спеццена, ₽*
                  </label>
                  <input
                    type="number"
                    required
                    min={500}
                    value={vipPriceRub}
                    onChange={(e) => setVipPriceRub(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink tabular-nums rounded-[2px]"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs text-muted mb-1">
                    Действует до*
                  </label>
                  <input
                    type="date"
                    required
                    value={vipValidUntil}
                    onChange={(e) => setVipValidUntil(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink tabular-nums rounded-[2px]"
                  />
                </div>

                <div className="md:col-span-6">
                  <label className="block text-xs text-muted mb-1">
                    Описание пакета и длительности*
                  </label>
                  <input
                    type="text"
                    required
                    value={vipDurationLabel}
                    onChange={(e) => setVipDurationLabel(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px]"
                  />
                </div>

                <div className="md:col-span-6">
                  <label className="block text-xs text-muted mb-1">
                    Персональный комментарий
                  </label>
                  <input
                    type="text"
                    value={vipComment}
                    onChange={(e) => setVipComment(e.target.value)}
                    className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px]"
                  />
                </div>

                <div className="md:col-span-12 flex items-center justify-between gap-4 pt-2">
                  {vipError ? (
                    <p className="text-xs text-accent">{vipError}</p>
                  ) : (
                    <span className="text-xs text-muted">
                      Ссылка сразу сохраняется в Supabase и готова к отправке в
                      мессенджер.
                    </span>
                  )}
                  <button
                    type="submit"
                    disabled={vipBusy}
                    className="inline-flex items-center gap-1.5 bg-ink text-surface px-5 py-2.5 text-xs font-medium rounded-[2px] hover:bg-accent transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Создать VIP-ссылку</span>
                  </button>
                </div>
              </form>
            </section>

            {/* List of VIP offers */}
            <section className="bg-surface border border-hairline">
              <div className="px-6 py-4 border-b border-hairline flex items-center justify-between">
                <h2 className="font-serif text-2xl font-medium text-ink">
                  Активные персональные предложения
                </h2>
                <span className="text-xs text-muted tabular-nums">
                  Всего: {vipOffers.length}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[820px] text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-hairline bg-subtle/60 text-[11px] uppercase tracking-[0.06em] text-muted">
                      <th className="py-3 px-4 font-medium">Клиент</th>
                      <th className="py-3 px-4 font-medium">Пакет</th>
                      <th className="py-3 px-4 font-medium">Спеццена</th>
                      <th className="py-3 px-4 font-medium">Срок</th>
                      <th className="py-3 px-4 font-medium">Статус</th>
                      <th className="py-3 px-4 font-medium text-right">
                        Ссылка
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {vipOffers.map((offer) => (
                      <tr key={offer.slug} className="hover:bg-canvas/50">
                        <td className="py-3.5 px-4 font-medium text-ink">
                          {offer.clientName}
                          {offer.clientContact && (
                            <span className="block text-xs font-normal text-success">
                              Контакт: {offer.clientContact}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-muted max-w-xs">
                          {offer.durationLabel}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-ink">
                          {formatRub(offer.customPriceRub)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-muted">
                          до {offer.validUntil}
                        </td>
                        <td className="py-3.5 px-4">
                          {offer.status === "accepted" ? (
                            <span className="inline-block bg-success/10 text-success border border-success/30 px-2 py-0.5 text-xs">
                              Подтверждено
                            </span>
                          ) : (
                            <span className="inline-block bg-canvas text-muted border border-hairline px-2 py-0.5 text-xs">
                              Ожидает ответа
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void copyRelativeUrl(
                                  `/offer/${offer.slug}`,
                                  `vip-${offer.slug}`
                                )
                              }
                              className="inline-flex items-center gap-1 border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink hover:border-ink cursor-pointer"
                            >
                              {copiedKey === `vip-${offer.slug}` ? (
                                <>
                                  <Check className="h-3 w-3 text-success" />
                                  <span>Скопировано</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>Копировать</span>
                                </>
                              )}
                            </button>
                            <Link
                              href={`/offer/${offer.slug}`}
                              target="_blank"
                              className="inline-flex items-center gap-1 bg-ink text-surface px-2.5 py-1.5 text-xs rounded-[2px] hover:bg-accent transition-colors"
                            >
                              <span>/offer/{offer.slug}</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Modal for creating /event/[slug] guest invitation page */}
      {eventModalBooking && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setEventModalBooking(null)}
          className="fixed inset-0 z-50 bg-obsidian/80 flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateGuestEvent}
            className="w-full max-w-lg bg-surface border border-hairline p-6 sm:p-8 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-hairline pb-3">
              <h3 className="font-serif text-2xl font-medium text-ink">
                Страница-приглашение для гостей
              </h3>
              <button
                type="button"
                onClick={() => setEventModalBooking(null)}
                className="inline-flex h-8 w-8 items-center justify-center border border-hairline text-ink hover:bg-subtle cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs text-muted mb-1">
                Название мероприятия на приглашении*
              </label>
              <input
                type="text"
                required
                value={eventTitleInput}
                onChange={(e) => setEventTitleInput(e.target.value)}
                className="w-full h-10 px-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px]"
              />
            </div>

            <div>
              <label className="block text-xs text-muted mb-1">
                Комментарий организатора (сбор гостей, кофе-брейк, парковка)
              </label>
              <textarea
                rows={3}
                value={eventNoteInput}
                onChange={(e) => setEventNoteInput(e.target.value)}
                className="w-full p-3 border border-hairline bg-canvas/40 text-sm text-ink rounded-[2px]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEventModalBooking(null)}
                className="px-4 py-2.5 text-xs border border-hairline text-muted hover:text-ink cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={eventBusy}
                className="px-5 py-2.5 text-xs font-medium bg-ink text-surface rounded-[2px] hover:bg-accent transition-colors cursor-pointer disabled:opacity-50"
              >
                {eventBusy ? "Создаём..." : "Опубликовать ссылку /event"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
