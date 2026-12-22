import type { Metadata } from "next";
import { Golos_Text, Spectral } from "next/font/google";
import Script from "next/script";
import { buildRootMetadata } from "@/lib/seo-metadata";
import { getSiteOrigin } from "@/lib/site-url";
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

export function generateMetadata(): Metadata {
  return buildRootMetadata();
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const siteOrigin = getSiteOrigin();
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "EventVenue",
    name: "Площадка — Конференц-залы и переговорные",
    url: siteOrigin,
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

  return (
    <html lang="ru" className={`${spectral.variable} ${golos.variable}`}>
      <body className="bg-canvas text-ink font-sans antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {children}
        {process.env.NODE_ENV === "production" && (
          <Script id="yandex-metrika" strategy="afterInteractive">
            {`
              (function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};
              m[i].l=1*new Date();
              for (var j = 0; j < document.scripts.length; j++) {if (document.scripts[j].src === r) { return; }}
              k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})
              (window, document, "script", "https://mc.yandex.ru/metrika/tag.js", "ym");
              ym(10000000, "init", {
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
