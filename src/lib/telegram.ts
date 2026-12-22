import {
  HALLS,
  HallId,
  RENTAL_SETS,
  SetId,
  getAddonOptionsForHall,
} from "@/data/halls";
import {
  cancelBookingWorkflow,
  confirmBookingWorkflow,
  createManualConfirmedBookingWorkflow,
  formatDateRuShort,
} from "@/lib/booking-actions";
import {
  BookingRecord,
  getTelegramConfig,
  listActiveBookingsForDate,
  listManualBlocksForHallDate,
  listPendingBookings,
  listUpcomingConfirmedBookings,
  setSetting,
} from "@/lib/db";
import {
  DaySetSelection,
  decodeBookingAddonsWithMeta,
  formatRub,
  getBookingGroupId,
  getHallById,
  getSetById,
  inferSetLabelsFromBooking,
  setIdsForTimeRange,
  sortSetIds,
} from "@/lib/pricing";

export interface TelegramInlineButton {
  text: string;
  callback_data: string;
}

const CARD_FOOTER_DIVIDER = "\n\n━━━━━━━━━━━━━━\n";
const TELEGRAM_HTTP_TIMEOUT_MS = 8_000;

function nowMoscowLabel(): string {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
}

function todayMoscowIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatDayShortRu(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const wd = new Intl.DateTimeFormat("ru-RU", {
    weekday: "short",
    timeZone: "UTC",
  }).format(dt);
  return `${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")} (${wd})`;
}

function mainMenuKeyboard(): TelegramInlineButton[][] {
  return [
    [
      { text: "📅 Свободные слоты и закрытие", callback_data: "menu:slots" },
      { text: "📆 Сегодня", callback_data: "menu:today" },
    ],
    [
      { text: "📋 Активные брони", callback_data: "menu:active" },
      { text: "⏳ Ожидают решения", callback_data: "menu:pending" },
    ],
  ];
}

async function buildDayGridPayload(date: string): Promise<{
  text: string;
  reply_markup: { inline_keyboard: TelegramInlineButton[][] };
}> {
  const [dayBookings, ...hallManualBlocks] = await Promise.all([
    listActiveBookingsForDate(date),
    ...HALLS.map(async (h) => ({
      hallId: h.id,
      blocks: await listManualBlocksForHallDate(h.id, date),
    })),
  ]);
  const blocksByHall = new Map(
    hallManualBlocks.map((entry) => [entry.hallId, entry.blocks])
  );

  const lines: string[] = [
    `📅 Загрузка залов на ${formatDayShortRu(date)} (${formatDateRuShort(date)}):`,
    "",
  ];

  for (const hall of HALLS) {
    lines.push(`🏛 Зал «${hall.name}»:`);
    for (const setSpec of RENTAL_SETS) {
      const booking = dayBookings.find(
        (b) => b.hallId === hall.id && resolveRowSets(b).includes(setSpec.id)
      );
      const block = (blocksByHall.get(hall.id) ?? []).find(
        (m) => m.startHour < setSpec.endHour && m.endHour > setSpec.startHour
      );

      if (booking) {
        const gid = getBookingGroupId(booking);
        const icon = booking.status === "confirmed" ? "🔴" : "🟡";
        const statusWord =
          booking.status === "confirmed" ? "занят" : "резерв";
        const hasDisplay = decodeBookingAddonsWithMeta(
          booking.addons
        ).addonIds.includes("projector");
        const eqIcon = hasDisplay
          ? hall.id === "maly"
            ? " 🖥"
            : " 📽"
          : "";
        lines.push(
          `  ${icon} ${setSpec.shortLabel} (${setSpec.timeLabel}): ${statusWord} — ${booking.customerName} (${gid})${eqIcon}`
        );
      } else if (block) {
        lines.push(
          `  🔴 ${setSpec.shortLabel} (${setSpec.timeLabel}): закрыт (${block.note || "вручную"})`
        );
      } else {
        lines.push(`  🟢 ${setSpec.shortLabel} (${setSpec.timeLabel}): свободен`);
      }
    }
    lines.push("");
  }

  lines.push("🟢 свободен · 🟡 резерв · 🔴 подтверждён · 📽 проектор / 🖥 монитор");

  const prevDate = shiftIsoDate(date, -1);
  const nextDate = shiftIsoDate(date, 1);

  return {
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [
        [{ text: "🔒 Закрыть свободный слот", callback_data: `pick_hall:${date}` }],
        [
          { text: `◀️ ${formatDayShortRu(prevDate)}`, callback_data: `day_view:${prevDate}` },
          { text: `${formatDayShortRu(nextDate)} ▶️`, callback_data: `day_view:${nextDate}` },
        ],
        [
          { text: "📆 Выбрать другую дату", callback_data: "menu:slots" },
          { text: "🏠 Меню", callback_data: "menu:home" },
        ],
      ],
    },
  };
}

