import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import {
  CLEANING_FEE_RUB,
  HALLS,
  HallId,
  INCLUDED_AMENITIES,
  RENTAL_SETS,
  SITE_CONTACTS,
  getOnDemandAmenitiesForHall,
} from "@/data/halls";
import { formatRub } from "@/lib/pricing";
import { HallGallery } from "@/components/HallGallery";
import { HallSeatingTabs } from "@/components/HallSeatingTabs";
import { Footer } from "@/components/Footer";

interface HallPageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return HALLS.map((hall) => ({ slug: hall.id }));
}

export async function generateMetadata({
  params,
}: HallPageProps): Promise<Metadata> {
  const { slug } = await params;
  const hall = HALLS.find((h) => h.id === slug);
  if (!hall) {
    return { title: "Зал не найден — Площадка" };
  }

  return {
    title: `Конференц-зал «${hall.name}» (${hall.areaSqm} м², до ${hall.maxCapacity} мест) — Площадка`,
    description: `Аренда конференц-зала «${hall.name}» площадью ${hall.areaSqm} м² на ${hall.floor} этаже исторического здания в центре города в 5 минутах от метро. До ${hall.maxCapacity} гостей, сеты по ${formatRub(hall.pricing.setPrice)}.`,
    openGraph: {
      title: `Конференц-зал «${hall.name}» — Площадка`,
      description: `${hall.areaSqm} м² · до ${hall.maxCapacity} мест · метро (5 мин)`,
      images: [{ url: hall.photos[0].src, width: 2000, height: 1500 }],
    },
  };
}

