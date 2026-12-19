import { z } from "zod";
import { HallId, SeatingFormat, SetId } from "@/data/halls";
import { normalizeInn, validateRussianInnChecksum } from "@/lib/inn";

export const VALID_HALL_IDS = ["alpha", "beta", "maly"] as const satisfies readonly HallId[];
export const VALID_SET_IDS = ["morning", "day", "evening"] as const satisfies readonly SetId[];
export const VALID_SEATING_INPUTS = [
  "theater",
  "negotiations",
  "buffet",
  "groups",
  "roundtable",
  "classroom",
  "free",
] as const;

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Некорректный формат даты (ожидается ГГГГ-ММ-ДД)")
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
    printItems: z.array(z.string().trim().max(64)).max(20).optional().default([]),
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