async function handlePendingBookingsCommand(
  botToken: string,
  chatId: string
): Promise<void> {
  const rows = await listPendingBookings(40);
  if (rows.length === 0) {
    await tgApiCall(botToken, "sendMessage", {
      chat_id: chatId,
      text: "✅ Неразобранных заявок в резерве сейчас нет.",
      reply_markup: { inline_keyboard: mainMenuKeyboard() },
    });
    return;
  }

  const grouped = new Map<string, BookingRecord[]>();
  for (const row of rows) {
    const gid = getBookingGroupId(row);
    const list = grouped.get(gid) ?? [];
    list.push(row);
    grouped.set(gid, list);
  }

  const entries = Array.from(grouped.entries()).slice(0, 10);
  await tgApiCall(botToken, "sendMessage", {
    chat_id: chatId,
    text: `⏳ Заявки, ожидающие решения (${entries.length}):`,
  });

  for (const [groupId, groupRows] of entries) {
    const primary = groupRows[0];
    const hall = getHallById(primary.hallId);
    const totalRub = groupRows.reduce((sum, r) => sum + r.totalRub, 0);
    const scheduleLines = groupRows.map((r) => {
      const rMeta = decodeBookingAddonsWithMeta(r.addons);
      const setDesc = inferSetLabelsFromBooking(
        r.startTime,
        r.hours,
        rMeta.poolSetIds
      );
      return `  • ${formatDateRuShort(r.date)}: ${setDesc}`;
    });

    const cardText = [
      `⏳ Заявка ${groupId} — зал «${hall.name}»`,
      ...scheduleLines,
      `Клиент: ${primary.customerName}, ${primary.customerPhone}`,
      `Сумма: ${formatRub(totalRub)}`,
    ].join("\n");

    await tgApiCall(botToken, "sendMessage", {
      chat_id: chatId,
      text: cardText,
      reply_markup: {
        inline_keyboard: [
          [
            { text: "✅ Подтвердить", callback_data: `confirm:${groupId}` },
            { text: "❌ Отклонить", callback_data: `reject:${groupId}` },
          ],
          [
            {
              text: `📅 Сетка на ${formatDateRuShort(primary.date)}`,
              callback_data: `day_view:${primary.date}`,
            },
          ],
        ],
      },
    });
  }
}

