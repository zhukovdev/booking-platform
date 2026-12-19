import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, MapPin } from "lucide-react";
import { HALLS, SITE_CONTACTS } from "@/data/halls";
import { getGuestEventBySlug } from "@/lib/db";
import { EventIcsButton } from "@/components/EventIcsButton";

export const dynamic = "force-dynamic";

interface GuestEventPageProps {
  params: Promise<{ slug: string }>;
}

function formatDateRuLong(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dateObj = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  }).format(dateObj);
}

export async function generateMetadata({
  params,
}: GuestEventPageProps): Promise<Metadata> {
  const { slug } = await params;
  const event = await getGuestEventBySlug(slug);
  if (!event) {
    return { title: "Приглашение не найдено — Площадка" };
  }
  return {
    title: `${event.title} — Приглашение на Площадка`,
    description: `Ждём вас ${event.eventDate} в ${event.startTime}. Адрес: г. Москва, ул. Примерная, д. 1 (5 мин от метро).`,
  };
}

export default async function GuestEventPage({ params }: GuestEventPageProps) {
  const { slug } = await params;
  const event = await getGuestEventBySlug(slug);

  if (!event) {
    notFound();
  }

  const hall = HALLS.find((h) => h.id === event.hallId) ?? HALLS[0];

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Top Bar */}
      <header className="border-b border-hairline bg-canvas">
        <div className="mx-auto max-w-[1040px] px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="font-serif text-xl font-semibold tracking-[0.08em] uppercase text-ink"
          >
            {SITE_CONTACTS.brand}
          </Link>
          <a
            href={SITE_CONTACTS.phoneHref}
            className="text-xs sm:text-sm font-medium text-ink tabular-nums hover:text-accent transition-colors"
          >
            {SITE_CONTACTS.phoneDisplay}
          </a>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-[1040px] px-4 sm:px-6 py-10 sm:py-16 space-y-8">
        {/* Main Invitation Card */}
        <article className="bg-surface border border-hairline p-6 sm:p-10 lg:p-12">
          <div className="flex items-center gap-2.5 text-[11px] uppercase tracking-[0.16em] text-accent font-medium mb-4">
            <span className="h-1.5 w-1.5 bg-accent inline-block" />
            <span>Приглашение на встречу</span>
          </div>

          <h1 className="font-serif text-[34px] sm:text-[46px] font-medium leading-[1.08] text-ink max-w-3xl">
            {event.title}
          </h1>

          {/* Event Passport Grid */}
          <dl className="mt-8 pt-6 border-t border-hairline grid grid-cols-1 sm:grid-cols-3 gap-6 tabular-nums">
            <div>
              <dt className="text-xs text-muted">Дата проведения</dt>
              <dd className="mt-1 text-base font-medium text-ink capitalize">
                {formatDateRuLong(event.eventDate)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Время (МСК)</dt>
              <dd className="mt-1 font-serif text-2xl font-semibold text-ink">
                {event.startTime} — {event.endTime}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Зал в здании</dt>
              <dd className="mt-1 text-base font-medium text-ink">
                Зал «{hall.name}» · {hall.floor} этаж
              </dd>
            </div>
          </dl>

          {/* Address Row */}
          <div className="mt-6 p-4 bg-canvas border border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <MapPin className="h-4 w-4 text-accent mt-0.5 shrink-0" />
              <div className="text-sm">
                <strong className="font-medium text-ink">
                  {SITE_CONTACTS.address}
                </strong>
                <span className="block text-xs text-muted mt-0.5">
                  Историческое здание в центре города · вход со двора,{" "}
                  {hall.floor} этаж
                </span>
              </div>
            </div>
          </div>

          {event.organizerNote && (
            <div className="mt-6 pl-4 border-l-2 border-accent text-sm leading-relaxed text-muted">
              {event.organizerNote}
            </div>
          )}

          {/* Primary Guest Actions */}
          <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-3">
            <EventIcsButton
              slug={event.slug}
              title={event.title}
              hallName={hall.name}
              floor={hall.floor}
              eventDate={event.eventDate}
              startTime={event.startTime}
              endTime={event.endTime}
              organizerNote={event.organizerNote}
            />
            <a
              href={SITE_CONTACTS.yandexRouteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 border border-ink bg-surface text-ink px-6 py-3.5 text-sm font-medium rounded-[2px] hover:bg-subtle transition-colors"
            >
              <span>Маршрут в Яндекс Картах</span>
              <ArrowUpRight className="h-4 w-4" />
            </a>
          </div>
        </article>

        {/* How to Walk & Parking Block */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-6 bg-obsidian text-ivory border border-darkline p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div>
              <p className="text-[11px] uppercase tracking-[0.14em] text-accent-warm mb-2">
                Навигация для гостей
              </p>
              <h2 className="font-serif text-3xl font-medium text-ivory">
                Как пройти и где припарковаться
              </h2>

              <ul className="mt-5 divide-y divide-darkline text-sm tabular-nums">
                {SITE_CONTACTS.metroStations.map((st) => (
                  <li
                    key={st.name}
                    className="py-3 flex items-baseline justify-between gap-4"
                  >
                    <div>
                      <span className="font-medium text-ivory">
                        м. {st.name}
                      </span>
                      <span className="block text-xs text-warm-muted">
                        {st.line}
                      </span>
                    </div>
                    <span className="text-ivory font-medium shrink-0">
                      {st.walkMinutes} мин пешком
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-4 border-t border-darkline space-y-2 text-xs leading-relaxed text-warm-muted">
              <p>
                <strong className="text-ivory font-medium">Вход:</strong> с ул.
                Примерная во внутренний двор дома №8, парадный вход доходного
                дома, {hall.floor} этаж (турникетов и пропусков нет).
              </p>
              <p>
                <strong className="text-ivory font-medium">Парковка:</strong> во
                дворе здания есть 2 места (номер машины заранее
                передайте организатору); на соседних улицах работает городская
                парковка.
              </p>
            </div>
          </div>

          <div className="lg:col-span-6 bg-surface border border-hairline min-h-[320px] relative">
            <iframe
              title="Карта проезда на ул. Примерная, 1"
              src="https://yandex.ru/map-widget/v1/?ll=37.617600%2C55.755800&z=16&pt=37.617600,55.755800,pm2rdm"
              className="absolute inset-0 h-full w-full border-0"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
        </section>
      </main>

      {/* Subtle B2B Attribution Footer */}
      <footer className="border-t border-hairline bg-canvas">
        <div className="mx-auto max-w-[1040px] px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-muted">
          <span>{SITE_CONTACTS.address}</span>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-ink hover:text-accent transition-colors underline underline-offset-4"
          >
            <span>
              Площадка на Площадка — посмотреть зал для вашего события
            </span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </footer>
    </div>
  );
}
