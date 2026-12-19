import Image from "next/image";
import { INCLUDED_AMENITIES, ON_DEMAND_AMENITIES } from "@/data/halls";
import { TechRiderSection } from "@/components/TechRiderSection";

/**
 * Глубокий графитовый блок «Паспорт площадки» (#181715).
 * Создаёт сильный журнальный контраст между светлыми секциями и подчёркивает
 * финансовую выгоду площадки на фоне отелей и коворкингов центра города.
 */
export function AmenitiesSection() {
  return (
    <section id="amenities" className="bg-obsidian text-ivory border-b border-darkline">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
        {/* Editorial Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-12 border-b border-darkline">
          <div>
            <p className="text-xs text-accent-warm mb-2.5">
              03 / Устройство площадки
            </p>
            <h2 className="font-serif text-[28px] sm:text-[38px] font-medium leading-[1.12] tracking-[-0.01em] text-ivory text-balance">
              Что входит и что можно добавить
            </h2>
          </div>
          <p className="text-sm text-warm-muted max-w-md leading-relaxed">
            Мебель, флипчарт, кондиционеры и гардероб на этаже уже входят в сет.
            Технику и подготовку зала вы добавляете только если они нужны.
          </p>
        </div>

        {/* Временно скрыто до возврата: карточки «Парковка во дворе» и «Кухня на этаже»
        <div className="py-10 border-b border-darkline grid grid-cols-1 md:grid-cols-2 gap-8 md:divide-x md:divide-darkline">
          <div className="md:pr-6">
            <span className="text-xs text-accent-warm">
              Парковка во дворе
            </span>
            <p className="mt-2 font-serif text-2xl sm:text-[26px] font-semibold leading-tight text-ivory">
              Место для спикера
            </p>
            <p className="mt-2 text-sm text-warm-muted leading-relaxed">
              В закрытом дворе здания есть два гостевых места — заранее
              закрепим одно за машиной спикера или организатора.
            </p>
          </div>

          <div className="md:px-8">
            <span className="text-xs text-accent-warm">
              Своя кухня на этаже
            </span>
            <p className="mt-2 font-serif text-2xl sm:text-[26px] font-semibold leading-tight text-ivory">
              Кофе-пауза без доплат
            </p>
            <p className="mt-2 text-sm text-warm-muted leading-relaxed">
              Отдельная кухня с зерновым кофе, чаем и питьевой водой открыта весь
              день — без доплаты за каждого гостя и пробкового сбора.
            </p>
          </div>
        </div>
        */}

        {/* Open Two-Column Specification */}
        <div className="py-12 grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16">
          {/* Included */}
          <div>
            <div className="pb-4 border-b border-darkline">
              <h3 className="font-serif text-2xl sm:text-[26px] font-medium text-ivory">
                Входит в стоимость сета
              </h3>
            </div>
            <dl className="divide-y divide-darkline">
              {INCLUDED_AMENITIES.map((item) => (
                <div
                  key={item.label}
                  className="py-4 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4"
                >
                  <dt className="sm:col-span-5 text-sm font-medium text-ivory">
                    {item.label}
                  </dt>
                  <dd className="sm:col-span-7 text-sm leading-relaxed text-warm-muted">
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {/* On demand */}
          <div>
            <div className="pb-4 border-b border-darkline">
              <h3 className="font-serif text-2xl sm:text-[26px] font-medium text-ivory">
                Можно добавить к сету
              </h3>
            </div>
            <dl className="divide-y divide-darkline">
              {ON_DEMAND_AMENITIES.map((item) => (
                <div
                  key={item.label}
                  className="py-4 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4"
                >
                  <dt className="sm:col-span-5 text-sm font-medium text-ivory tabular-nums">
                    {item.label}
                  </dt>
                  <dd className="sm:col-span-7 text-sm leading-relaxed text-warm-muted">
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <p className="pb-10 border-b border-darkline text-sm text-warm-muted leading-relaxed tabular-nums">
          Финальная уборка — 1 000 ₽ один раз за непрерывный блок аренды внутри
          дня (если берёте два или три соседних сета, сумма не удваивается).
        </p>

        {/* Technical Passport / Rider for Event Managers */}
        <TechRiderSection />

        {/* Mansion Foyer Feature Strip */}
        <div className="pt-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 relative aspect-[4/3] w-full overflow-hidden border border-darkline">
            <Image
              src="/images/halls/foyer.jpg"
              alt="Холл и зона ожидания здания на Площадка"
              fill
              sizes="(max-width: 1024px) 100vw, 42vw"
              className="object-cover photo-warm"
            />
          </div>
          <div className="lg:col-span-7 space-y-5">
            <p className="text-xs text-warm-muted">
              Атмосфера и приватность
            </p>
            <h3 className="font-serif text-2xl sm:text-[30px] font-medium leading-tight text-ivory text-balance">
              Спокойный деловой этаж без шума центра города
            </h3>
            <p className="text-sm sm:text-[15px] leading-relaxed text-warm-muted max-w-2xl">
              Гости заходят с тихого двора прямо на ваш этаж — без турникетов и
              очередей за разовыми пропусками. Рядом с залами можно открыть
              отдельный тихий кабинет для подготовки спикеров или закрытых бесед.
            </p>
            <dl className="pt-4 border-t border-darkline grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
              <div>
                <dt className="text-xs text-warm-muted">Интернет</dt>
                <dd className="mt-1 text-sm font-medium text-ivory">
                  Бизнес-канал Wi-Fi (500 ₽)
                </dd>
              </div>
              {/* Временно скрыто до возврата:
              <div>
                <dt className="text-xs text-warm-muted">Парковка</dt>
                <dd className="mt-1 text-sm font-medium text-ivory">
                  По резерву во дворе
                </dd>
              </div>
              */}
              <div>
                <dt className="text-xs text-warm-muted">Документы</dt>
                <dd className="mt-1 text-sm font-medium text-ivory">
                  Договор и акты ИП/ООО
                </dd>
              </div>
              <div>
                <dt className="text-xs text-warm-muted">Время работы</dt>
                <dd className="mt-1 text-sm font-medium text-ivory">
                  09:00 — 23:00
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}
