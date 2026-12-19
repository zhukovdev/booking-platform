export const DEFAULT_MAX_JSON_BYTES = 64 * 1024;

export type JsonReadResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; error: string };

export async function readJsonBodyWithLimit(
  request: Request,
  maxBytes: number = DEFAULT_MAX_JSON_BYTES
): Promise<JsonReadResult> {
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "Размер запроса превышает допустимый предел",
      };
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Не удалось прочитать тело запроса",
    };
  }

  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: "Размер запроса превышает допустимый предел",
    };
  }

  if (!rawText.trim()) {
    return { ok: true, data: {} };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Некорректный JSON в запросе",
    };
  }
}
