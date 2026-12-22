import { z } from "zod";
import { HALLS, HallId, SeatingFormat, SetId } from "@/data/halls";
import { normalizeInn, validateRussianInnChecksum } from "@/lib/inn";

export const VALID_HALL_IDS = [
  "alpha",
  "beta",
  "maly",
] as const satisfies readonly HallId[];
export const VALID_SET_IDS = [
  "morning",
  "day",
  "evening",
] as const satisfies readonly SetId[];
export const VALID_SEATING_INPUTS = [
  "theater",
  "negotiations",
  "buffet",
  "groups",
  "roundtable",
  "classroom",
  "free",
] as const;

/**
 * Возвращает текущую календарную дату в таймзоне площадки Europe/Moscow в формате YYYY-MM-DD.
 */
export function todayMoscowIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isNotPastMoscowDate(
  isoDate: string,
  now: Date = new Date()
): boolean {
  return isoDate >= todayMoscowIso(now);
}

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(
    /^\d{4}-\d{2}-\d{2}$/,
    "Некорректный формат даты (ожидается ГГГГ-ММ-ДД)"
  )
  .refine((val) => {
    const [y, m, d] = val.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }, "Указана несуществующая календарная дата");

export const DaySetSelectionSchema = z.object({
  date: IsoDateSchema,
  setIds: z.array(z.enum(VALID_SET_IDS)).min(1).max(3),
});

export function normalizeSeatingInput(raw: string | undefined): SeatingFormat {
  if (
    raw === "theater" ||
    raw === "negotiations" ||
    raw === "buffet" ||
    raw === "groups"
  ) {
    return raw;
  }
  if (raw === "classroom") return "groups";
  if (raw === "free") return "buffet";
  return "negotiations";
}

export const BookingRequestSchema = z
  .object({
    hallId: z.enum(VALID_HALL_IDS, {
      error: "Некорректный зал",
    }),
    daySelections: z.array(DaySetSelectionSchema).max(14).optional(),
    date: IsoDateSchema.optional(),
    sets: z.array(z.enum(VALID_SET_IDS)).max(3).optional(),
    guests: z.coerce.number().int().min(1).max(60).default(18),
    seating: z.enum(VALID_SEATING_INPUTS).optional().default("negotiations"),
    addons: z.array(z.string().trim().max(64)).max(20).optional().default([]),
    setupNote: z.string().trim().max(400).optional(),
    requestIndividualTerms: z.boolean().optional().default(false),
    printItems: z
      .array(z.string().trim().max(64))
      .max(20)
      .optional()
      .default([]),
    payerType: z.enum(["individual", "company"]).default("individual"),
    inn: z.string().trim().max(32).optional(),
    companyName: z.string().trim().max(200).optional(),
    name: z
      .string({ error: "Укажите ваше имя" })
      .trim()
      .min(2, "Укажите ваше имя")
      .max(120, "Имя слишком длинное"),
    phone: z
      .string({ error: "Укажите корректный номер телефона" })
      .trim()
      .max(40)
      .refine((v) => v.replace(/\D/g, "").length >= 10, {
        message: "Укажите корректный номер телефона",
      }),
    contactMethod: z
      .enum(["telegram", "whatsapp", "call"])
      .optional()
      .default("telegram"),
    website: z.string().max(200).optional(),
  })
  .superRefine((val, ctx) => {
    const hall = HALLS.find((h) => h.id === val.hallId);
    if (hall && val.guests > hall.maxCapacity) {
      ctx.addIssue({
        code: "custom",
        path: ["guests"],
        message: `Зал «${hall.name}» вмещает не более ${hall.maxCapacity} гостей`,
      });
    }

    if (val.payerType === "company") {
      const innDigits = normalizeInn(val.inn ?? "");
      if (innDigits.length !== 10 && innDigits.length !== 12) {
        ctx.addIssue({
          code: "custom",
          path: ["inn"],
          message: "ИНН должен содержать 10 или 12 цифр",
        });
      } else if (!validateRussianInnChecksum(innDigits)) {
        ctx.addIssue({
          code: "custom",
          path: ["inn"],
          message: "Проверьте контрольные цифры ИНН — в номере есть опечатка",
        });
      }
    }
  });

export const ProposalRequestSchema = z.object({
  hallId: z.enum(VALID_HALL_IDS, {
    error: "Некорректный зал",
  }),
  daySelections: z.array(DaySetSelectionSchema).max(14).optional(),
  date: IsoDateSchema.optional(),
  sets: z.array(z.enum(VALID_SET_IDS)).max(3).optional(),
  guests: z.coerce.number().int().min(1).max(60).optional().default(18),
  seating: z.enum(VALID_SEATING_INPUTS).optional().default("negotiations"),
  addons: z.array(z.string().trim().max(64)).max(20).optional().default([]),
  setupNote: z.string().trim().max(400).optional(),
  requestIndividualTerms: z.boolean().optional().default(false),
  printItems: z.array(z.string().trim().max(64)).max(20).optional().default([]),
  payerType: z.enum(["individual", "company"]).optional().default("individual"),
  inn: z.string().trim().max(32).optional(),
  companyName: z.string().trim().max(200).optional(),
});