function formatTelegramActor(from?: {
  username?: string;
  first_name?: string;
  last_name?: string;
}): string {
  const fullName = [from?.first_name, from?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();
  const uname = from?.username ? `@${from.username}` : "";
  if (fullName && uname) return `${fullName} (${uname})`;
  if (uname) return uname;
  if (fullName) return fullName;
  return "менеджер";
}

function stripCardFooter(rawText: string): string {
  let clean = rawText;
  const dividerIdx = clean.indexOf(CARD_FOOTER_DIVIDER);
  if (dividerIdx !== -1) {
    clean = clean.slice(0, dividerIdx);
  }
  // Обратная совместимость со старыми сообщениями до обновления
  clean = clean.replace(/\n\n(?:✅|❌) СТАТУС:[\s\S]*$/u, "");
  return clean.trimEnd();
}

function adjacentSetsFor(setId: SetId): SetId[] {
  if (setId === "morning") return ["day"];
  if (setId === "day") return ["morning", "evening"];
  return ["day"];
}

function resolveRowSets(b: BookingRecord): SetId[] {
  const meta = decodeBookingAddonsWithMeta(b.addons);
  if (meta.poolSetIds.length > 0) return sortSetIds(meta.poolSetIds);
  return sortSetIds(setIdsForTimeRange(b.startTime, b.hours));
}

/**
 * Формирует компактную сводку из БД для входящей карточки заявки в Telegram:
 * - какие другие залы уже заняты на ту же дату и сет (контроль парковки и загрузки этажа);
 * - предупреждение, если проектор уже заказан в другом зале на этот сет;
 * - предупреждение, если в этом же зале вплотную занят соседний сет.
 */
export async function buildVenueCrossBookingDigest(input: {
  bookingGroupId: string;
  hallId: HallId;
  daySelections: DaySetSelection[];
}): Promise<string> {
  const hall = getHallById(input.hallId);
  const lines: string[] = [];

  for (const day of input.daySelections) {
    const dateRu = formatDateRuShort(day.date);
    const [dayBookings, ...hallManualBlocks] = await Promise.all([
      listActiveBookingsForDate(day.date),
      ...HALLS.map(async (h) => ({
        hallId: h.id,
        blocks: await listManualBlocksForHallDate(h.id, day.date),
      })),
    ]);

    const otherBookings = dayBookings.filter(
      (b) =>
        getBookingGroupId(b) !== input.bookingGroupId &&
        b.id !== input.bookingGroupId
    );
    const blocksByHall = new Map(
      hallManualBlocks.map((entry) => [entry.hallId, entry.blocks])
    );

    const dayNotes: string[] = [];

    // 1. Занятость других залов и конфликт проектора по каждому выбранному сету
    for (const setId of day.setIds) {
      const setSpec = getSetById(setId);
      const occupiedOtherHalls: string[] = [];
      const projectorConflicts: string[] = [];

      for (const otherHall of HALLS) {
        if (otherHall.id === input.hallId) continue;

        const matchingBookings = otherBookings.filter(
          (b) => b.hallId === otherHall.id && resolveRowSets(b).includes(setId)
        );
        const matchingBlocks = (blocksByHall.get(otherHall.id) ?? []).filter(
          (m) => m.startHour < setSpec.endHour && m.endHour > setSpec.startHour
        );

        if (matchingBookings.length > 0) {
          const primary = matchingBookings[0];
          const gid = getBookingGroupId(primary);
          const statusTag =
            primary.status === "confirmed" ? "подтв." : "резерв";
          occupiedOtherHalls.push(`«${otherHall.name}» (${gid}, ${statusTag})`);

          // «Малый зал» оснащён собственным монитором 46" и не участвует в накладках по проектору
          if (input.hallId !== "maly" && otherHall.id !== "maly") {
            for (const mb of matchingBookings) {
              const meta = decodeBookingAddonsWithMeta(mb.addons);
              if (meta.addonIds.includes("projector")) {
                projectorConflicts.push(
                  `«${otherHall.name}» (${getBookingGroupId(mb)})`
                );
              }
            }
          }
        } else if (matchingBlocks.length > 0) {
          occupiedOtherHalls.push(`«${otherHall.name}» (закрыт вручную)`);
        }
      }

      if (occupiedOtherHalls.length > 0) {
        dayNotes.push(
          `  • Другие залы (${setSpec.shortLabel}): ${occupiedOtherHalls.join(", ")}`
        );
      } else {
        dayNotes.push(
          `  • Другие залы (${setSpec.shortLabel}): свободны`
        );
      }

      if (projectorConflicts.length > 0) {
        dayNotes.push(
          `  • ⚠️ Проектор на сет ${setSpec.shortLabel} уже заказан в зале ${projectorConflicts.join(", ")}`
        );
      }
    }

    // 2. Вплотную занятый соседний сет в этом же зале
    const candidateAdjSets = Array.from(
      new Set(day.setIds.flatMap(adjacentSetsFor))
    ).filter((adjId) => !day.setIds.includes(adjId));

    for (const adjId of sortSetIds(candidateAdjSets)) {
      const adjSpec = getSetById(adjId);
      const sameHallBooking = otherBookings.find(
        (b) => b.hallId === input.hallId && resolveRowSets(b).includes(adjId)
      );
      const sameHallBlock = (blocksByHall.get(input.hallId) ?? []).find(
        (m) => m.startHour < adjSpec.endHour && m.endHour > adjSpec.startHour
      );

      if (sameHallBooking) {
        const gid = getBookingGroupId(sameHallBooking);
        const statusTag =
          sameHallBooking.status === "confirmed" ? "подтв." : "резерв";
        dayNotes.push(
          `  • ⚠️ В зале «${hall.name}» вплотную занят соседний сет ${adjSpec.shortLabel} (${adjSpec.timeLabel}, ${gid}, ${statusTag})`
        );
      } else if (sameHallBlock) {
        dayNotes.push(
          `  • ⚠️ В зале «${hall.name}» вплотную закрыт соседний сет ${adjSpec.shortLabel} (${adjSpec.timeLabel})`
        );
      }
    }

    lines.push(`📋 Сводка площадки на ${dateRu}:`, ...dayNotes);
  }

  return lines.join("\n");
}

async function tgApiCall(
  botToken: string,
  method: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/${method}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        cache: "no-store",
        signal: AbortSignal.timeout(TELEGRAM_HTTP_TIMEOUT_MS),
      }
    );
    return (await res.json().catch(() => ({ ok: false }))) as {
      ok: boolean;
      result?: unknown;
      description?: string;
    };
  } catch (err) {
    console.error(`[Telegram:${method}:NetworkError]`, err);
    return { ok: false };
  }
}

/**
 * Проверяет, имеет ли пользователь право управлять бронями в боте:
 * - если бот ещё не привязан — разрешено;
 * - если сообщение пришло прямо из привязанного чата (личка или рабочая группа) — разрешено;
 * - если привязана рабочая группа (-100...), а владелец/менеджер пишет боту в личку —
 *   проверяем членство пользователя в рабочей группе через getChatMember.
 */
async function isAuthorizedTelegramContext(
  botToken: string,
  configuredChatId: string | null,
  incomingChatId: string,
  fromUserId?: number | string
): Promise<boolean> {
  if (!configuredChatId) return false;
  if (String(incomingChatId) === String(configuredChatId)) return true;
  if (!fromUserId) return false;

  if (!configuredChatId.startsWith("-")) {
    return String(fromUserId) === String(configuredChatId);
  }

  const memberRes = await tgApiCall(botToken, "getChatMember", {
    chat_id: configuredChatId,
    user_id: fromUserId,
  });
  const status = (memberRes.result as { status?: string } | undefined)?.status;
  return (
    status === "creator" || status === "administrator" || status === "member"
  );
}

/**
 * Безопасно читает последние сообщения бота через getUpdates.
 */
export async function autoDiscoverTelegramChatId(
  botToken: string,
  options?: { keepWebhookDeleted?: boolean }
): Promise<
  | { ok: true; chatId: string; chatTitle: string }
  | { ok: false; error: string }
