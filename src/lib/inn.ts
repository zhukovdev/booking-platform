export function normalizeInn(raw: string): string {
  return raw.replace(/\D/g, "");
}

/**
 * Официальная проверка контрольных чисел ИНН ФНС РФ (10 знаков — юрлица, 12 знаков — ИП).
 */
export function validateRussianInnChecksum(rawInn: string): boolean {
  const inn = rawInn.trim();
  if (!/^\d+$/.test(inn)) return false;
  if (/^0+$/.test(inn)) return false;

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
