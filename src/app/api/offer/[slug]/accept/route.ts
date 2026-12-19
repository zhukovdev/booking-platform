import { NextResponse } from "next/server";
import {
  DatabaseOperationError,
  acceptVipOffer,
  getVipOfferBySlug,
} from "@/lib/db";
import { readJsonBodyWithLimit } from "@/lib/http";
import { formatRub } from "@/lib/pricing";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { VipOfferAcceptSchema } from "@/lib/schemas";
import { sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

const OFFER_ACCEPT_LIMIT = {
  windowMs: 10 * 60 * 1000,
  maxRequests: 10,
};

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const ip = getClientIp(request);
    const limit = checkRateLimit("offer_accept", ip, OFFER_ACCEPT_LIMIT);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Слишком много запросов. Повторите попытку позже." },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSeconds) },
        }
      );
    }

    const { slug } = await context.params;
    if (!slug || !/^[a-z0-9-]{2,64}$/i.test(slug)) {
      return NextResponse.json(
        { error: "Некорректная ссылка предложения" },
        { status: 400 }
      );
    }

    const existing = await getVipOfferBySlug(slug);
    if (!existing) {
      return NextResponse.json(
        { error: "Предложение не найдено" },
        { status: 404 }
      );
    }

    const rawBody = await readJsonBodyWithLimit(request, 16 * 1024);
    if (!rawBody.ok) {
      return NextResponse.json(
        { error: rawBody.error },
        { status: rawBody.status }
      );
    }

    const parsed = VipOfferAcceptSchema.safeParse(rawBody.data ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Проверьте контактные данные",
        },
        { status: 400 }
      );
    }

    const clientContact = parsed.data.clientContact?.trim() || null;
    const updated = await acceptVipOffer(slug, clientContact);

    const tgMessage = [
      `🌟 VIP-предложение подтверждено клиентом!`,
      `Клиент: ${existing.clientName}`,
      `Условия: ${existing.durationLabel}`,
      `Зафиксированная спеццена: ${formatRub(existing.customPriceRub)}`,
      clientContact ? `Контакт клиента: ${clientContact}` : null,
      `Ссылка: /offer/${slug}`,
    ]
      .filter(Boolean)
      .join("\n");

    const telegramDispatched = await sendTelegramMessage(tgMessage);

    return NextResponse.json({
      ok: true,
      offer: updated,
      telegramDispatched,
    });
  } catch (err) {
    if (err instanceof DatabaseOperationError) {
      return NextResponse.json(
        {
          error:
            "Сервис временно недоступен. Пожалуйста, повторите попытку через минуту.",
        },
        { status: 503 }
      );
    }
    console.error("[VipOfferAccept:Error]", err);
    return NextResponse.json(
      { error: "Не удалось подтвердить предложение. Попробуйте ещё раз." },
      { status: 500 }
    );
  }
}
