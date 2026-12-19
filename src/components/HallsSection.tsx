"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Expand,
  X,
} from "lucide-react";
import {
  CLEANING_FEE_RUB,
  HALLS,
  Hall,
  HallId,
} from "@/data/halls";
import { formatRub } from "@/lib/pricing";
import { useHallSelection } from "@/components/HallSelectionContext";

interface LightboxState {
  hall: Hall;
  index: number;
}

export function HallsSection() {
  const { selectedHallId, selectHall: onSelectHall } = useHallSelection();
  const [photoIndexes, setPhotoIndexes] = useState<Record<HallId, number>>({
    alpha: 0,
    beta: 0,
    maly: 0,
  });
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null);
      if (e.key === "ArrowRight") {
        setLightbox((prev) =>
          prev
            ? {
                ...prev,
                index: (prev.index + 1) % prev.hall.photos.length,
              }
            : null
        );
      }
      if (e.key === "ArrowLeft") {
        setLightbox((prev) =>
          prev
            ? {
                ...prev,
                index:
                  (prev.index - 1 + prev.hall.photos.length) %
                  prev.hall.photos.length,
              }
            : null
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  const stepPhoto = (hallId: HallId, total: number, delta: number) => {
    setPhotoIndexes((prev) => ({
      ...prev,
      [hallId]: (prev[hallId] + delta + total) % total,
    }));
  };

  const handleChooseInCalculator = (hallId: HallId) => {
    onSelectHall(hallId);
    const el = document.getElementById("calculator");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <section id="halls" className="border-b border-hairline">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
        {/* Section header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 mb-12">
          <div>
            <p className="text-xs text-muted mb-2.5">
              01 / Залы и тарифы
            </p>
            <h2 className="font-serif text-[28px] sm:text-[38px] font-medium leading-[1.12] tracking-[-0.01em] text-ink text-balance">
              Три зала под разные форматы встреч
            </h2>
          </div>
          <p className="text-sm text-muted max-w-md leading-relaxed">
            Залы бронируются сетами: утренним (09–14), дневным (14–19) и
            вечерним (19–23). Соседние сеты складываются в один непрерывный день.
          </p>
        </div>

        {/* 3 Hall Cards — cleaner, airier interior hierarchy */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-7">
          {HALLS.map((hall) => {
            const activeIndex = photoIndexes[hall.id] % hall.photos.length;
            const activePhoto = hall.photos[activeIndex];
            const isSelected = selectedHallId === hall.id;

            return (
              <article
                key={hall.id}
                className={`flex flex-col bg-surface border transition-colors ${
                  isSelected ? "border-accent" : "border-hairline"
                }`}
              >
                {/* Photo switcher (4:3, warm grade, generous touch targets) */}
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-subtle border-b border-hairline">
                  <Image
                    src={activePhoto.src}
                    alt={activePhoto.alt}
                    fill
                    sizes="(max-width: 1024px) 100vw, 33vw"
                    className="object-cover photo-warm"
                  />

                  <button
                    type="button"
                    onClick={() => setLightbox({ hall, index: activeIndex })}
                    aria-label={`Увеличить фото зала ${hall.name}`}
                    className="absolute top-3 right-3 inline-flex h-9 w-9 items-center justify-center bg-surface/95 border border-hairline text-ink hover:border-ink transition-colors cursor-pointer"
                  >
                    <Expand className="h-3.5 w-3.5" />
                  </button>

                  <div className="absolute inset-x-3 bottom-3 flex items-center justify-between">
                    <div className="inline-flex items-center bg-surface/95 border border-hairline">
                      <button
                        type="button"
                        onClick={() =>
                          stepPhoto(hall.id, hall.photos.length, -1)
                        }
                        aria-label="Предыдущее фото"
                        className="h-9 w-9 inline-flex items-center justify-center text-ink hover:bg-subtle transition-colors border-r border-hairline cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          stepPhoto(hall.id, hall.photos.length, 1)
                        }
                        aria-label="Следующее фото"
                        className="h-9 w-9 inline-flex items-center justify-center text-ink hover:bg-subtle transition-colors cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                    <span className="bg-surface/95 border border-hairline px-2.5 py-1 text-xs text-ink tabular-nums">
                      {activeIndex + 1} / {hall.photos.length}
                    </span>
                  </div>
                </div>

                {/* Card Content */}
                <div className="flex flex-1 flex-col p-6 sm:p-7">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="font-serif text-[24px] sm:text-[26px] font-semibold leading-tight text-ink">
                      «{hall.name}»
                    </h3>
                    <span className="text-xs text-muted tabular-nums shrink-0">
                      {hall.areaSqm} м² · {hall.floor} этаж
                    </span>
                  </div>

                  <p className="mt-2 text-xs text-accent font-medium">
                    До {hall.maxCapacity} гостей · {hall.subtitle.toLowerCase()}
                  </p>

                  <p className="mt-4 text-sm leading-relaxed text-muted flex-1">
                    {hall.purpose}.
                  </p>

                  {/* Set-based pricing list */}
                  <div className="mt-6 pt-5 border-t border-hairline space-y-1.5 tabular-nums">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm text-muted">Любой сет</span>
                      <span className="font-serif text-[22px] sm:text-2xl font-semibold text-ink leading-none">
                        {formatRub(hall.pricing.setPrice)}
                      </span>
                    </div>
                    <p className="text-xs text-muted">09–14 · 14–19 · 19–23</p>
                  </div>

                  {/* CTAs */}
                  <div className="mt-5 pt-1 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => handleChooseInCalculator(hall.id)}
                      className={`w-full py-3.5 px-4 text-sm font-medium rounded-[2px] transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-accent text-surface hover:bg-ink"
                          : "bg-ink text-surface hover:bg-accent"
                      }`}
                    >
                      {isSelected
                        ? "Выбран в калькуляторе ↓"
                        : "Выбрать сеты этого зала"}
                    </button>
                    <Link
                      href={`/halls/${hall.id}`}
                      className="w-full py-2 px-4 inline-flex items-center justify-center gap-1 text-xs font-medium text-muted hover:text-ink transition-colors"
                    >
                      <span>Рассадка и подробности о зале</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Comparison matrix */}
        <div className="mt-14 bg-surface border border-hairline">
          <div className="px-6 py-5 border-b border-hairline flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-serif text-2xl sm:text-[28px] font-medium text-ink">
              Вместимость по форматам рассадки
            </h3>
            <span className="text-xs text-muted">
              Нажмите на строку, чтобы выбрать зал в смету
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-hairline bg-subtle/60 text-xs text-muted">
                  <th className="py-3.5 px-6 font-medium">Зал</th>
                  <th className="py-3.5 px-4 font-medium">Площадь</th>
                  <th className="py-3.5 px-4 font-medium">Театр</th>
                  <th className="py-3.5 px-4 font-medium">Переговоры</th>
                  <th className="py-3.5 px-6 font-medium text-right">Фуршет</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-sm tabular-nums">
                {HALLS.map((hall) => {
                  const isSelected = selectedHallId === hall.id;
                  return (
                    <tr
                      key={hall.id}
                      onClick={() => handleChooseInCalculator(hall.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-subtle" : "hover:bg-canvas"
                      }`}
                    >
                      <td className="py-4 px-6 font-medium text-ink">
                        <span className="inline-flex items-center gap-2">
                          {isSelected && (
                            <span
                              className="inline-block h-1.5 w-1.5 bg-accent"
                              aria-hidden="true"
                            />
                          )}
                          <span className="font-serif text-xl font-semibold">
                            «{hall.name}»
                          </span>
                        </span>
                        <span className="block text-xs font-normal text-muted">
                          {hall.floor} этаж
                          {hall.id === "maly" ? " · столы 120×60 см" : ""}
                        </span>
                      </td>
                      <td className="py-4 px-4 text-ink">{hall.areaSqm} м²</td>
                      <td className="py-4 px-4 text-ink">
                        {hall.availableSeating.includes("theater")
                          ? `до ${hall.seatingCapacity.theater}`
                          : "—"}
                      </td>
                      <td className="py-4 px-4 text-ink">
                        до {hall.seatingCapacity.negotiations}
                      </td>
                      <td className="py-4 px-6 text-ink text-right">
                        {hall.availableSeating.includes("buffet")
                          ? `до ${hall.seatingCapacity.buffet}`
                          : `группы до ${hall.seatingCapacity.groups}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <p className="mt-6 text-sm text-muted leading-relaxed tabular-nums">
          К каждому непрерывному блоку аренды внутри дня добавляется финальная
          уборка — {formatRub(CLEANING_FEE_RUB)} один раз, сколько бы соседних
          сетов вы ни взяли. При заказе от 3 сетов обсудим индивидуальные
          условия с управляющим.
        </p>
      </div>

      {/* Lightbox Modal */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Фотографии зала ${lightbox.hall.name}`}
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 bg-obsidian/95 flex items-center justify-center p-4 sm:p-8"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-5xl bg-surface border border-hairline"
          >
            <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-hairline">
              <div className="text-sm text-ink">
                <span className="font-serif text-lg font-semibold">
                  «{lightbox.hall.name}»
                </span>
                <span className="mx-2 text-muted">·</span>
                <span className="text-muted">
                  {lightbox.hall.photos[lightbox.index].caption}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label="Закрыть просмотр"
                className="inline-flex h-8 w-8 items-center justify-center border border-hairline text-ink hover:bg-subtle cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="relative h-[65vh] sm:h-[72vh] w-full bg-obsidian">
              <Image
                src={lightbox.hall.photos[lightbox.index].src}
                alt={lightbox.hall.photos[lightbox.index].alt}
                fill
                sizes="90vw"
                className="object-contain photo-warm"
              />
            </div>
            <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-t border-hairline bg-canvas">
              <span className="text-xs text-muted tabular-nums">
                Кадр {lightbox.index + 1} из {lightbox.hall.photos.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setLightbox((prev) =>
                      prev
                        ? {
                            ...prev,
                            index:
                              (prev.index - 1 + prev.hall.photos.length) %
                              prev.hall.photos.length,
                          }
                        : null
                    )
                  }
                  className="inline-flex items-center gap-1 border border-hairline bg-surface px-3 py-1.5 text-xs text-ink hover:border-ink cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Назад
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLightbox((prev) =>
                      prev
                        ? {
                            ...prev,
                            index: (prev.index + 1) % prev.hall.photos.length,
                          }
                        : null
                    )
                  }
                  className="inline-flex items-center gap-1 border border-hairline bg-surface px-3 py-1.5 text-xs text-ink hover:border-ink cursor-pointer"
                >
                  Вперёд <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