export const VipOfferAcceptSchema = z.object({
  clientContact: z
    .string()
    .trim()
    .max(160, "Контактные данные слишком длинные")
    .optional()
    .nullable(),
});

export const AvailabilityQuerySchema = z.object({
  hallId: z.enum(VALID_HALL_IDS),
  date: IsoDateSchema,
});

// ============================================================================
// Admin API (/api/admin) & Telegram Webhook Schemas
// ============================================================================

export const AdminPostActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("logout"),
  }),
  z.object({
    action: z.literal("login"),
    password: z.string().max(256).optional().default(""),
  }),
  z.object({
    action: z.literal("toggle_print_pack"),
    enabled: z.boolean(),
  }),
  z.object({
    action: z.literal("create_guest_event"),
    bookingId: z.string().trim().min(1, "Укажите номер заявки").max(64),
    title: z.string().trim().max(200).optional().default(""),
    organizerNote: z.string().trim().max(600).optional().default(""),
  }),
  z.object({
    action: z.literal("create_vip_offer"),
    clientName: z.string().trim().min(1, "Укажите имя клиента").max(160),
    hallId: z.enum(VALID_HALL_IDS).optional().default("beta"),
    durationLabel: z
      .string()
      .trim()
      .min(1, "Укажите пакет и условия")
      .max(240),
    customPriceRub: z
      .number({ error: "Укажите корректную стоимость" })
      .int("Стоимость должна быть целым числом")
      .min(500, "Минимальная спеццена — 500 ₽")
      .max(10_000_000, "Слишком большая сумма"),
    comment: z.string().trim().max(800).nullable().optional(),
    validUntil: IsoDateSchema,
    slug: z
      .string()
      .trim()
      .max(64)
      .regex(
        /^[a-zA-Z0-9-]*$/,
        "Код ссылки может содержать только латиницу, цифры и дефис"
      )
      .optional(),
  }),
  z.object({
    action: z.literal("detect_chat_id"),
    botToken: z.string().trim().max(200).optional(),
    origin: z.string().trim().max(200).optional(),
  }),
  z.object({
    action: z.literal("save_telegram"),
    botToken: z.string().trim().max(200).optional(),
    chatId: z.string().trim().max(64).optional(),
    sendTest: z.boolean().optional().default(false),
    origin: z.string().trim().max(200).optional(),
  }),
  z.object({
    action: z.literal("create_manual_booking"),
    hallId: z.enum(VALID_HALL_IDS, { error: "Выберите зал" }),
    date: IsoDateSchema,
    setIds: z
      .array(z.enum(VALID_SET_IDS))
      .min(1, "Выберите хотя бы один сет")
      .max(3),
    customerName: z.string().trim().max(160).optional().default(""),
    customerPhone: z.string().trim().max(60).optional().default(""),
    addons: z.array(z.string().trim().max(64)).max(20).optional().default([]),
    note: z.string().trim().max(300).optional().default(""),
  }),
]);

export const AdminPatchBookingSchema = z.object({
  bookingId: z.string().trim().min(1, "Укажите номер заявки").max(64),
  status: z.enum(["confirmed", "cancelled"]),
});

export const AdminPutManualBlockSchema = z
  .object({
    hallId: z.enum(VALID_HALL_IDS, { error: "Выберите зал" }),
    date: IsoDateSchema,
    startHour: z
      .number({ error: "Укажите час начала (9–22)" })
      .int()
      .min(9, "Режим площадки: с 09:00 до 23:00")
      .max(22, "Час начала не может быть позже 22:00"),
    endHour: z
      .number({ error: "Укажите час окончания (10–23)" })
      .int()
      .min(10, "Час окончания не может быть раньше 10:00")
      .max(23, "Режим площадки: с 09:00 до 23:00"),
    note: z.string().trim().max(300).optional().default(""),
  })
  .refine((v) => v.endHour > v.startHour, {
    message: "Проверьте интервал часов (окончание должно быть позже начала)",
    path: ["endHour"],
  });

export const AdminDeleteBlockQuerySchema = z.object({
  id: z.coerce
    .number({ error: "Некорректный ID блокировки" })
    .int()
    .positive("Некорректный ID блокировки"),
});

export const TelegramUpdateSchema = z
  .object({
    update_id: z.number().int(),
    message: z.record(z.string(), z.unknown()).optional(),
    edited_message: z.record(z.string(), z.unknown()).optional(),
    callback_query: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();
