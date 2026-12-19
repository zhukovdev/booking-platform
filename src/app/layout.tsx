import type { Metadata } from "next";
import { Golos_Text, Spectral } from "next/font/google";
import Script from "next/script";
import "./globals.css";

const spectral = Spectral({
  subsets: ["cyrillic", "latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-cormorant",
  display: "swap",
});

const golos = Golos_Text({
  subsets: ["cyrillic", "latin"],
  weight: ["400", "500", "600"],
  variable: "--font-golos",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://example.com"),
  title:
    "Площадка — Конференц-залы и переговорные в здании в центре города",
  description:
    "Аренда трёх залов от 30 до 60 м² в историческом здании в центре города в 5 минутах от метро. Утренние, дневные и вечерние сеты и мгновенный расчёт сметы.",
  openGraph: {
    title:
      "Площадка — Конференц-залы и переговорные в здании в центре города",
    description:
      "3 зала на 20–50 гостей в историческом здании в центре города (5 мин от метро). Сеты 09–23 и онлайн-расчёт сметы.",
    url: "https://example.com",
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
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "EventVenue",
  name: "Площадка — Конференц-залы и переговорные",
  url: "https://example.com",
  telephone: "+7-000-000-00-00",
  address: {
    "@type": "PostalAddress",
    streetAddress: "ул. Примерная, д. 1",
    addressLocality: "Москва",
    addressCountry: "RU",
  },
  openingHours: "Mo-Su 09:00-23:00",
  maximumAttendeeCapacity: 50,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" className={`${spectral.variable} ${golos.variable}`}>
      <body className="bg-canvas text-ink font-sans antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {children}
        {process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_METRIKA_ID && (
          <Script id="yandex-metrika" strategy="afterInteractive">
            {`
              (function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};
              m[i].l=1*new Date();
              for (var j = 0; j < document.scripts.length; j++) {if (document.scripts[j].src === r) { return; }}
              k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})
              (window, document, "script", "https://mc.yandex.ru/metrika/tag.js", "ym");
              ym(${process.env.NEXT_PUBLIC_METRIKA_ID}, "init", {
                clickmap:true,
                trackLinks:true,
                accurateTrackBounce:true,
                webvisor:true
              });
            `}
          </Script>
        )}
      </body>
    </html>
  );
}
