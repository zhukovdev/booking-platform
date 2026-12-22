"use client";

import { Printer, X } from "lucide-react";
import {
  CLEANING_FEE_RUB,
  PRINT_PACK_OPTIONS,
  SITE_CONTACTS,
} from "@/data/halls";
import {
  PriceBreakdown,
  formatDaysRu,
  formatPoolsRu,
  formatRub,
  formatSetsRu,
} from "@/lib/pricing";

interface ProposalModalProps {
  open: boolean;
  onClose: () => void;
  breakdown: PriceBreakdown;
  scheduleSummaryLines: string[];
  primaryDateFormatted: string;
  guests: number;
  seatingLabel: string;
  payerType: "individual" | "company";
  inn: string;
  companyName?: string;
  setupNote?: string;
  requestIndividualTerms?: boolean;
  bookingId?: string;
}

export function ProposalModal({
  open,
  onClose,
  breakdown,
  scheduleSummaryLines,
  primaryDateFormatted,
  guests,
  seatingLabel,
  payerType,
  inn,
  companyName,
  setupNote,
  requestIndividualTerms,
  bookingId,
}: ProposalModalProps) {
  if (!open) return null;

  const selectedPrints = PRINT_PACK_OPTIONS.filter((p) =>
    breakdown.selectedPrintIds.includes(p.id)
  );
  const docNumber =
    bookingId ?? `КП-${primaryDateFormatted.replace(/\./g, "")}`;
  const todayStr = new Intl.DateTimeFormat("ru-RU").format(new Date());
  const volumeLabel =
    breakdown.pools.length === 1
      ? `${formatSetsRu(breakdown.totalSets)} · ${breakdown.pools[0].startTime}–${breakdown.pools[0].endTime}`
      : `${formatSetsRu(breakdown.totalSets)} · ${formatDaysRu(breakdown.activeDaysCount)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Коммерческое предложение для руководителя"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-obsidian/85 flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="printable-proposal relative w-full max-w-3xl bg-surface border border-hairline my-auto"
      >
        {/* Top action bar (hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-hairline bg-canvas">
          <span className="text-xs uppercase tracking-[0.12em] text-muted">
            Смета для согласования бюджета · печать на А4 или сохранение в PDF
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 bg-ink text-surface px-4 py-2 text-xs font-medium rounded-[2px] hover:bg-accent transition-colors cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Печать / Сохранить PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть документ"
              className="inline-flex h-8 w-8 items-center justify-center border border-hairline bg-surface text-ink hover:border-ink cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Document */}
        <div className="p-6 sm:p-10 space-y-6 text-ink">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-ink">
            <div>
              <p className="font-serif text-2xl font-semibold tracking-[0.1em] uppercase">
                {SITE_CONTACTS.brand}
              </p>
              <p className="mt-1 text-xs text-muted">
                Исторический историческое здание в центре города · залы для встреч и
                мероприятий
              </p>
              <p className="mt-0.5 text-xs text-muted tabular-nums">
                {SITE_CONTACTS.address} (5 мин от метро) ·{" "}
                {SITE_CONTACTS.phoneDisplay}
              </p>
            </div>
            <div className="sm:text-right text-xs text-muted tabular-nums">
              <p className="font-medium text-ink text-sm">
                {payerType === "company"
                  ? "Коммерческое предложение / Предварительный расчёт"
                  : "Коммерческое предложение"}
              </p>
              <p className="mt-1">№ {docNumber}</p>
              <p>от {todayStr}</p>
            </div>
          </div>

          {/* Client / Event metadata */}
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm tabular-nums">
            <div className="p-4 bg-canvas border border-hairline space-y-1.5">
              <dt className="text-[11px] uppercase tracking-[0.1em] text-muted">
                Мероприятие и сеты
              </dt>
              <dd className="font-medium">
                Зал «{breakdown.hall.name}» ({breakdown.hall.areaSqm} м²,{" "}
                {breakdown.hall.floor} этаж)
              </dd>
              <dd className="text-xs text-muted space-y-0.5">
                {scheduleSummaryLines.map((line, i) => (
                  <span key={i} className="block">
                    {line}
                  </span>
                ))}
              </dd>
              <dd className="text-xs text-muted pt-0.5">
                Объём: {volumeLabel} · ~{guests} чел. · Формат:{" "}
                {seatingLabel}
              </dd>
            </div>

            <div className="p-4 bg-canvas border border-hairline space-y-1.5">
              <dt className="text-[11px] uppercase tracking-[0.1em] text-muted">
                Плательщик и документы
              </dt>
              <dd className="font-medium">
                {payerType === "company"
                  ? companyName?.trim() ||
                    "Юридическое лицо / ИП (безналичный расчёт)"
                  : "Физическое лицо (карта или СБП)"}
              </dd>
              {payerType === "company" && (
                <dd className="text-xs text-muted">
                  ИНН плательщика: {inn || "укажем при выставлении счёта"}
                </dd>
              )}
              <dd className="text-xs text-muted">
                Договор и закрывающие акты подготовим ко дню встречи
              </dd>
            </div>
          </dl>

          {/* Estimate table */}
          <div className="border border-hairline overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm tabular-nums">
              <thead>
                <tr className="border-b border-hairline bg-subtle/60 text-[11px] uppercase tracking-[0.06em] text-muted">
                  <th className="py-3 px-4 font-medium">Позиция сметы</th>
                  <th className="py-3 px-4 font-medium text-right">Объём</th>
                  <th className="py-3 px-4 font-medium text-right">Стоимость</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                <tr>
                  <td className="py-3.5 px-4">
                    <span className="font-medium">
                      Аренда зала «{breakdown.hall.name}» ({breakdown.hall.areaSqm} м²)
                    </span>
                    <span className="block text-xs text-muted mt-0.5">
                      Тариф {formatRub(breakdown.hall.pricing.setPrice)} / сет ·
                      рассадка{" "}
                      {seatingLabel.startsWith("«")
                        ? seatingLabel
                        : `«${seatingLabel}»`}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    {formatSetsRu(breakdown.totalSets)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-medium whitespace-nowrap">
                    {formatRub(breakdown.setsTotal)}
                  </td>
                </tr>

                <tr>
                  <td className="py-3 px-4">
                    <span className="font-medium">Финальная уборка</span>
                    <span className="block text-xs text-muted">
                      Один раз за непрерывный блок аренды внутри дня (
                      {formatRub(CLEANING_FEE_RUB)} / блок)
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right text-muted whitespace-nowrap">
                    {formatPoolsRu(breakdown.poolsCount)}
                  </td>
                  <td className="py-3 px-4 text-right font-medium whitespace-nowrap">
                    {formatRub(breakdown.cleaningTotal)}
                  </td>
                </tr>

                {breakdown.addonLines.map((line) => (
                  <tr key={line.option.id}>
                    <td className="py-3 px-4">
                      <span className="font-medium">{line.option.title}</span>
                      <span className="block text-xs text-muted">
                        {line.option.description}
                      </span>
                      {line.option.id === "custom_setup" &&
                        setupNote &&
                        setupNote.trim() && (
                          <span className="block text-xs text-ink mt-1">
                            ТЗ заказчика: {setupNote.trim()}
                          </span>
                        )}
                    </td>
                    <td className="py-3 px-4 text-right text-muted whitespace-nowrap">
                      {line.quantityLabel}
                    </td>
                    <td className="py-3 px-4 text-right font-medium whitespace-nowrap">
                      {line.option.billingMode === "on_request"
                        ? line.option.priceLabel
                        : line.option.isFromPrice
                          ? `от ${formatRub(line.lineTotal)}`
                          : formatRub(line.lineTotal)}
                    </td>
                  </tr>
                ))}

                {selectedPrints.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 px-4">
                      <span className="font-medium">
                        Полиграфия к утру: {item.title}
                      </span>
                      <span className="block text-xs text-muted">
                        {item.description} (доставим в зал до начала встречи)
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right text-muted whitespace-nowrap">
                      1 компл.
                    </td>
                    <td className="py-3 px-4 text-right font-medium whitespace-nowrap">
                      {formatRub(item.price)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {breakdown.qualifiesForIndividualTerms && requestIndividualTerms && (
            <div className="p-3.5 border border-accent bg-subtle/60 text-xs leading-relaxed text-ink">
              <strong className="font-medium text-accent block mb-0.5">
                Запрос индивидуальных условий от 3 сетов
              </strong>
              В смете выбрано {formatSetsRu(breakdown.totalSets)}. В заявку
              включена отметка о согласовании индивидуальных условий с
              управляющим площадки.
            </div>
          )}

          {/* Key Mansion Benefits Block (Specifically for Executive Approval) */}
          <div className="p-4 bg-canvas border border-hairline">
            <p className="text-[11px] uppercase tracking-[0.12em] text-accent font-medium mb-2.5">
              Что уже входит в стоимость сета
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs leading-relaxed">
              {/* Временно скрыто до возврата:
              <div>
                <strong className="block text-ink font-medium">
                  Парковка во дворе
                </strong>
                <span className="text-muted">
                  Закрепим место на закрытой территории здания для
                  спикера (по предварительному резерву).
                </span>
              </div>
              <div>
                <strong className="block text-ink font-medium">
                  Кухня и зерновой кофе
                </strong>
                <span className="text-muted">
                  Отдельная кухня на этаже: кофе, чай и питьевая вода для всех
                  участников без доплат.
                </span>
              </div>
              */}
              <div>
                <strong className="block text-ink font-medium">
                  Тихий этаж без турникетов
                </strong>
                <span className="text-muted">
                  Вход со двора ул. Примерная без очередей за разовыми пропусками
                  бизнес-центров.
                </span>
              </div>
              <div>
                <strong className="block text-ink font-medium">
                  Мебель и флипчарт
                </strong>
                <span className="text-muted">
                  Столы и стулья в зале (самостоятельная расстановка бесплатна),
                  флипчарт с бумагой и маркерами.
                </span>
              </div>
              <div>
                <strong className="block text-ink font-medium">
                  Закрывающие документы
                </strong>
                <span className="text-muted">
                  Прямой договор с площадкой, безналичная оплата для юрлиц и ИП
                  и закрывающие акты ко дню встречи.
                </span>
              </div>
            </div>
          </div>

          {/* Summary footer + Contacts */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2 border-t border-hairline">
            <div className="text-xs text-muted max-w-md leading-relaxed tabular-nums">
              <p className="text-ink font-medium">
                Бронирование и вопросы по смете: {SITE_CONTACTS.phoneDisplay}
              </p>
              <p className="mt-0.5">
                {SITE_CONTACTS.address} · Ежедневно {SITE_CONTACTS.hours} ·
                example.com
              </p>
            </div>
            <div className="sm:text-right tabular-nums">
              <p className="text-xs text-muted">
                Итого по смете
              </p>
              <p className="font-serif text-3xl font-semibold text-ink mt-0.5 whitespace-nowrap">
                {breakdown.hasFromPriceAddons ? "от " : ""}
                {formatRub(breakdown.grandTotal)}
              </p>
              {(breakdown.hasOnRequestAddons ||
                breakdown.hasFromPriceAddons) && (
                <p className="text-[11px] text-muted mt-0.5">
                  Точную стоимость доп. услуг по вашему ТЗ рассчитает управляющий
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
