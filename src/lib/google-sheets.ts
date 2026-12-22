import { createSign } from "node:crypto";
import {
  PRINT_PACK_OPTIONS,
  SEATING_FORMATS,
  getAddonOptionsForHall,
} from "@/data/halls";
import { BookingRecord } from "@/lib/db";
import {
  decodeBookingAddonsWithMeta,
  getBookingGroupId,
  getHallById,
  inferSetLabelsFromBooking,
} from "@/lib/pricing";

if (typeof window !== "undefined") {
  throw new Error("src/lib/google-sheets.ts must only be imported on the server");
}

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const GOOGLE_SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const GOOGLE_HTTP_TIMEOUT_MS = 8_000;

/**
 * Системные колонки сайта занимают строго диапазон A:M (13 столбцов).
 * Правые колонки N+ (скидки заказчика, фактическая оплата, комментарии по отменам и переносам)
 * физически исключены из диапазона чтения/записи и никогда не перезаписываются.
 */
export const SYSTEM_SHEETS_LAST_COLUMN = "M";
export const SYSTEM_SHEETS_COLUMN_COUNT = 13;

export interface GoogleSheetsConfig {
  clientEmail: string;
  privateKey: string;
  spreadsheetId: string;
  tabName: string;
}

let cachedSheetsToken: { accessToken: string; expiresAtMs: number } | null =
  null;

export function resetGoogleSheetsTokenCache(): void {
  cachedSheetsToken = null;
}

function normalizePrivateKey(raw: string): string {
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1);
  }
  return cleaned.replace(/\\n/g, "\n");
}

export function getGoogleSheetsConfig(): GoogleSheetsConfig | null {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() ?? "";
  const rawPrivateKey = process.env.GOOGLE_PRIVATE_KEY ?? "";
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID?.trim() ?? "";
  const tabName = process.env.GOOGLE_SHEETS_TAB_NAME?.trim() || "Брони";

  if (!clientEmail || !rawPrivateKey.trim() || !spreadsheetId) {
    return null;
  }

  return {
    clientEmail,
    privateKey: normalizePrivateKey(rawPrivateKey),
    spreadsheetId,
    tabName,
  };
}

