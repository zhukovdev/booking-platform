"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { SITE_CONTACTS } from "@/data/halls";
import { reachGoal } from "@/lib/analytics";

export const GUEST_MEMO_TEXT = [
  "Памятка для гостей — исторический историческое здание на Площадка",
  `Адрес: ${SITE_CONTACTS.address}`,
  "Как дойти от метро:",
  "• метро — 5 минут пешком",
  "• м. Станция 2 — 10 минут пешком",
  "• м. Станция 3 — 12 минут пешком",
  "Парковка: во внутреннем дворе есть 2 места для спикеров (по предварительному резерву через организатора); рядом на ул. Примерная — городская парковка.",
  `Администратор площадки: ${SITE_CONTACTS.phoneDisplay} (ежедневно ${SITE_CONTACTS.hours})`,
  "Маршрут в Яндекс Картах: https://yandex.ru/maps/?rtext=~55.755800,37.617600",
].join("\n");

export function GuestMemoCard() {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(GUEST_MEMO_TEXT);
      setCopied(true);
      reachGoal("guest_memo_copy");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard failure in restricted contexts
    }
  };

  return (
    <div className="mt-6 bg-surface border border-hairline p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
      <div className="max-w-2xl">
        <p className="text-xs uppercase tracking-[0.12em] text-muted mb-1.5">
          В помощь организатору
        </p>
        <h3 className="font-serif text-xl font-normal text-ink">
          Готовая памятка с маршрутом для гостей
        </h3>
        <p className="mt-1.5 text-sm text-muted leading-relaxed">
          Скопируйте короткую инструкцию с адресом, дорогой от трёх станций
          метро, правилами парковки и точкой на карте — её можно сразу переслать
          в рабочий чат участников.
        </p>
      </div>

      <button
        type="button"
        onClick={handleCopy}
        className="shrink-0 inline-flex items-center justify-center gap-2 border border-ink bg-canvas px-5 py-3 text-xs font-medium text-ink rounded-[2px] hover:bg-ink hover:text-surface transition-colors cursor-pointer"
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-success" />
            <span>Памятка скопирована</span>
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" />
            <span>Скопировать памятку</span>
          </>
        )}
      </button>
    </div>
  );
}
