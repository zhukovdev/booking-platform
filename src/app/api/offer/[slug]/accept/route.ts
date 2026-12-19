import { NextResponse } from "next/server";
import { acceptVipOffer, getVipOfferBySlug } from "@/lib/db";
import { formatRub } from "@/lib/pricing";
import { sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const existing = await getVipOfferBySlug(slug);
    if (!existing) {
      return NextResponse.json(
        { error: "Предложение не найдено" },
        { status: 404 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const clientContact = body.clientContact
      ? String(body.clientContact).trim()
      : null;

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
    console.error("[VipOfferAccept:Error]", err);
    return NextResponse.json(
      { error: "Не удалось подтвердить предложение. Попробуйте ещё раз." },
      { status: 500 }
    );
  }
}
