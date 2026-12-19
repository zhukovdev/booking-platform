import Image from "next/image";
import { ArrowDownRight } from "lucide-react";

export function HeroSection() {
  return (
    <section id="top" className="border-b border-hairline">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 pt-10 pb-14 sm:py-16 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          {/* Left column: Monumental Editorial Typography & Positioning */}
          <div className="lg:col-span-5 flex flex-col">
            <div className="flex items-center gap-2.5 text-xs text-muted mb-5">
              <span
                className="inline-block h-1.5 w-1.5 bg-accent"
                aria-hidden="true"
              />
              <span>Центр города · 5 мин от метро</span>
            </div>

            <h1 className="font-serif text-[32px] sm:text-[42px] lg:text-[48px] font-medium leading-[1.1] tracking-[-0.015em] text-ink text-balance">
              Конференц-залы и переговорные в здании{" "}
              <span className="italic font-medium text-accent">
                на Площадка
              </span>
            </h1>

            <p className="mt-5 text-[15px] leading-[1.65] text-muted">
              Три спокойных зала от 20 до 50 мест в тихом московском дворе — без
              суеты коворкингов и турникетов бизнес-центров. Аренда сетами по
              понятному графику и мгновенная смета онлайн.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-3">
              <a
                href="#calculator"
                className="inline-flex items-center justify-center gap-2 bg-ink text-surface px-6 py-3.5 text-sm font-medium rounded-[2px] hover:bg-accent transition-colors"
              >
                <span>Рассчитать смету</span>
                <ArrowDownRight className="h-4 w-4" />
              </a>
              <a
                href="#halls"
                className="inline-flex items-center justify-center border border-ink bg-transparent text-ink px-6 py-3.5 text-sm font-medium rounded-[2px] hover:bg-subtle transition-colors"
              >
                Смотреть залы
              </a>
            </div>
          </div>

          {/* Right column: Clean 4:3 photograph with warm compensation */}
          <div className="lg:col-span-7">
            <figure>
              <div className="relative aspect-[4/3] w-full overflow-hidden border border-hairline bg-subtle">
                <Image
                  src="/images/halls/alpha-1.jpg"
                  alt="Конференц-зал «Альфа» в здании на Площадка"
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 58vw"
                  className="object-cover photo-warm"
                />
              </div>
              <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted tabular-nums">
                <span>
                  На фото: зал «Альфа» · 2 этаж · 50 м² · овальный стол на
                  22 персоны
                </span>
                <span>Сеты 09:00–23:00</span>
              </figcaption>
            </figure>
          </div>
        </div>

        {/* Open Architectural Value Bar (no nested boxes) */}
        <dl className="mt-12 pt-8 border-t border-hairline grid grid-cols-2 max-w-xl gap-6 lg:gap-8">
          <div className="border-r border-hairline pr-6">
            <dt className="text-xs text-muted">Три зала здания</dt>
            <dd className="mt-1 font-serif text-xl sm:text-[24px] font-semibold leading-tight text-ink tabular-nums">
              30 — 60 м²
            </dd>
            <span className="mt-1.5 block text-xs text-muted">
              От 14 до 50 мест под формат
            </span>
          </div>

          <div>
            <dt className="text-xs text-muted">Аренда сетами</dt>
            <dd className="mt-1 font-serif text-xl sm:text-[24px] font-semibold leading-tight text-ink tabular-nums">
              от 5 000 ₽
            </dd>
            <span className="mt-1.5 block text-xs text-muted">
              сет + финальная уборка
            </span>
          </div>

          {/* Временно скрыто до возврата:
          <div className="lg:border-r lg:border-hairline lg:pr-6">
            <dt className="text-xs text-muted">Парковка во дворе</dt>
            <dd className="mt-1 font-serif text-xl sm:text-[24px] font-semibold leading-tight text-accent tabular-nums">
              По резерву
            </dd>
            <span className="mt-1.5 block text-xs text-muted">
              Закрепим место для спикера
            </span>
          </div>

          <div>
            <dt className="text-xs text-muted">Кухня на этаже</dt>
            <dd className="mt-1 font-serif text-xl sm:text-[24px] font-semibold leading-tight text-ink">
              Включено
            </dd>
            <span className="mt-1.5 block text-xs text-muted">
              Зерновой кофе, чай и вода
            </span>
          </div>
          */}
        </dl>
      </div>
    </section>
  );
}