> {
  try {
    let previousWebhookUrl = "";

    const whInfoRes = await fetch(
      `https://api.telegram.org/bot${botToken}/getWebhookInfo`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(TELEGRAM_HTTP_TIMEOUT_MS),
      }
    );
    const whInfo = await whInfoRes.json();
    if (!whInfo.ok) {
      return {
        ok: false,
        error: whInfo.description || "Неверный токен бота",
      };
    }

    if (whInfo.result?.url) {
      previousWebhookUrl = String(whInfo.result.url);
      await fetch(`https://api.telegram.org/bot${botToken}/deleteWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drop_pending_updates: false }),
        signal: AbortSignal.timeout(TELEGRAM_HTTP_TIMEOUT_MS),
      });
    }

    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/getUpdates?limit=20`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(TELEGRAM_HTTP_TIMEOUT_MS),
      }
    );
    const json = await res.json();

    if (previousWebhookUrl && !options?.keepWebhookDeleted) {
      await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: previousWebhookUrl }),
        signal: AbortSignal.timeout(TELEGRAM_HTTP_TIMEOUT_MS),
      }).catch(() => {});
    }

    if (!json.ok || !Array.isArray(json.result)) {
      return {
        ok: false,
        error: json.description || "Не удалось прочитать обновления Telegram",
      };
    }

    for (let i = json.result.length - 1; i >= 0; i--) {
      const item = json.result[i];
      const msg =
        item.message ||
        item.edited_message ||
        item.channel_post ||
        item.my_chat_member ||
        item.callback_query?.message;
      if (msg?.chat?.id) {
        const chatId = String(msg.chat.id);
        const chatTitle =
          msg.chat.title ||
          msg.chat.username ||
          msg.chat.first_name ||
          "Чат администратора";
        return { ok: true, chatId, chatTitle };
      }
    }

    return {
      ok: false,
      error:
        "В очереди бота пока нет сообщений. Откройте бота или добавьте его в группу, отправьте /start и нажмите кнопку ещё раз.",
    };
  } catch {
    return {
      ok: false,
      error: "Сетевая ошибка при обращении к api.telegram.org",
    };
  }
}