export function isGoogleSheetsConfigured(): boolean {
  return getGoogleSheetsConfig() !== null;
}

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function signServiceAccountJwt(cfg: GoogleSheetsConfig): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = base64UrlEncode(
    JSON.stringify({ alg: "RS256", typ: "JWT" })
  );
  const payloadB64 = base64UrlEncode(
    JSON.stringify({
      iss: cfg.clientEmail,
      scope: GOOGLE_SHEETS_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const unsigned = `${headerB64}.${payloadB64}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign(cfg.privateKey);

  return `${unsigned}.${base64UrlEncode(signature)}`;
}

async function getSheetsAccessToken(cfg: GoogleSheetsConfig): Promise<string> {
  if (
    cachedSheetsToken &&
    Date.now() < cachedSheetsToken.expiresAtMs - 60_000
  ) {
    return cachedSheetsToken.accessToken;
  }

  let assertion: string;
  try {
    assertion = signServiceAccountJwt(cfg);
  } catch (err) {
    throw new Error(
      `Ошибка ключа GOOGLE_PRIVATE_KEY: ${
        err instanceof Error ? err.message : "некорректный PEM-формат"
      }`
    );
  }

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(GOOGLE_HTTP_TIMEOUT_MS),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description ||
        data.error ||
        `Google OAuth2 вернул HTTP ${res.status}`
    );
  }

  cachedSheetsToken = {
    accessToken: data.access_token,
    expiresAtMs: Date.now() + Number(data.expires_in ?? 3600) * 1000,
  };
  return data.access_token;
}

function formatDateRuShort(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}.${m}.${y}`;
}

function formatMoscowTimestamp(isoOrNow?: string): string {
  const dt = isoOrNow ? new Date(isoOrNow) : new Date();
  const safeDate = Number.isNaN(dt.getTime()) ? new Date() : dt;
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(safeDate);
}

function formatStatusRu(rows: BookingRecord[]): string {
  if (rows.some((r) => r.status === "confirmed")) return "Подтверждена";
  if (rows.every((r) => r.status === "cancelled")) return "Отменена";
  return "Ожидает";
}

/**
 * Собирает ровно 13 значений системных колонок A:M для записи с valueInputOption=RAW.
 */
export function buildSystemSheetsRow(
  rows: BookingRecord[],
  actorNote?: string
): (string | number)[] {
  const primary = rows[0];
  const groupId = getBookingGroupId(primary);
  const hall = getHallById(primary.hallId);
  const seatingLabel =
    SEATING_FORMATS.find((s) => s.id === primary.seating)?.label ??
    primary.seating;

  const scheduleSummary = rows
    .map((r) => {
      const meta = decodeBookingAddonsWithMeta(r.addons);
      const setsLabel = inferSetLabelsFromBooking(
        r.startTime,
        r.hours,
        meta.poolSetIds
      );
      return `${formatDateRuShort(r.date)}: ${setsLabel}`;
    })
    .join("; ");

  const primaryMeta = decodeBookingAddonsWithMeta(primary.addons);
  const hallAddons = getAddonOptionsForHall(primary.hallId);
  const addonTitles = hallAddons
    .filter((a) => primaryMeta.addonIds.includes(a.id))
    .map((a) => a.title);
  const printTitles = PRINT_PACK_OPTIONS.filter((p) =>
    primary.printItems.includes(p.id)
  ).map((p) => p.title);
  const noteParts = [
    ...addonTitles,
    ...printTitles,
    primaryMeta.setupNote ? `ТЗ: ${primaryMeta.setupNote}` : null,
  ].filter((x): x is string => Boolean(x));

  const payerSummary =
    primary.payerType === "company"
      ? [
          primary.companyName || "Юрлицо",
          primary.inn ? `ИНН ${primary.inn}` : null,
        ]
          .filter(Boolean)
          .join(", ")
      : "Физлицо";

  const totalRub = rows.reduce((sum, r) => sum + r.totalRub, 0);
  const updatedNote =
    actorNote || `${formatStatusRu(rows)} · ${formatMoscowTimestamp()}`;

  const rowValues: (string | number)[] = [
    groupId, // A: ID заявки
    formatMoscowTimestamp(primary.createdAt), // B: Создана (МСК)
    formatStatusRu(rows), // C: Статус
    primary.source === "manual" ? "Вручную" : "Сайт", // D: Источник
    hall.name, // E: Зал
    scheduleSummary, // F: Даты и сеты
    `${primary.guests} чел. · ${seatingLabel}`, // G: Гости и рассадка
    primary.customerName, // H: Клиент
    primary.customerPhone, // I: Телефон
    payerSummary, // J: Плательщик / ИНН
    noteParts.join("; "), // K: Допы и ТЗ
    totalRub, // L: Расчётная сумма (₽)
    updatedNote, // M: Системная отметка обновления
  ];

  return rowValues;
}

export interface SheetsSyncResult {
  synced: boolean;
  warning: string | null;
}

/**
 * Идемпотентно добавляет или обновляет заявку в Google Sheets по `groupId` в колонке A.
 * - Обновляет строго диапазон `A{row}:M{row}` с `valueInputOption=RAW` (защита от Formula Injection).
 * - Ручные колонки заказчика `N+` (скидки, отмены, переносы) никогда не затрагиваются.
 * - Сбой API не бросает исключение наружу, возвращая `warning`.
 */
export async function syncBookingGroupToGoogleSheets(
  rows: BookingRecord[],
  actorNote?: string
): Promise<SheetsSyncResult> {
  if (rows.length === 0) {
    return { synced: false, warning: null };
  }

  const cfg = getGoogleSheetsConfig();
  if (!cfg) {
    return { synced: false, warning: null };
  }

  const groupId = getBookingGroupId(rows[0]);

  try {
    const token = await getSheetsAccessToken(cfg);
    const systemRow = buildSystemSheetsRow(rows, actorNote);

    const lookupRange = `${cfg.tabName}!A:A`;
    const lookupUrl = `${GOOGLE_SHEETS_API}/${encodeURIComponent(
      cfg.spreadsheetId
    )}/values/${encodeURIComponent(lookupRange)}`;

    const lookupRes = await fetch(lookupUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(GOOGLE_HTTP_TIMEOUT_MS),
    });

    if (!lookupRes.ok) {
      const errData = (await lookupRes.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      throw new Error(
        errData.error?.message ||
          `Google Sheets GET вернул HTTP ${lookupRes.status}`
      );
    }

    const lookupJson = (await lookupRes.json().catch(() => ({}))) as {
      values?: unknown[][];
    };
    const colValues = Array.isArray(lookupJson.values) ? lookupJson.values : [];
    const foundIndex = colValues.findIndex(
      (cellRow) => String(cellRow?.[0] ?? "").trim() === groupId
    );

    if (foundIndex >= 0) {
      const rowNumber = foundIndex + 1;
      const targetRange = `${cfg.tabName}!A${rowNumber}:${SYSTEM_SHEETS_LAST_COLUMN}${rowNumber}`;
      const updateUrl = `${GOOGLE_SHEETS_API}/${encodeURIComponent(
        cfg.spreadsheetId
      )}/values/${encodeURIComponent(targetRange)}?valueInputOption=RAW`;

      const updateRes = await fetch(updateUrl, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          range: targetRange,
          majorDimension: "ROWS",
          values: [systemRow],
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(GOOGLE_HTTP_TIMEOUT_MS),
      });

      if (!updateRes.ok) {
        const errData = (await updateRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        throw new Error(
          errData.error?.message ||
            `Google Sheets PUT вернул HTTP ${updateRes.status}`
        );
      }

      return { synced: true, warning: null };
    }

    const appendRange = `${cfg.tabName}!A:${SYSTEM_SHEETS_LAST_COLUMN}`;
    const appendUrl = `${GOOGLE_SHEETS_API}/${encodeURIComponent(
      cfg.spreadsheetId
    )}/values/${encodeURIComponent(
      appendRange
    )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;

    const appendRes = await fetch(appendUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        majorDimension: "ROWS",
        values: [systemRow],
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(GOOGLE_HTTP_TIMEOUT_MS),
    });

    if (!appendRes.ok) {
      const errData = (await appendRes.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      throw new Error(
        errData.error?.message ||
          `Google Sheets APPEND вернул HTTP ${appendRes.status}`
      );
    }

    return { synced: true, warning: null };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "ошибка Google Sheets API";
    console.error(
      JSON.stringify({
        scope: "googleSheets.syncError",
        groupId,
        message,
      })
    );
    return {
      synced: false,
      warning: `Google Таблица не обновилась (${message}).`,
    };
  }
}
