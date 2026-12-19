import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HALLS, SITE_CONTACTS } from "@/data/halls";
import { getVipOfferBySlug } from "@/lib/db";
import { formatRub } from "@/lib/pricing";
import { VipOfferAcceptForm } from "@/components/VipOfferAcceptForm";

export const dynamic = "force-dynamic";

interface VipOfferPageProps {
  params: Promise<{ slug: string }>;
}

function formatDateRu(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}.${m}.${y}`;
}

export async function generateMetadata({
  params,
}: VipOfferPageProps): Promise<Metadata> {
  const { slug } = await params;
  const offer = await getVipOfferBySlug(slug);
  if (!offer) {
    return { title: "Предложение не найдено — Площадка" };
  }
  return {
    title: `Индивидуальное предложение для ${offer.clientName} — Площадка`,
    robots: { index: false, follow: false },
  };
}

export default async function VipOfferPage({ params }: VipOfferPageProps) {
  const { slug } = await params;
  const offer = await getVipOfferBySlug(slug);

  if (!offer) {
    notFound();
  }

  const hall = HALLS.find((h) => h.id === offer.hallId) ?? HALLS[0];

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <header className="border-b border-hairline bg-canvas">
        <div className="mx-auto max-w-[1080px] px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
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

      <main className="flex-1 mx-auto w-full max-w-[1080px] px-4 sm:px-6 py-10 sm:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* Left: Offer Details & Hall Preview */}
          <div className="lg:col-span-7 space-y-6">
            <div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] uppercase tracking-[0.16em] text-accent font-medium mb-4 tabular-nums">
                <span>Персональное предложение</span>
                <span>·</span>
                <span>Действует до {formatDateRu(offer.validUntil)}</span>
              </div>

              <h1 className="font-serif text-[34px] sm:text-[46px] font-medium leading-[1.08] text-ink">
                Индивидуальное предложение для{" "}
                <span className="italic text-accent">{offer.clientName}</span>
              </h1>
            </div>

            <div className="relative aspect-[4/3] w-full overflow-hidden border border-hairline bg-subtle">
              <Image
                src={hall.photos[0].src}
                alt={hall.photos[0].alt}
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 58vw"
                className="object-cover photo-warm"
              />
            </div>

            {/* Included Mansion Value */}
            <div className="bg-obsidian text-ivory border border-darkline p-6 sm:p-8 space-y-4">
              <p className="text-[11px] uppercase tracking-[0.14em] text-accent-warm">
                Что уже входит в условия площадки
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 text-xs leading-relaxed">
                {/* Временно скрыто до возврата:
                <div>
                  <strong className="block text-ivory font-medium">
                    Парковка во дворе
                  </strong>
                  <span className="text-warm-muted">
                    Закрытый двор на ул. Примерная, 1 в 5 минутах от метро.
                  </span>
                </div>
                <div>
                  <strong className="block text-ivory font-medium">
                    Кухня и зерновой кофе
                  </strong>
                  <span className="text-warm-muted">
                    Отдельная кухня на этаже: кофе, чай и питьевая вода без доплат.
                  </span>
                </div>
                */}
                <div>
                  <strong className="block text-ivory font-medium">
                    Тихий двор здания
                  </strong>
                  <span className="text-warm-muted">
                    Вход со двора на ул. Примерная, 1 в 5 минутах от метро без турникетов БЦ.
                  </span>
                </div>
                <div>
                  <strong className="block text-ivory font-medium">
                    Мебель и оснащение
                  </strong>
                  <span className="text-warm-muted">
                    Столы и стулья в зале, флипчарт, кондиционер и гардероб на этаже.
                  </span>
                </div>
                <div>
                  <strong className="block text-ivory font-medium">
                    Готовность и документы
                  </strong>
                  <span className="text-warm-muted">
                    Сопровождение управляющего, прямой договор и закрывающие акты ИП/ООО.
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Fixed Price & One-Click Acceptance */}
          <aside className="lg:col-span-5 lg:sticky lg:top-10 bg-surface border border-hairline p-6 sm:p-8 space-y-6">
            <div className="pb-5 border-b border-hairline">
              <span className="block text-[11px] uppercase tracking-[0.12em] text-muted">
                Параметры зала и пакета
              </span>
              <p className="mt-2 text-base font-medium text-ink leading-snug">
                {offer.durationLabel}
              </p>
              <p className="mt-1 text-xs text-muted">
                {SITE_CONTACTS.address} · {hall.floor} этаж
              </p>
            </div>

            {offer.comment && (
              <div className="pb-5 border-b border-hairline">
                <span className="block text-[11px] uppercase tracking-[0.12em] text-muted mb-1.5">
                  Персональный комментарий площадки
                </span>
                <p className="text-sm leading-relaxed text-ink">
                  {offer.comment}
                </p>
              </div>
            )}

            <div className="pb-5 border-b border-hairline flex items-baseline justify-between gap-4 tabular-nums">
              <div>
                <span className="block text-xs uppercase tracking-[0.1em] text-muted">
                  Персональная стоимость
                </span>
                <span className="block text-[11px] text-muted mt-0.5">
                  Действует до {formatDateRu(offer.validUntil)}
                </span>
              </div>
              <span className="font-serif text-4xl font-semibold text-ink whitespace-nowrap shrink-0">
                {formatRub(offer.customPriceRub)}
              </span>
            </div>

            <VipOfferAcceptForm slug={offer.slug} initialStatus={offer.status} />
          </aside>
        </div>
      </main>

      <footer className="border-t border-hairline bg-canvas">
        <div className="mx-auto max-w-[1080px] px-4 sm:px-6 py-8 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
          <span>
            {SITE_CONTACTS.brand} · {SITE_CONTACTS.address}
          </span>
          <Link
            href="/"
            className="underline underline-offset-4 hover:text-ink transition-colors"
          >
            Перейти на основной сайт площадки →
          </Link>
        </div>
      </footer>
    </div>
  );
}
