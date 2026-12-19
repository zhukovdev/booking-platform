"use client";

import { useState } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { TECH_RIDER_PLAIN_TEXT, TECH_RIDER_SPECS } from "@/data/techRider";

export function TechRiderSection() {
  const [expanded, setExpanded] = useState(true);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(TECH_RIDER_PLAIN_TEXT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="mt-12 border border-darkline bg-[#1E1D1A]">
      {/* Header / Toggle Bar */}
      <div className="p-6 sm:px-8 sm:py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-darkline">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-left flex items-center justify-between sm:justify-start gap-4 cursor-pointer group"
        >
          <div>
            <span className="block text-[11px] uppercase tracking-[0.14em] text-accent-warm">
              Для организаторов и технических специалистов
            </span>
            <h3 className="mt-1 font-serif text-2xl sm:text-[28px] font-medium text-ivory">
              Технический райдер площадки
            </h3>
          </div>
          <ChevronDown
            className={`h-5 w-5 text-warm-muted transition-transform shrink-0 ${
              expanded ? "rotate-180" : ""
            }`}
          />
        </button>

        <button
          type="button"
          onClick={handleCopy}
          className="shrink-0 inline-flex items-center justify-center gap-2 border border-ivory/30 bg-obsidian px-4 py-2.5 text-xs font-medium text-ivory rounded-[2px] hover:border-ivory transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-accent-warm" />
              <span>Скопировано</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Скопировать техрайдер</span>
            </>
          )}
        </button>
      </div>

      {/* Expandable Tech Specs Grid */}
      {expanded && (
        <dl className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
          {TECH_RIDER_SPECS.map((spec) => (
            <div key={spec.category} className="space-y-1.5">
              <dt className="text-[11px] uppercase tracking-[0.12em] text-accent-warm">
                {spec.category}
              </dt>
              <dd className="text-sm font-medium text-ivory">{spec.parameter}</dd>
              <dd className="text-xs leading-relaxed text-warm-muted">
                {spec.details}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