export default async function HallDetailPage({ params }: HallPageProps) {
  const { slug } = await params;
  const hall = HALLS.find((h) => h.id === (slug as HallId));

  if (!hall) {
    notFound();
  }

  const otherHalls = HALLS.filter((h) => h.id !== hall.id);

  const hallJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "MeetingRoom",
        name: `Конференц-зал «${hall.name}» — Площадка`,
        description: hall.description,
        url: `https://example.com/halls/${hall.id}`,
        image: `https://example.com${hall.photos[0].src}`,
        floorSize: {
          "@type": "QuantitativeValue",
          value: hall.areaSqm,
          unitCode: "MTK",
        },
        maximumAttendeeCapacity: hall.maxCapacity,
        address: {
          "@type": "PostalAddress",
          streetAddress: "ул. Примерная, д. 1",
          addressLocality: "Москва",
          addressCountry: "RU",
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Главная",
            item: "https://example.com",
          },
          {
            "@type": "ListItem",
            position: 2,
            name: `Зал «${hall.name}»`,
            item: `https://example.com/halls/${hall.id}`,
          },
        ],
      },
    ],
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(hallJsonLd) }}
      />
      {/* Compact Header */}
      <header className="sticky top-0 z-40 bg-canvas border-b border-hairline">
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="font-serif text-lg font-medium tracking-[0.12em] uppercase text-ink"
          >
            {SITE_CONTACTS.brand}
          </Link>
          <div className="flex items-center gap-5">
            <a
              href={SITE_CONTACTS.phoneHref}
              className="hidden sm:inline-block text-sm font-medium text-ink tabular-nums hover:text-accent transition-colors"
            >
              {SITE_CONTACTS.phoneDisplay}
            </a>
            <Link
              href={`/?hall=${hall.id}#calculator`}
              className="inline-flex items-center justify-center bg-ink text-surface px-4 py-2.5 text-sm font-medium rounded-[2px] hover:bg-accent transition-colors"
            >
              Рассчитать смету
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Breadcrumb + Hero */}
        <section className="border-b border-hairline">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
            <div className="mb-8 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
              <Link
                href="/#halls"
                className="inline-flex items-center gap-1.5 hover:text-ink transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Ко всем залам</span>
              </Link>
              <span>
                Москва · ул. Примерная, д. 1 · {hall.floor} этаж
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
              {/* Left: Gallery */}
              <div className="lg:col-span-7">
                <HallGallery hallName={hall.name} photos={hall.photos} />
              </div>

              {/* Right: Passport & CTA */}
              <div className="lg:col-span-5 bg-surface border border-hairline p-6 sm:p-8 flex flex-col gap-6">
                <div>
                  <p className="text-xs uppercase tracking-[0.14em] text-muted mb-2">
                    Конференц-зал · {hall.floor} этаж
                  </p>
                  <h1 className="font-serif text-3xl sm:text-4xl font-normal text-ink">
                    «{hall.name}»
                  </h1>
                  <p className="mt-3 text-sm leading-relaxed text-muted">
                    {hall.description}
                  </p>
                </div>

                {/* Key metrics */}
                <dl className="grid grid-cols-3 border-y border-hairline py-4 text-center tabular-nums">
                  <div className="border-r border-hairline px-2">
                    <dt className="text-[11px] text-muted">Площадь</dt>
                    <dd className="mt-1 text-base font-medium text-ink">
                      {hall.areaSqm} м²
                    </dd>
                  </div>
                  <div className="border-r border-hairline px-2">
                    <dt className="text-[11px] text-muted">Этаж</dt>
                    <dd className="mt-1 text-base font-medium text-ink">
                      {hall.floor} этаж
                    </dd>
                  </div>
                  <div className="px-2">
                    <dt className="text-[11px] text-muted">Сеты</dt>
                    <dd className="mt-1 text-base font-medium text-ink">
                      09–23
                    </dd>
                  </div>
                </dl>

                {/* Seating matrix + Architectural SVG Diagram */}
                <div>
                  <h2 className="text-xs uppercase tracking-[0.12em] text-muted font-medium mb-3">
                    Рассадка и вместимость
                  </h2>
                  <HallSeatingTabs
                    hallId={hall.id}
                    areaSqm={hall.areaSqm}
                    seatingCapacity={hall.seatingCapacity}
                  />
                </div>

                {/* Pricing matrix */}
                <div>
                  <h2 className="text-xs uppercase tracking-[0.12em] text-muted font-medium mb-3">
                    Стоимость по сетам
                  </h2>
                  <dl className="divide-y divide-hairline border border-hairline text-sm tabular-nums">
                    {RENTAL_SETS.map((setSpec) => (
                      <div
                        key={setSpec.id}
                        className="px-4 py-2.5 flex justify-between"
                      >
                        <dt className="text-muted">
                          {setSpec.label} · {setSpec.timeLabel}
                        </dt>
                        <dd className="font-medium text-ink">
                          {formatRub(hall.pricing.sets[setSpec.id])}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-2.5 text-xs leading-relaxed text-muted tabular-nums">
                    Финальная уборка — {formatRub(CLEANING_FEE_RUB)} один раз за
                    непрерывный блок аренды внутри дня. Бизнес-канал Wi-Fi на
                    мероприятие — 500 ₽,{" "}
                    {hall.id === "maly"
                      ? "монитор 46 дюймов — +500 ₽ к сету"
                      : "проектор с экраном — +500 ₽ к сету"}
                    , любая расстановка / подготовка зала — 1 000 ₽.
                  </p>
                </div>

                {/* Primary CTA */}
                <Link
                  href={`/?hall=${hall.id}#calculator`}
                  className="w-full inline-flex items-center justify-center bg-ink text-surface px-6 py-4 text-sm font-medium rounded-[2px] hover:bg-accent transition-colors"
                >
                  Выбрать сеты зала «{hall.name}»
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Amenities specification */}
        <section className="border-b border-hairline">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-14">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-surface border border-hairline p-6 sm:p-8">
                <h2 className="font-serif text-2xl font-normal text-ink pb-4 border-b border-hairline">
                  Входит в стоимость сета
                </h2>
                <dl className="divide-y divide-hairline">
                  {INCLUDED_AMENITIES.map((item) => (
                    <div key={item.label} className="py-3.5">
                      <dt className="text-sm font-medium text-ink">{item.label}</dt>
                      <dd className="mt-1 text-sm text-muted">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="bg-surface border border-hairline p-6 sm:p-8">
                <h2 className="font-serif text-2xl font-normal text-ink pb-4 border-b border-hairline">
                  Можно добавить к сету
                </h2>
                <dl className="divide-y divide-hairline">
                  {getOnDemandAmenitiesForHall(hall.id).map((item) => (
                    <div key={item.label} className="py-3.5">
                      <dt className="text-sm font-medium text-ink tabular-nums">
                        {item.label}
                      </dt>
                      <dd className="mt-1 text-sm text-muted">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        </section>

        {/* Other halls */}
        <section className="border-b border-hairline">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-14">
            <h2 className="font-serif text-2xl font-normal text-ink mb-6">
              Другие залы здания
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {otherHalls.map((other) => (
                <Link
                  key={other.id}
                  href={`/halls/${other.id}`}
                  className="bg-surface border border-hairline p-6 flex items-center justify-between gap-4 hover:border-ink transition-colors"
                >
                  <div>
                    <h3 className="font-serif text-xl font-normal text-ink">
                      «{other.name}»
                    </h3>
                    <p className="mt-1 text-xs text-muted tabular-nums">
                      {other.areaSqm} м² · {other.floor} этаж · до{" "}
                      {other.maxCapacity} мест ·{" "}
                      {formatRub(other.pricing.setPrice)} / сет
                    </p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 text-ink shrink-0" />
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
