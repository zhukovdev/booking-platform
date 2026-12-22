import { ArrowUpRight } from "lucide-react";
import { REVIEWS, SITE_CONTACTS } from "@/data/halls";
import { GuestMemoCard } from "@/components/GuestMemoCard";

export function ReviewsAndLocationSection() {
  return (
    <>
      {/* Editorial Pull-Quote Reviews (open magazine columns, no heavy boxes) */}
      <section id="reviews" className="border-b border-hairline">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-12 border-b border-hairline">
            <div>
              <p className="text-xs text-muted mb-2.5">
                04 / Опыт организаторов
              </p>
              <h2 className="font-serif text-[28px] sm:text-[38px] font-medium leading-[1.12] tracking-[-0.01em] text-ink text-balance">
                Отзывы гостей и организаторов
              </h2>
            </div>
            <p className="text-sm text-muted max-w-md leading-relaxed">
              Круглые столы, стратегические сессии и мастер-классы, которые
              прошли в залах на Площадка.
            </p>
          </div>

          <div className="pt-10 grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-0 lg:divide-x lg:divide-hairline">
            {REVIEWS.map((review, index) => (
              <article
                key={review.id}
                className={`flex flex-col justify-between gap-6 ${
                  index === 0 ? "lg:pr-10" : "lg:pl-10"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-accent font-medium">
                      {review.eventFormat}
                    </span>
                    <span
                      className="font-serif text-3xl leading-none text-hairline select-none"
                      aria-hidden="true"
                    >
                      «»
                    </span>
                  </div>
                  <blockquote className="mt-4 text-[15px] leading-[1.7] text-ink">
                    «{review.text}»
                  </blockquote>
                </div>

                <footer className="pt-4 border-t border-hairline flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium text-ink">{review.author}</span>
                  <span className="text-muted tabular-nums">{review.date}</span>
                </footer>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Location & Contacts */}
      <section id="location" className="border-b border-hairline">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Left: Address, Metro & Contacts */}
            <div className="lg:col-span-5 bg-surface border border-hairline p-6 sm:p-8 flex flex-col justify-between gap-8">
              <div>
                <p className="text-xs text-muted mb-2.5">
                  05 / Адрес и маршрут
                </p>
                <h2 className="font-serif text-[26px] sm:text-[34px] font-medium leading-tight text-ink">
                  {SITE_CONTACTS.address}
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-muted">
                  Исторический историческое здание в центре города — в тихом квартале между
                  соседними улицами. Удобный съезд с Садового
                  кольца и три станции метро в 5–12 минутах пешком.
                </p>

                {/* Metro walking routes */}
                <div className="mt-6 pt-5 border-t border-hairline">
                  <h3 className="text-xs text-muted font-medium mb-3">
                    Пешком от станций метро
                  </h3>
                  <ul className="divide-y divide-hairline text-sm tabular-nums">
                    {SITE_CONTACTS.metroStations.map((station) => (
                      <li
                        key={station.name}
                        className="py-3 flex items-baseline justify-between gap-3"
                      >
                        <div>
                          <span className="font-medium text-ink">
                            м. {station.name}
                          </span>
                          <span className="block text-xs text-muted">
                            {station.line}
                          </span>
                        </div>
                        <span className="font-medium text-ink shrink-0">
                          {station.walkMinutes} мин
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Direct contact block */}
              <div className="pt-5 border-t border-hairline space-y-4">
                <div>
                  <span className="block text-xs text-muted">
                    Администратор площадки · {SITE_CONTACTS.hours}
                  </span>
                  <a
                    href={SITE_CONTACTS.phoneHref}
                    className="mt-1 inline-block font-serif text-2xl sm:text-3xl font-semibold text-ink tabular-nums hover:text-accent transition-colors"
                  >
                    {SITE_CONTACTS.phoneDisplay}
                  </a>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <a
                    href={SITE_CONTACTS.telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 bg-ink text-surface px-4 py-2.5 text-xs font-medium hover:bg-accent transition-colors rounded-[2px]"
                  >
                    <span>Telegram</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                  <a
                    href={SITE_CONTACTS.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 border border-hairline bg-canvas px-4 py-2.5 text-xs font-medium text-ink hover:border-ink transition-colors rounded-[2px]"
                  >
                    <span>WhatsApp</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                  <a
                    href={SITE_CONTACTS.vkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 border border-hairline bg-canvas px-4 py-2.5 text-xs font-medium text-ink hover:border-ink transition-colors rounded-[2px]"
                  >
                    <span>ВКонтакте</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>

            {/* Right: Clean Map Frame */}
            <div className="lg:col-span-7 bg-surface border border-hairline flex flex-col">
              <div className="relative flex-1 min-h-[360px] sm:min-h-[460px] bg-subtle">
                <iframe
                  title="Карта проезда — Москва, ул. Примерная, д. 1"
                  src="https://yandex.ru/map-widget/v1/?ll=37.617600%2C55.755800&z=16&pt=37.617600,55.755800,pm2rdm"
                  className="absolute inset-0 h-full w-full border-0"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
              <div className="px-5 py-3.5 border-t border-hairline bg-canvas flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span className="tabular-nums">
                  Координаты: 55.755800, 37.617600
                </span>
                <a
                  href="https://yandex.ru/maps/?rtext=~55.755800,37.617600"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-ink hover:text-accent transition-colors"
                >
                  <span>Открыть маршрут в Яндекс Картах</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </div>

          <GuestMemoCard />
        </div>
      </section>
    </>
  );
}