async function handleActiveBookingsCommand(
  botToken: string,
  chatId: string
): Promise<void> {
  const today = todayMoscowIso();
  const rows = await listUpcomingConfirmedBookings(today, 80);

  if (rows.length === 0) {
    await tgApiCall(botToken, "sendMessage", {
      chat_id: chatId,
      text: "📭 Ближайших подтверждённых броней сейчас нет.",
    });
    return;
  }

  // Склеиваем многопульные заявки по groupId в единую карточку
  const grouped = new Map<string, BookingRecord[]>();
  for (const row of rows) {
    const gid = getBookingGroupId(row);
    const list = grouped.get(gid) ?? [];
    list.push(row);
    grouped.set(gid, list);
  }

  const entries = Array.from(grouped.entries()).slice(0, 15);

  await tgApiCall(botToken, "sendMessage", {
    chat_id: chatId,
    text: `📅 Ближайшие подтверждённые брони (${entries.length}${
      grouped.size > entries.length ? ` из ${grouped.size}` : ""
    }):`,
  });

  for (const [groupId, groupRows] of entries) {
    const primary = groupRows[0];
    const hall = getHallById(primary.hallId);
    const totalRub = groupRows.reduce((sum, r) => sum + r.totalRub, 0);
    const meta = decodeBookingAddonsWithMeta(primary.addons);
    const addonTitles = getAddonOptionsForHall(primary.hallId)
      .filter((a) => meta.addonIds.includes(a.id))
      .map((a) => a.title);

    const scheduleLines = groupRows.map((r) => {
      const rMeta = decodeBookingAddonsWithMeta(r.addons);
      const setDesc = inferSetLabelsFromBooking(
        r.startTime,
        r.hours,
        rMeta.poolSetIds
      );
      return `  • ${formatDateRuShort(r.date)}: ${setDesc}`;
    });

    const cardText = [
      `🏛 Бронь ${groupId} — зал «${hall.name}»`,
      ...scheduleLines,
      `Клиент: ${primary.customerName}${
        primary.companyName ? ` (${primary.companyName})` : ""
      }`,
      `Телефон: ${primary.customerPhone}`,
      addonTitles.length > 0 ? `Допы: ${addonTitles.join(", ")}` : null,
      meta.setupNote ? `ТЗ: ${meta.setupNote}` : null,
      `Сумма: ${formatRub(totalRub)}`,
      primary.confirmedBy ? `Подтвердил: ${primary.confirmedBy}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    await tgApiCall(botToken, "sendMessage", {
      chat_id: chatId,
      text: cardText,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "🗑 Отменить бронь",
              callback_data: `ask_cancel:${groupId}`,
            },
          ],
        ],
      },
    });
  }
}

/**
 * Единый обработчик входящих событий Telegram (личка + рабочая группа).
 * Поддерживает:
 *  - /start, /id, /status, /bind
 *  - /active — список ближайших подтверждённых будущих броней с кнопкой отмены под каждой
 *  - inline-кнопки: confirm, reject/cancel, ask_cancel (шаг 1), do_cancel (шаг 2), keep
 */
export async function processTelegramUpdate(
  update: Record<string, unknown>,
  explicitToken?: string
): Promise<void> {
  const cfg = await getTelegramConfig();
  const botToken = explicitToken || cfg.botToken;
  if (!botToken) return;

  // 1. Входящие текстовые команды (в личке или в общей группе)
  const message = update.message as
    | {
        from?: {
          id?: number | string;
          first_name?: string;
          last_name?: string;
          username?: string;
        };
        chat?: {
          id?: number | string;
          type?: string;
          first_name?: string;
          username?: string;
          title?: string;
        };
        text?: string;
      }
    | undefined;

  if (message?.chat?.id) {
    const chatId = String(message.chat.id);
    const text = String(message.text ?? "").trim();
    const cmdMatch = text.match(/^\/([a-zA-Z0-9_]+)(?:@\S+)?(?:\s|$)/);
    if (!cmdMatch) return;
    const cmd = cmdMatch[1].toLowerCase();

    const authorized = await isAuthorizedTelegramContext(
      botToken,
      cfg.chatId,
      chatId,
      message.from?.id
    );

    if (cmd === "bind") {
      if (!authorized) {
        await tgApiCall(botToken, "sendMessage", {
          chat_id: chatId,
          text: "⛔ Перепривязка чата доступна только владельцу или участникам текущей рабочей группы (либо через /admin).",
        });
        return;
      }
      await setSetting("telegram_chat_id", chatId).catch(() => {});
      await tgApiCall(botToken, "sendMessage", {
        chat_id: chatId,
        text: `✅ Этот чат (ID: ${chatId}) назначен основным для уведомлений о заявках площадки «Площадка».`,
      });
      return;
    }

    if (cmd === "start" || cmd === "id" || cmd === "status" || cmd === "menu") {
      // Автопривязка только если чат ещё не настроен — чтобы личный /start менеджера не перехватывал уведомления у общей группы
      let activeMainChat = cfg.chatId;
      if (!activeMainChat) {
        await setSetting("telegram_chat_id", chatId).catch(() => {});
        activeMainChat = chatId;
      }

      const isMainChat = String(activeMainChat) === chatId;
      const greeting = [
        `🏛 Управление площадкой «Площадка»`,
        ``,
        `ID чата: ${chatId}`,
        isMainChat
          ? `Статус: этот чат получает входящие заявки с сайта.`
          : `Основной чат уведомлений: ${activeMainChat} (для переключения сюда — /bind).`,
        ``,
        `Команды: /menu · /slots · /today · /active · /pending · /bind`,
      ].join("\n");

      await tgApiCall(botToken, "sendMessage", {
        chat_id: chatId,
        text: greeting,
        reply_markup: { inline_keyboard: mainMenuKeyboard() },
      });
      return;
    }

    if (cmd === "slots") {
      if (!authorized) {
        await tgApiCall(botToken, "sendMessage", {
          chat_id: chatId,
          text: "⛔ Нет доступа к расписанию площадки.",
        });
        return;
      }
      const today = todayMoscowIso();
      const dateButtons: TelegramInlineButton[][] = [];
      for (let i = 0; i < 6; i += 2) {
        const d1 = shiftIsoDate(today, i);
        const d2 = shiftIsoDate(today, i + 1);
        dateButtons.push([
          {
            text: i === 0 ? `Сегодня · ${formatDayShortRu(d1)}` : formatDayShortRu(d1),
            callback_data: `day_view:${d1}`,
          },
          {
            text: i === 0 ? `Завтра · ${formatDayShortRu(d2)}` : formatDayShortRu(d2),
            callback_data: `day_view:${d2}`,
          },
        ]);
      }
      dateButtons.push([{ text: "🏠 Главное меню", callback_data: "menu:home" }]);
      await tgApiCall(botToken, "sendMessage", {
        chat_id: chatId,
        text: "📅 Выберите дату, чтобы посмотреть загрузку залов или закрыть слот:",
        reply_markup: { inline_keyboard: dateButtons },
      });
      return;
    }

    if (cmd === "today") {
      if (!authorized) {
        await tgApiCall(botToken, "sendMessage", {
          chat_id: chatId,
          text: "⛔ Нет доступа к расписанию площадки.",
        });
        return;
      }
      const grid = await buildDayGridPayload(todayMoscowIso());
      await tgApiCall(botToken, "sendMessage", {
        chat_id: chatId,
        text: grid.text,
        reply_markup: grid.reply_markup,
      });
      return;
    }

    if (cmd === "pending") {
      if (!authorized) {
        await tgApiCall(botToken, "sendMessage", {
          chat_id: chatId,
          text: "⛔ Нет доступа к списку заявок.",
        });
        return;
      }
      await handlePendingBookingsCommand(botToken, chatId);
      return;
    }

    if (cmd === "active") {
      if (!authorized) {
        await tgApiCall(botToken, "sendMessage", {
          chat_id: chatId,
          text: "⛔ Нет доступа к списку броней площадки.",
        });
        return;
      }
      await handleActiveBookingsCommand(botToken, chatId);
      return;
    }

    return;
  }

  // 2. Нажатия inline-кнопок под карточками заявок и в списке /active
  const callbackQuery = update.callback_query as
    | {
        id: string;
        data?: string;
        from?: {
          id?: number | string;
          username?: string;
          first_name?: string;
          last_name?: string;
        };
        message?: {
          text?: string;
          message_id?: number;
          chat?: { id?: number | string };
        };
      }
    | undefined;

  if (!callbackQuery?.data) return;

  const colonIdx = callbackQuery.data.indexOf(":");
  if (colonIdx === -1) return;
  const action = callbackQuery.data.slice(0, colonIdx);
  const bookingId = callbackQuery.data.slice(colonIdx + 1).trim();
  if (!bookingId) return;

  const msgChatId = callbackQuery.message?.chat?.id
    ? String(callbackQuery.message.chat.id)
    : "";
  const msgId = callbackQuery.message?.message_id;
  const actor = formatTelegramActor(callbackQuery.from);

  const authorized = await isAuthorizedTelegramContext(
    botToken,
    cfg.chatId,
    msgChatId,
    callbackQuery.from?.id
  );
  if (!authorized) {
    await tgApiCall(botToken, "answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
      text: "⛔ У вас нет прав для управления бронями.",
      show_alert: true,
    });
    return;
  }

  // Навигация по меню и быстрое управление слотами из Telegram
  if (action === "menu") {
    await tgApiCall(botToken, "answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
    });
    if (bookingId === "home" && msgChatId) {
      await tgApiCall(botToken, "sendMessage", {
        chat_id: msgChatId,
        text: "🏛 Панель управления слотами «Площадка»:",
        reply_markup: { inline_keyboard: mainMenuKeyboard() },
      });
    } else if (bookingId === "slots" && msgChatId) {
      const today = todayMoscowIso();
      const dateButtons: TelegramInlineButton[][] = [];
      for (let i = 0; i < 6; i += 2) {
        const d1 = shiftIsoDate(today, i);
        const d2 = shiftIsoDate(today, i + 1);
        dateButtons.push([
          {
            text: i === 0 ? `Сегодня · ${formatDayShortRu(d1)}` : formatDayShortRu(d1),
            callback_data: `day_view:${d1}`,
          },
          {
            text: i === 0 ? `Завтра · ${formatDayShortRu(d2)}` : formatDayShortRu(d2),
            callback_data: `day_view:${d2}`,
          },
        ]);
      }
      dateButtons.push([{ text: "🏠 Меню", callback_data: "menu:home" }]);
      await tgApiCall(botToken, "sendMessage", {
        chat_id: msgChatId,
        text: "📅 Выберите дату для просмотра сетки залов или закрытия слота:",
        reply_markup: { inline_keyboard: dateButtons },
      });
    } else if (bookingId === "today" && msgChatId) {
      const grid = await buildDayGridPayload(todayMoscowIso());
      await tgApiCall(botToken, "sendMessage", {
        chat_id: msgChatId,
        text: grid.text,
        reply_markup: grid.reply_markup,
      });
    } else if (bookingId === "active" && msgChatId) {
      await handleActiveBookingsCommand(botToken, msgChatId);
    } else if (bookingId === "pending" && msgChatId) {
      await handlePendingBookingsCommand(botToken, msgChatId);
    }
    return;
  }

  if (action === "day_view" && /^\d{4}-\d{2}-\d{2}$/.test(bookingId)) {
    await tgApiCall(botToken, "answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
    });
    if (msgChatId) {
      const grid = await buildDayGridPayload(bookingId);
      await tgApiCall(botToken, "sendMessage", {
        chat_id: msgChatId,
        text: grid.text,
        reply_markup: grid.reply_markup,
      });
    }
    return;
  }

  if (action === "pick_hall" && /^\d{4}-\d{2}-\d{2}$/.test(bookingId)) {
    await tgApiCall(botToken, "answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
    });
    if (msgChatId && msgId) {
      await tgApiCall(botToken, "editMessageText", {
        chat_id: msgChatId,
        message_id: msgId,
        text: `🔒 Закрыть слот на ${formatDayShortRu(bookingId)} — выберите зал:`,
        reply_markup: {
          inline_keyboard: [
            ...HALLS.map((h) => [
              {
                text: `🏛 Зал «${h.name}»`,
                callback_data: `pick_set:${bookingId}:${h.id}`,
              },
            ]),
            [{ text: "↩️ Назад к сетке дня", callback_data: `day_view:${bookingId}` }],
          ],
        },
      });
    }
    return;
  }

  if (action === "pick_set") {
    const [dateStr, hallIdRaw] = bookingId.split(":");
    const hallId = hallIdRaw as HallId;
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(dateStr || "") ||
      !HALLS.some((h) => h.id === hallId)
    ) {
      return;
    }
    await tgApiCall(botToken, "answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
    });
    const hall = getHallById(hallId);
    const [dayBookings, blocks] = await Promise.all([
      listActiveBookingsForDate(dateStr),
      listManualBlocksForHallDate(hallId, dateStr),
    ]);
    const freeSets = RENTAL_SETS.filter((s) => {
      const hasBooking = dayBookings.some(
        (b) => b.hallId === hallId && resolveRowSets(b).includes(s.id)
      );
      const hasBlock = blocks.some(
        (m) => m.startHour < s.endHour && m.endHour > s.startHour
      );
      return !hasBooking && !hasBlock;
    });

    const buttons: TelegramInlineButton[][] = freeSets.map((s) => [
      {
        text: `🔒 ${s.shortLabel} (${s.timeLabel})`,
        callback_data: `close_set:${dateStr}:${hallId}:${s.id}`,
      },
    ]);
    if (freeSets.length === 3) {
      buttons.push([
        {
          text: "🔒 Весь день (все 3 сета · 09:00–23:00)",
          callback_data: `close_set:${dateStr}:${hallId}:all`,
        },
      ]);
    }
    buttons.push([
      { text: "↩️ Выбрать другой зал", callback_data: `pick_hall:${dateStr}` },
    ]);

    if (msgChatId && msgId) {
      await tgApiCall(botToken, "editMessageText", {
        chat_id: msgChatId,
        message_id: msgId,
        text:
          freeSets.length > 0
            ? `🔒 Зал «${hall.name}» на ${formatDayShortRu(dateStr)} — выберите свободный сет для закрытия:`
            : `🔴 В зале «${hall.name}» на ${formatDayShortRu(dateStr)} все сеты уже заняты.`,
        reply_markup: { inline_keyboard: buttons },
      });
    }
    return;
  }

  if (action === "close_set") {
    const [dateStr, hallIdRaw, setChoice] = bookingId.split(":");
    const hallId = hallIdRaw as HallId;
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(dateStr || "") ||
      !HALLS.some((h) => h.id === hallId)
    ) {
      return;
    }
    const targetSets: SetId[] =
      setChoice === "all"
        ? ["morning", "day", "evening"]
        : RENTAL_SETS.some((s) => s.id === setChoice)
          ? [setChoice as SetId]
          : [];
    if (targetSets.length === 0) return;

    const res = await createManualConfirmedBookingWorkflow(
      {
        hallId,
        date: dateStr,
        setIds: targetSets,
        customerName: "Бронь (Telegram)",
        customerPhone: "Через Telegram",
        note: `Закрыто в Telegram (${actor})`,
      },
      actor
    );

    if (!res.ok) {
      await tgApiCall(botToken, "answerCallbackQuery", {
        callback_query_id: callbackQuery.id,
        text: res.userMessage.slice(0, 195),
        show_alert: true,
      });
      return;
    }

    await tgApiCall(botToken, "answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
      text: "✅ Слот закрыт",
    });

    if (msgChatId && msgId) {
      const hall = getHallById(hallId);
      const setsLabel = targetSets
        .map((id) => {
          const s = getSetById(id);
          return `${s.shortLabel} (${s.timeLabel})`;
        })
        .join(" + ");
      const text = [
        `🔒 Слот закрыт вручную — ${res.groupId}`,
        `Зал: «${hall.name}»`,
        `Дата и сет: ${formatDayShortRu(dateStr)} · ${setsLabel}`,
        `Закрыл: ${actor} · ${nowMoscowLabel()}`,
        res.calendarWarning
          ? `⚠️ Google Календарь: ${res.calendarWarning}`
          : `📅 Событие добавлено в Google Календарь`,
      ].join("\n");

      await tgApiCall(botToken, "editMessageText", {
        chat_id: msgChatId,
        message_id: msgId,
        text,
        reply_markup: {
          inline_keyboard: [
            ...(res.groupId
              ? [
                  [
                    {
                      text: "🗑 Отменить бронь",
                      callback_data: `ask_cancel:${res.groupId}`,
                    },
                  ],
                ]
              : []),
            [{ text: "📅 Сетка дня", callback_data: `day_view:${dateStr}` }],
          ],
        },
      });
    }
    return;
  }

  // Шаг 1 отмены подтверждённой брони: запрос подтверждения в 2 клика
  if (action === "ask_cancel") {
    await tgApiCall(botToken, "answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
      text: "Подтвердите отмену брони",
    });
    if (msgChatId && msgId) {
      await tgApiCall(botToken, "editMessageReplyMarkup", {
        chat_id: msgChatId,
        message_id: msgId,
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "⚠️ Точно отменить?",
                callback_data: `do_cancel:${bookingId}`,
              },
              {
                text: "↩️ Нет, оставить",
                callback_data: `keep:${bookingId}`,
              },
            ],
          ],
        },
      });
    }
    return;
  }

  // Возврат из 2-кликового подтверждения без отмены
  if (action === "keep") {
    await tgApiCall(botToken, "answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
      text: "Бронь оставлена в силе",
    });
    if (msgChatId && msgId) {
      await tgApiCall(botToken, "editMessageReplyMarkup", {
        chat_id: msgChatId,
        message_id: msgId,
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "🗑 Отменить бронь",
                callback_data: `ask_cancel:${bookingId}`,
              },
            ],
          ],
        },
      });
    }
    return;
  }

  // Подтверждение заявки (атомарно все сеты + Google Календарь + идемпотентность)
  if (action === "confirm") {
    const res = await confirmBookingWorkflow(bookingId, actor);
    const resolvedId = res.groupId || bookingId;

    if (!res.ok) {
      await tgApiCall(botToken, "answerCallbackQuery", {
        callback_query_id: callbackQuery.id,
        text: res.userMessage.slice(0, 195),
        show_alert: true,
      });

      if (res.conflict && msgChatId && msgId) {
        const baseText = stripCardFooter(callbackQuery.message?.text ?? "");
        const conflictFooter = [
          `⛔ ${res.userMessage}`,
          `Проверил: ${actor} · ${nowMoscowLabel()}`,
        ].join("\n");

        await tgApiCall(botToken, "editMessageText", {
          chat_id: msgChatId,
          message_id: msgId,
          text: `${baseText}${CARD_FOOTER_DIVIDER}${conflictFooter}`,
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: "🔄 Повторить подтверждение",
                  callback_data: `confirm:${resolvedId}`,
                },
                {
                  text: "❌ Отклонить",
                  callback_data: `reject:${resolvedId}`,
                },
              ],
            ],
          },
        });
      }
      return;
    }

    // Идемпотентность: повторный клик по уже подтверждённой заявке просто игнорируем без дублей
    if (res.alreadyConfirmed) {
      await tgApiCall(botToken, "answerCallbackQuery", {
        callback_query_id: callbackQuery.id,
        text: "Заявка уже подтверждена",
      });
      if (msgChatId && msgId) {
        await tgApiCall(botToken, "editMessageReplyMarkup", {
          chat_id: msgChatId,
          message_id: msgId,
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: "🗑 Отменить бронь",
                  callback_data: `ask_cancel:${resolvedId}`,
                },
              ],
            ],
          },
        });
      }
      return;
    }

    await tgApiCall(botToken, "answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
      text: res.calendarWarning
        ? "Подтверждено в БД (календарь не обновился)"
        : "✅ Слот подтверждён и добавлен в календарь",
    });

    if (msgChatId && msgId) {
      const baseText = stripCardFooter(callbackQuery.message?.text ?? "");
      const footerLines = [
        `✅ ПОДТВЕРЖДЕНО — ${actor} · ${nowMoscowLabel()}`,
        res.calendarWarning
          ? `⚠️ Google Календарь: ${res.calendarWarning}`
          : `📅 Синхронизировано с Google Календарём`,
      ];

      await tgApiCall(botToken, "editMessageText", {
        chat_id: msgChatId,
        message_id: msgId,
        text: `${baseText}${CARD_FOOTER_DIVIDER}${footerLines.join("\n")}`,
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "🗑 Отменить бронь",
                callback_data: `ask_cancel:${resolvedId}`,
              },
            ],
          ],
        },
      });
    }
    return;
  }

  // Отклонение новой заявки (reject / старый cancel) или шаг 2 отмены подтверждённой брони (do_cancel)
  if (action === "do_cancel" || action === "reject" || action === "cancel") {
    const res = await cancelBookingWorkflow(bookingId, actor);

    if (!res.ok) {
      await tgApiCall(botToken, "answerCallbackQuery", {
        callback_query_id: callbackQuery.id,
        text: res.userMessage.slice(0, 195),
        show_alert: true,
      });
      return;
    }

    await tgApiCall(botToken, "answerCallbackQuery", {
      callback_query_id: callbackQuery.id,
      text:
        action === "do_cancel" || res.wasConfirmed
          ? "Бронь отменена, слот открыт на сайте"
          : "Заявка отклонена, слот освобождён",
    });

    if (msgChatId && msgId) {
      const baseText = stripCardFooter(callbackQuery.message?.text ?? "");
      const wasConfirmedCancel = action === "do_cancel" || res.wasConfirmed;
      const footerLines = wasConfirmedCancel
        ? [
            `❌ БРОНЬ ОТМЕНЕНА — ${actor} · ${nowMoscowLabel()}`,
            res.calendarWarning
              ? `⚠️ ${res.calendarWarning}`
              : `🔓 Слот открыт на сайте · удалено из Google Календаря`,
          ]
        : [
            `❌ ЗАЯВКА ОТКЛОНЕНА — ${actor} · ${nowMoscowLabel()}`,
            `🔓 Слот открыт на сайте`,
          ];

      await tgApiCall(botToken, "editMessageText", {
        chat_id: msgChatId,
        message_id: msgId,
        text: `${baseText}${CARD_FOOTER_DIVIDER}${footerLines.join("\n")}`,
        reply_markup: { inline_keyboard: [] },
      });
    }
  }
}

export async function sendTelegramMessage(
  text: string,
  inlineButtons?: TelegramInlineButton[][]
): Promise<boolean> {
  const cfg = await getTelegramConfig();
  const { botToken } = cfg;
  let { chatId } = cfg;
  if (!botToken) return false;

  if (!chatId) {
    const discovered = await autoDiscoverTelegramChatId(botToken);
    if (discovered.ok) {
      chatId = discovered.chatId;
      await setSetting("telegram_chat_id", chatId).catch(() => {});
    }
  }

  if (!chatId) return false;

  try {
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text,
    };
    if (inlineButtons && inlineButtons.length > 0) {
      payload.reply_markup = { inline_keyboard: inlineButtons };
    }

    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TELEGRAM_HTTP_TIMEOUT_MS),
      }
    );
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      console.error("[TelegramSendError]", res.status, errBody);
    }
    return res.ok;
  } catch (err) {
    console.error("[TelegramNetworkError]", err);
    return false;
  }
}
