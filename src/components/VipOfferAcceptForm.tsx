"use client";

import { FormEvent, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { SITE_CONTACTS } from "@/data/halls";

interface VipOfferAcceptFormProps {
  slug: string;
  initialStatus: "sent" | "accepted";
}

export function VipOfferAcceptForm({
  slug,
  initialStatus,
}: VipOfferAcceptFormProps) {
  const [status, setStatus] = useState<"sent" | "accepted">(initialStatus);
  const [contact, setContact] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAccept = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/offer/${encodeURIComponent(slug)}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientContact: contact }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Не удалось отправить подтверждение.");
        return;
      }
      setStatus("accepted");
    } catch {
      setError("Сетевая ошибка. Позвоните нам по номеру +7 (000) 000-00-00.");
    } finally {
      setLoading(false);
    }
  };

  if (status === "accepted") {
    return (
      <div className="p-6 bg-canvas border border-success/40 space-y-2">
        <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-success font-medium">
          <Check className="h-4 w-4" />
          <span>Предложение подтверждено</span>
        </div>
        <p className="text-sm text-ink leading-relaxed">
          Спасибо! Управляющий получил ваш ответ и закрепил за вами предложенные
          условия. Скоро свяжемся, чтобы подтвердить детали брони.
        </p>
        <p className="text-xs text-muted tabular-nums">
          Прямая связь с площадкой: {SITE_CONTACTS.phoneDisplay}
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleAccept} className="space-y-4">
      <div>
        <label
          htmlFor="vip-contact"
          className="block text-xs text-muted mb-1.5"
        >
          Ваш телефон или Telegram для связи (по желанию)
        </label>
        <input
          id="vip-contact"
          type="text"
          placeholder="+7 (999) 123-45-67 или @username"
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          className="w-full h-11 px-3.5 border border-hairline bg-canvas/50 text-sm text-ink rounded-[2px] focus:outline-none focus:border-ink"
        />
      </div>

      {error && <p className="text-xs text-accent">{error}</p>}

      <button
        type="submit"
        disabled={loading}
        className="w-full inline-flex items-center justify-center gap-2 bg-ink text-surface px-6 py-4 text-sm font-medium rounded-[2px] hover:bg-accent transition-colors cursor-pointer disabled:opacity-60"
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Фиксируем условия...</span>
          </>
        ) : (
          <span>Принять предложение</span>
        )}
      </button>
    </form>
  );
}
