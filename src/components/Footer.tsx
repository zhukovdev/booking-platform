import Link from "next/link";
import { SITE_CONTACTS } from "@/data/halls";

export function Footer() {
  return (
    <footer className="bg-canvas pb-20 lg:pb-0">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-muted">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-serif text-sm tracking-[0.12em] text-ink uppercase">
              {SITE_CONTACTS.brand}
            </span>
            <span>{SITE_CONTACTS.address}</span>
            <span className="tabular-nums">{SITE_CONTACTS.hours}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <Link
              href="/privacy"
              className="hover:text-ink transition-colors underline underline-offset-4"
            >
              Политика конфиденциальности
            </Link>
            <span className="tabular-nums">
              © {new Date().getFullYear()} example.com
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
