"use client";

import { useEffect } from "react";
import Link from "next/link";
import { SITE_CONTACTS } from "@/data/halls";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[ApplicationError]", error);
  }, [error]);

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col justify-between p-6">
      <header className="mx-auto w-full max-w-[960px] flex items-center justify-between">
        <Link
          href="/"
          className="font-serif text-xl font-semibold tracking-[0.08em] uppercase text-ink"
        >
          {SITE_CONTACTS.brand}
        </Link>
        <a
          href={SITE_CONTACTS.phoneHref}
          className="text-xs sm:text-sm font-medium text-ink tabular-nums"
        >
          {SITE_CONTACTS.phoneDisplay}
        </a>
      </header>

      <main className="mx-auto w-full max-w-lg bg-surface border border-hairline p-8 sm:p-10 space-y-5 text-center">
        <p className="text-[11px] uppercase tracking-[0.14em] text-accent font-medium">
          Временная техническая заминка
        </p>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium text-ink">
          Не удалось открыть страницу
        </h1>
        <p className="text-sm text-muted leading-relaxed">
          Попробуйте обновить экран или позвоните управляющему площадки по
          номеру {SITE_CONTACTS.phoneDisplay}.
        </p>
        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="w-full sm:w-auto bg-ink text-surface px-6 py-3 text-xs font-medium rounded-[2px] hover:bg-accent transition-colors cursor-pointer"
          >
            Попробовать снова
          </button>
          <Link
            href="/"
            className="w-full sm:w-auto border border-hairline bg-canvas text-ink px-6 py-3 text-xs font-medium rounded-[2px] hover:border-ink transition-colors"
          >
            На главную
          </Link>
        </div>
      </main>

      <footer className="text-center text-xs text-muted">
        {SITE_CONTACTS.address}
      </footer>
    </div>
  );
}
