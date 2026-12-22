import { createSign } from "node:crypto";
import { HallId, SetId } from "@/data/halls";
import { formatRub, getHallById, getSetById } from "@/lib/pricing";

if (typeof window !== "undefined") {
  throw new Error("src/lib/google-calendar.ts must only be imported on the server");
}

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar";
const GOOGLE_CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const MOSCOW_TZ = "Europe/Moscow";
const GOOGLE_HTTP_TIMEOUT_MS = 8_000;

interface GoogleServiceAccountConfig {
  clientEmail: string;
  privateKey: string;
  calendarId: string;
}

export interface CreateCalendarEventInput {
  bookingId: string;
  hallId: HallId;
  date: string; // YYYY-MM-DD
  setId: SetId;
  customerName: string;
  customerPhone: string;
  companyName?: string | null;
  addonsText?: string | null;
  setupNote?: string | null;
  totalRub: number;
}

let cachedToken: { accessToken: string; expiresAtMs: number } | null = null;

export function resetGoogleCalendarTokenCache(): void {
  cachedToken = null;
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

export function getGoogleCalendarConfig(): GoogleServiceAccountConfig | null {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() ?? "";
  const rawPrivateKey = process.env.GOOGLE_PRIVATE_KEY ?? "";
  const calendarId = process.env.GOOGLE_CALENDAR_ID?.trim() ?? "";

  if (!clientEmail || !rawPrivateKey.trim() || !calendarId) {
    return null;
  }

  return {
    clientEmail,
    privateKey: normalizePrivateKey(rawPrivateKey),
    calendarId,
  };
}

export function isGoogleCalendarConfigured(): boolean {
  return getGoogleCalendarConfig() !== null;
}

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function signServiceAccountJwt(cfg: GoogleServiceAccountConfig): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = base64UrlEncode(
    JSON.stringify({ alg: "RS256", typ: "JWT" })
  );
  const payloadB64 = base64UrlEncode(
    JSON.stringify({
      iss: cfg.clientEmail,
      scope: GOOGLE_CALENDAR_SCOPE,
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

async function getAccessToken(cfg: GoogleServiceAccountConfig): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAtMs - 60_000) {
    return cachedToken.accessToken;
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

  cachedToken = {
    accessToken: data.access_token,
    expiresAtMs: Date.now() + Number(data.expires_in ?? 3600) * 1000,
  };
  return data.access_token;
}

/**
 * Создаёт событие в Google Календаре строго в часовом поясе Europe/Moscow
 * на точное время сета (09:00–14:00, 14:00–19:00 или 19:00–23:00).
 * Заголовок: [Зал] — [Имя клиента] ([Сет])
 * Возвращает event.id.
 */
export async function createCalendarEvent(
  input: CreateCalendarEventInput
): Promise<string> {
  const cfg = getGoogleCalendarConfig();
  if (!cfg) {
    throw new Error(
      "Не заданы env-переменные GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY или GOOGLE_CALENDAR_ID"
    );
  }

  const hall = getHallById(input.hallId);
  const setSpec = getSetById(input.setId);

  // Europe/Moscow фиксированно UTC+03:00 без перехода на летнее время
  const startDateTime = `${input.date}T${setSpec.startTime}:00+03:00`;
  const endDateTime = `${input.date}T${setSpec.endTime}:00+03:00`;

  const clientDisplay = input.companyName
    ? `${input.customerName} · ${input.companyName}`
    : input.customerName;
  const summary = `${hall.name} — ${clientDisplay} (${setSpec.shortLabel})`;

  const descriptionLines = [
    `Номер заявки: ${input.bookingId}`,
    `Клиент: ${clientDisplay}`,
    `Телефон: ${input.customerPhone}`,
    `Сет: ${setSpec.shortLabel} (${setSpec.timeLabel})`,
    `Допы: ${input.addonsText && input.addonsText.trim() ? input.addonsText.trim() : "без доп. опций"}`,
    input.setupNote ? `ТЗ по залу: ${input.setupNote}` : null,
    `Сумма заявки: ${formatRub(input.totalRub)}`,
    "",
    "Создано сайтом. Отменять через Telegram или /admin",
  ].filter((line): line is string => line !== null);

  const token = await getAccessToken(cfg);
  const url = `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(
    cfg.calendarId
  )}/events`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      summary,
      description: descriptionLines.join("\n"),
      start: {
        dateTime: startDateTime,
        timeZone: MOSCOW_TZ,
      },
      end: {
        dateTime: endDateTime,
        timeZone: MOSCOW_TZ,
      },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(GOOGLE_HTTP_TIMEOUT_MS),
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };

  if (!res.ok || !data.id) {
    throw new Error(
      data.error?.message || `Google Calendar API вернул HTTP ${res.status}`
    );
  }

  return String(data.id);
}

/**
 * Удаляет событие из Google Календаря по google_event_id.
 * Если событие уже удалено вручную в календаре (404 / 410) — считается успехом.
 */
export async function deleteCalendarEvent(googleEventId: string): Promise<void> {
  const cleanId = googleEventId.trim();
  if (!cleanId) return;

  const cfg = getGoogleCalendarConfig();
  if (!cfg) {
    throw new Error(
      "Не заданы env-переменные GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY или GOOGLE_CALENDAR_ID"
    );
  }

  const token = await getAccessToken(cfg);
  const url = `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(
    cfg.calendarId
  )}/events/${encodeURIComponent(cleanId)}`;

  const res = await fetch(url, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(GOOGLE_HTTP_TIMEOUT_MS),
  });

  if (res.ok || res.status === 404 || res.status === 410) {
    return;
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
  };
  throw new Error(
    data.error?.message || `Google Calendar DELETE вернул HTTP ${res.status}`
  );
}
