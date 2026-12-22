import type { Metadata } from "next";
import { HALLS } from "@/data/halls";
import { formatRub } from "@/lib/pricing";
import { buildSiteUrl, getSiteOrigin } from "@/lib/site-url";
import type { GuestEventRecord } from "@/types/records";

export function buildRootMetadata(): Metadata {
  const siteOrigin = getSiteOrigin();

  return {
    metadataBase: new URL(siteOrigin),
    title:
      "Площадка — Конференц-залы и переговорные в здании в центре города",
    description:
      "Аренда трёх залов от 30 до 60 м² в историческом здании в центре города в 5 минутах от метро. Утренние, дневные и вечерние сеты и мгновенный расчёт сметы.",
    openGraph: {
      title:
        "Площадка — Конференц-залы и переговорные в здании в центре города",
      description:
        "3 зала на 20–50 гостей в историческом здании в центре города (5 мин от метро). Сеты 09–23 и онлайн-расчёт сметы.",
      url: siteOrigin,
      siteName: "Площадка",
      locale: "ru_RU",
      type: "website",
      images: [
        {
          url: "/images/halls/alpha-1.jpg",
          width: 2000,
          height: 1500,
          alt: "Конференц-зал «Альфа» в здании на Площадка",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
    },
  };
}

export function buildHomeMetadata(): Metadata {
  return {
    alternates: {
      canonical: "/",
    },
  };
}

export function buildHallMetadata(slug: string): Metadata {
  const hall = HALLS.find((h) => h.id === slug);
  if (!hall) {
    return {
      title: "Зал не найден — Площадка",
      robots: { index: false, follow: false },
    };
  }

  const canonicalPath = `/halls/${hall.id}`;

  return {
    title: `Конференц-зал «${hall.name}» (${hall.areaSqm} м², до ${hall.maxCapacity} мест) — Площадка`,
    description: `Аренда конференц-зала «${hall.name}» площадью ${hall.areaSqm} м² на ${hall.floor} этаже исторического здания в центре города в 5 минутах от метро. До ${hall.maxCapacity} гостей, сеты по ${formatRub(hall.pricing.setPrice)}.`,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: `Конференц-зал «${hall.name}» — Площадка`,
      description: `${hall.areaSqm} м² · до ${hall.maxCapacity} мест · метро (5 мин)`,
      url: buildSiteUrl(canonicalPath),
      siteName: "Площадка",
      locale: "ru_RU",
      type: "website",
      images: [
        {
          url: hall.photos[0].src,
          width: 2000,
          height: 1500,
          alt: hall.photos[0].alt,
        },
      ],
    },
  };
}

export function buildPrivacyMetadata(): Metadata {
  const description =
    "Политика обработки и защиты персональных данных пользователей сайта example.com («Площадка») в соответствии с Федеральным законом № 152-ФЗ.";

  return {
    title: "Политика конфиденциальности — Площадка",
    description,
    alternates: {
      canonical: "/privacy",
    },
    openGraph: {
      title: "Политика конфиденциальности — Площадка",
      description,
      url: buildSiteUrl("/privacy"),
      siteName: "Площадка",
      locale: "ru_RU",
      type: "website",
    },
  };
}

export function buildGuestEventMetadata(
  event: GuestEventRecord | null
): Metadata {
  if (!event) {
    return {
      title: "Приглашение не найдено — Площадка",
      robots: { index: false, follow: false },
    };
  }
  return {
    title: `${event.title} — Приглашение на Площадка`,
    description: `Ждём вас ${event.eventDate} в ${event.startTime}. Адрес: г. Москва, ул. Примерная, д. 1 (5 мин от метро).`,
    robots: { index: false, follow: false },
  };
}
