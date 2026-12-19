import { NextResponse } from "next/server";
import { normalizeInn, validateRussianInnChecksum } from "@/lib/inn";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const INN_LOOKUP_LIMIT = {
  windowMs: 5 * 60 * 1000,
  maxRequests: 30,
};

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const limit = checkRateLimit("inn_lookup", ip, INN_LOOKUP_LIMIT);
  if (!limit.allowed) {
    return NextResponse.json(
      { valid: false, error: "Слишком много запросов проверки ИНН" },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSeconds) },
      }
    );
  }

  const { searchParams } = new URL(request.url);
  const inn = normalizeInn(searchParams.get("inn") ?? "");

  if (inn.length !== 10 && inn.length !== 12) {
    return NextResponse.json(
      { valid: false, error: "ИНН должен содержать 10 или 12 цифр" },
      { status: 400 }
    );
  }

  const checksumOk = validateRussianInnChecksum(inn);
  const entityKind =
    inn.length === 10 ? "Юридическое лицо" : "Индивидуальный предприниматель";

  // Skip external DaData lookup if checksum is already invalid (saves API quota & latency)
  const dadataKey = process.env.DADATA_API_KEY?.trim();
  if (dadataKey && checksumOk) {
    try {
      const res = await fetch(
        "https://suggestions.dadata.ru/suggestions/api/4_1/rs/findById/party",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Token ${dadataKey}`,
          },
          body: JSON.stringify({ query: inn }),
          signal: AbortSignal.timeout(4000),
        }
      );
      if (res.ok) {
        const json = await res.json();
        const party = json?.suggestions?.[0];
        if (party) {
          return NextResponse.json({
            valid: true,
            checksumOk: true,
            entityKind,
            companyName: String(party.value),
            kpp: party.data?.kpp ? String(party.data.kpp) : null,
            source: "dadata",
          });
        }
      }
    } catch {
      // Fall back to local checksum result on DaData timeout/network error
    }
  }

  return NextResponse.json({
    valid: true,
    checksumOk,
    entityKind,
    companyName: null,
    kpp: null,
    source: "checksum",
  });
}
