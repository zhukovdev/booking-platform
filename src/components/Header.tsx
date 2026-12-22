"use client";

import { useState } from "react";
import { Menu, Phone, X } from "lucide-react";
import { SITE_CONTACTS } from "@/data/halls";

const NAV_ITEMS = [
  { label: "Залы", href: "#halls" },
  { label: "Калькулятор", href: "#calculator" },
  { label: "Оснащение", href: "#amenities" },
  { label: "Отзывы", href: "#reviews" },
  { label: "Локация", href: "#location" },
];

export function Header() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 bg-canvas border-b border-hairline">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        <div className="flex h-[68px] items-center justify-between gap-6">
          {/* Brand Wordmark */}
          <div className="flex items-center gap-4">
            <a
              href="#top"
              className="font-serif text-[19px] sm:text-[21px] font-semibold tracking-[0.06em] text-ink uppercase whitespace-nowrap leading-none"
            >
              ПЛОЩАДКА
            </a>
            <span className="hidden xl:inline-block border-l border-hairline pl-4 text-xs text-muted">
              Исторический историческое здание в центре города
            </span>
          </div>

          {/* Desktop Navigation */}
          <nav
            aria-label="Основная навигация"
            className="hidden md:flex items-center gap-7"
          >
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="text-[13px] text-muted hover:text-ink transition-colors"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Right: Hours, Phone, Primary CTA */}
          <div className="hidden lg:flex items-center gap-6">
            <div className="text-right leading-tight">
              <a
                href={SITE_CONTACTS.phoneHref}
                className="block text-sm font-medium text-ink tabular-nums hover:text-accent transition-colors"
              >
                {SITE_CONTACTS.phoneDisplay}
              </a>
              <span className="block text-[11px] text-muted tabular-nums mt-0.5">
                Ежедневно {SITE_CONTACTS.hours}
              </span>
            </div>
            <a
              href="#calculator"
              className="inline-flex items-center justify-center bg-ink text-surface px-5 py-2.5 text-[13px] font-medium rounded-[2px] hover:bg-accent transition-colors whitespace-nowrap"
            >
              Рассчитать смету
            </a>
          </div>

          {/* Mobile right controls */}
          <div className="flex lg:hidden items-center gap-2">
            <a
              href={SITE_CONTACTS.phoneHref}
              aria-label="Позвонить администратору"
              className="inline-flex h-10 px-3 items-center gap-1.5 border border-hairline bg-surface text-xs font-medium text-ink tabular-nums rounded-[2px]"
            >
              <Phone className="h-3.5 w-3.5 text-accent" />
              <span className="hidden sm:inline">{SITE_CONTACTS.phoneDisplay}</span>
              <span className="sm:hidden">Позвонить</span>
            </a>
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label={mobileOpen ? "Закрыть меню" : "Открыть меню"}
              className="inline-flex h-10 w-10 items-center justify-center border border-hairline bg-surface text-ink rounded-[2px]"
            >
              {mobileOpen ? (
                <X className="h-4 w-4" />
              ) : (
                <Menu className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-hairline bg-surface">
          <div className="mx-auto max-w-[1280px] px-4 py-5 flex flex-col gap-4">
            <nav className="flex flex-col">
              {NAV_ITEMS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="text-base text-ink py-2.5 border-b border-hairline/70"
                >
                  {item.label}
                </a>
              ))}
            </nav>
            <div className="pt-1 flex flex-col gap-3">
              <div className="flex items-baseline justify-between">
                <a
                  href={SITE_CONTACTS.phoneHref}
                  className="text-base font-medium text-ink tabular-nums"
                >
                  {SITE_CONTACTS.phoneDisplay}
                </a>
                <span className="text-xs text-muted tabular-nums">
                  Ежедневно {SITE_CONTACTS.hours}
                </span>
              </div>
              <a
                href="#calculator"
                onClick={() => setMobileOpen(false)}
                className="inline-flex items-center justify-center bg-ink text-surface px-4 py-3.5 text-sm font-medium rounded-[2px]"
              >
                Выбрать зал и рассчитать смету
              </a>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
