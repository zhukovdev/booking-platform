import { NextResponse } from "next/server";

/**
 * Официальная проверка контрольных чисел ИНН ФНС РФ (10 и 12 знаков).
 */
function validateRussianInnChecksum(inn: string): boolean {
  if (!/^\d+$/.test(inn)) return false;
  const digits = inn.split("").map(Number);

  if (digits.length === 10) {
    const weights = [2, 4, 10, 3, 5, 9, 4, 6, 8];
    const sum = weights.reduce((acc, w, i) => acc + w * digits[i], 0);
    return (sum % 11) % 10 === digits[9];
  }

  if (digits.length === 12) {
    const w11 = [7, 2, 4, 10, 3, 5, 9, 4, 6, 8];
    const w12 = [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8];
    const c11 = (w11.reduce((acc, w, i) => acc + w * digits[i], 0) % 11) % 10;
    const c12 = (w12.reduce((acc, w, i) => acc + w * digits[i], 0) % 11) % 10;
    return c11 === digits[10] && c12 === digits[11];
  }

  return false;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const inn = (searchParams.get("inn") ?? "").replace(/\D/g, "");

  if (inn.length !== 10 && inn.length !== 12) {
    return NextResponse.json(
      { valid: false, error: "ИНН должен содержать 10 или 12 цифр" },
      { status: 400 }
    );
  }

  const checksumOk = validateRussianInnChecksum(inn);
  const entityKind =
    inn.length === 10 ? "Юридическое лицо" : "Индивидуальный предприниматель";

  // Optional live lookup via DaData when DADATA_API_KEY is configured
  const dadataKey = process.env.DADATA_API_KEY;
  if (dadataKey) {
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
      // Fall back to checksum validation below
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
