import type { Metadata } from "next";
import Link from "next/link";
import { SITE_CONTACTS } from "@/data/halls";
import { buildPrivacyMetadata } from "@/lib/seo-metadata";

export function generateMetadata(): Metadata {
  return buildPrivacyMetadata();
}

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-hairline bg-canvas">
        <div className="mx-auto max-w-[960px] px-4 sm:px-6 py-5 flex items-center justify-between">
          <Link
            href="/"
            className="font-serif text-lg font-medium tracking-[0.12em] uppercase text-ink"
          >
            {SITE_CONTACTS.brand}
          </Link>
          <Link
            href="/"
            className="text-sm text-muted hover:text-ink transition-colors"
          >
            ← Вернуться на главную
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-[960px] px-4 sm:px-6 py-12 sm:py-16">
        <div className="bg-surface border border-hairline p-6 sm:p-10 space-y-6">
          <h1 className="font-serif text-3xl font-normal text-ink">
            Политика обработки персональных данных
          </h1>
          <p className="text-sm leading-relaxed text-muted">
            Настоящая политика определяет порядок обработки и защиты
            персональных данных пользователей сайта{" "}
            <span className="text-ink">example.com</span> в соответствии с
            Федеральным законом от 27.07.2006 № 152-ФЗ «О персональных данных».
          </p>
          <div className="space-y-4 text-sm leading-relaxed text-muted">
            <p>
              <strong className="text-ink font-medium">
                1. Состав обрабатываемых данных.
              </strong>{" "}
              При оформлении заявки на расчёт или бронирование конференц-зала
              пользователь добровольно предоставляет имя, контактный номер
              телефона, предпочитаемый способ связи и при необходимости ИНН
              организации для выставления счёта.
            </p>
            <p>
              <strong className="text-ink font-medium">
                2. Цели обработки.
              </strong>{" "}
              Данные используются исключительно для связи с пользователем,
              подтверждения доступности зала, расчёта стоимости и оформления
              документов на аренду помещения по адресу {SITE_CONTACTS.address}.
            </p>
            <p>
              <strong className="text-ink font-medium">
                3. Передача третьим лицам.
              </strong>{" "}
              Персональные данные не передаются третьим лицам, за исключением
              случаев, предусмотренных законодательством РФ.
            </p>
            <p>
              <strong className="text-ink font-medium">
                4. Контактная информация.
              </strong>{" "}
              По вопросам удаления или уточнения данных обращайтесь по телефону{" "}
              <a
                href={SITE_CONTACTS.phoneHref}
                className="text-ink underline tabular-nums"
              >
                {SITE_CONTACTS.phoneDisplay}
              </a>
              .
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
