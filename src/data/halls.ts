export type HallId = "alpha" | "beta" | "maly";

export type SetId = "morning" | "day" | "evening";

export type SeatingFormat =
  | "theater"
  | "negotiations"
  | "buffet"
  | "groups";

export interface SeatingFormatSpec {
  id: SeatingFormat;
  label: string;
  description: string;
}

export interface RentalSetSpec {
  id: SetId;
  label: string;
  shortLabel: string;
  timeLabel: string;
  startTime: string;
  endTime: string;
  startHour: number;
  endHour: number;
  hours: number;
}

export interface HallPhoto {
  src: string;
  alt: string;
  caption: string;
}

export interface HallPricing {
  /** Стоимость одного стандартного сета */
  setPrice: number;
  /** Стоимость по каждому сету (утро / день / вечер) */
  sets: Record<SetId, number>;
}

export interface Hall {
  id: HallId;
  name: string;
  subtitle: string;
  floor: number;
  areaSqm: number;
  maxCapacity: number;
  availableSeating: SeatingFormat[];
  seatingCapacity: Record<SeatingFormat, number>;
  purpose: string;
  description: string;
  pricing: HallPricing;
  photos: HallPhoto[];
  highlights: string[];
}

export type AddonBillingMode =
  | "per_set"
  | "per_day"
  | "per_booking"
  | "on_request";

export interface AddonOption {
  id: string;
  title: string;
  description: string;
  priceLabel: string;
  price: number;
  billingMode: AddonBillingMode;
  isFromPrice?: boolean;
  allowCustomNote?: boolean;
}

export interface PrintPackOption {
  id: string;
  title: string;
  description: string;
  price: number;
}

export interface Review {
  id: string;
  author: string;
  date: string;
  eventFormat: string;
  text: string;
}

/** Фиксированный сбор за финальный клининг после каждого непрерывного блока аренды в день */
export const CLEANING_FEE_RUB = 2000;

/** Порог количества сетов для обсуждения индивидуальных условий с управляющим */
export const INDIVIDUAL_TERMS_MIN_SETS = 3;

export const RENTAL_SETS: RentalSetSpec[] = [
  {
    id: "morning",
    label: "Утренний сет",
    shortLabel: "Утро",
    timeLabel: "09:00–14:00",
    startTime: "09:00",
    endTime: "14:00",
    startHour: 9,
    endHour: 14,
    hours: 5,
  },
  {
    id: "day",
    label: "Дневной сет",
    shortLabel: "День",
    timeLabel: "14:00–19:00",
    startTime: "14:00",
    endTime: "19:00",
    startHour: 14,
    endHour: 19,
    hours: 5,
  },
  {
    id: "evening",
    label: "Вечерний сет",
    shortLabel: "Вечер",
    timeLabel: "19:00–23:00",
    startTime: "19:00",
    endTime: "23:00",
    startHour: 19,
    endHour: 23,
    hours: 4,
  },
];

export const SITE_CONTACTS = {
  brand: "ПЛОЩАДКА",
  address: "г. Москва, ул. Примерная, д. 1",
  phoneDisplay: "+7 (000) 000-00-00",
  phoneHref: "tel:+70000000000",
  hours: "09:00–23:00",
  telegramUrl: "https://t.me/example",
  telegramPhone: "70000000000",
  whatsappUrl: "https://api.whatsapp.com/send/?phone=70000000000",
  vkUrl: "https://vk.com/example",
  coordinates: [55.755800, 37.617600] as [number, number],
  yandexRouteUrl: "https://yandex.ru/maps/?rtext=~55.755800,37.617600",
  metroStations: [
    { name: "Станция 1", walkMinutes: 5, line: "Линия 1" },
    {
      name: "Станция 2",
      walkMinutes: 10,
      line: "Линия 1 / Линия 2",
    },
    {
      name: "Станция 3",
      walkMinutes: 12,
      line: "Линия 3",
    },
  ],
};

export const SEATING_FORMATS: SeatingFormatSpec[] = [
  {
    id: "theater",
    label: "Театр",
    description: "Расстановка стульев рядами по залу",
  },
  {
    id: "negotiations",
    label: "Переговоры",
    description: "Столы одним блоком в центре зала, стулья вокруг стола",
  },
  {
    id: "buffet",
    label: "Фуршет",
    description: "Столы у стены зала, стулья по периметру вдоль стен",
  },
  {
    id: "groups",
    label: "Рабочие группы",
    description:
      "Отдельные прямоугольные столы 120×60 см (2 чел. по длинной стороне, 1 по короткой)",
  },
];

export const HALLS: Hall[] = [
  {
    id: "alpha",
    name: "Альфа",
    subtitle: "Зал для переговоров с овальным столом",
    floor: 2,
    areaSqm: 50,
    maxCapacity: 30,
    availableSeating: ["theater", "negotiations", "buffet"],
    seatingCapacity: {
      theater: 22,
      negotiations: 22,
      buffet: 30,
      groups: 20,
    },
    purpose: "Переговоры, советы директоров, деловые встречи, презентации",
    description:
      "Светлый зал с высокими потолками, окнами в тихий двор и овальным столом, за которым все участники видят друг друга.",
    pricing: {
      setPrice: 8000,
      sets: {
        morning: 8000,
        day: 8000,
        evening: 8000,
      },
    },
    photos: [
      {
        src: "/images/halls/alpha-1.jpg",
        alt: "Зал «Альфа» — общий вид с овальным столом и экраном",
        caption: "Зал «Альфа», 50 м² — овальный стол и экран",
      },
      {
        src: "/images/halls/alpha-2.jpg",
        alt: "Зал «Альфа» — вид вдоль окон и флипчарта",
        caption: "Высокие окна и естественный свет",
      },
      {
        src: "/images/halls/alpha-3.jpg",
        alt: "Зал «Альфа» — рассадка за конференц-столом",
        caption: "Овальный стол до 22 участников",
      },
    ],
    highlights: ["50 м² · 2 этаж", "до 22–30 мест", "Окна во двор · тишина"],
  },
  {
    id: "beta",
    name: "Бета",
    subtitle: "Большой зал для конференций и семинаров",
    floor: 2,
    areaSqm: 60,
    maxCapacity: 50,
    availableSeating: ["theater", "negotiations", "buffet"],
    seatingCapacity: {
      theater: 50,
      negotiations: 26,
      buffet: 50,
      groups: 30,
    },
    purpose: "Конференции, тренинги, семинары, лекции, фуршеты",
    description:
      "Самый большой зал здания: легко перестраивается под лекцию на 50 гостей, практикум в группах или вечерний фуршет.",
    pricing: {
      setPrice: 8000,
      sets: {
        morning: 8000,
        day: 8000,
        evening: 8000,
      },
    },
    photos: [
      {
        src: "/images/halls/beta-1.jpg",
        alt: "Зал «Бета» — театральная рассадка и экран",
        caption: "Зал «Бета», 60 м² — до 50 участников",
      },
      {
        src: "/images/halls/beta-2.jpg",
        alt: "Зал «Бета» — вид от экрана на зал",
        caption: "Просторный зал с проекционным экраном и флипчартом",
      },
      {
        src: "/images/halls/beta-3.jpg",
        alt: "Зал «Бета» — прямая перспектива рассадки",
        caption: "Рассадка «Театр» для лекций и конференций",
      },
    ],
    highlights: ["60 м² · 2 этаж", "до 50 мест", "Гибкая рассадка"],
  },
  {
    id: "maly",
    name: "Малый зал",
    subtitle: "Камерный зал со столами 120×60 см",
    floor: 3,
    areaSqm: 30,
    maxCapacity: 20,
    availableSeating: ["negotiations", "groups"],
    seatingCapacity: {
      theater: 20,
      negotiations: 14,
      buffet: 20,
      groups: 20,
    },
    purpose:
      "Стратегические сессии, рабочие группы, переговоры за столами 120×60 см",
    description:
      "Тихий зал на третьем этаже с мягким светом — для стратсессий, рабочих групп и переговоров до 20 человек. Доступны комбинации прямоугольных столов 120×60 см (посадка: 2 человека по длинной стороне и 1 по короткой); для презентаций подключается монитор 46 дюймов.",
    pricing: {
      setPrice: 4000,
      sets: {
        morning: 4000,
        day: 4000,
        evening: 4000,
      },
    },
    photos: [
      {
        src: "/images/halls/maly-2.jpg",
        alt: "«Малый зал» — общий план с прямоугольными столами 120×60 см",
        caption: "«Малый зал», 30 м² — прямоугольные столы 120×60 см",
      },
      {
        src: "/images/halls/maly-3.jpg",
        alt: "«Малый зал» — зона у окна и диван",
        caption: "Естественный свет и тихая атмосфера 3 этажа",
      },
    ],
    highlights: ["30 м² · 3 этаж", "до 20 мест", "Столы 120×60 · монитор 46\""],
  },
];

export function getSeatingFormatsForHall(hallId: HallId): SeatingFormatSpec[] {
  const hall = HALLS.find((h) => h.id === hallId) ?? HALLS[0];
  return SEATING_FORMATS.filter((fmt) =>
    hall.availableSeating.includes(fmt.id)
  );
}

export const ADDON_OPTIONS: AddonOption[] = [
  {
    id: "wifi",
    title: "Выделенный бизнес-канал Wi-Fi на мероприятие",
    description:
      "Отдельная сеть Wi-Fi для гостей и кабель LAN к ноутбуку спикера или для трансляции",
    priceLabel: "500 ₽",
    price: 500,
    billingMode: "per_booking",
  },
  {
    id: "projector",
    title: "Проектор и экран с кликером",
    description:
      "Проектор Full HD, экран 200×150 см, кабели HDMI и Type-C — настроим до прихода гостей",
    priceLabel: "+500 ₽ к сету",
    price: 500,
    billingMode: "per_set",
  },
  {
    id: "custom_setup",
    title: "Любая расстановка / подготовка зала к мероприятию",
    description:
      "Бесплатно заказчик может самостоятельно сделать расстановку предоставленного оборудования (столы, стулья и т.д.)",
    priceLabel: "1 000 ₽",
    price: 1000,
    billingMode: "per_booking",
    isFromPrice: false,
    allowCustomNote: true,
  },
  {
    id: "catering",
    title: "Фуршет или горячий кейтеринг",
    description:
      "Поможем организовать фуршет или кофе-брейк. Можно со своим кейтерингом — без пробкового сбора",
    priceLabel: "по запросу",
    price: 0,
    billingMode: "on_request",
  },
];

/**
 * Возвращает список дополнительных опций с учётом выбранного зала:
 * для «Малого зала» вместо проектора с экраном отображается «Монитор 46 дюймов».
 */
export function getAddonOptionsForHall(hallId: HallId): AddonOption[] {
  if (hallId !== "maly") return ADDON_OPTIONS;
  return ADDON_OPTIONS.map((opt) =>
    opt.id === "projector"
      ? {
          ...opt,
          title: "Монитор 46 дюймов",
          description:
            "Монитор 46 дюймов для презентаций, кабели HDMI и Type-C — подключим и проверим до прихода гостей",
        }
      : opt
  );
}

/**
 * Деликатный блок «Полиграфия к утру на стол» (управляется тумблером в /admin).
 */
export const PRINT_PACK_OPTIONS: PrintPackOption[] = [
  {
    id: "badges",
    title: "Именные бейджи на лентах (до 30 шт.)",
    description: "Напечатаем по вашему списку гостей с логотипом и разложим к началу",
    price: 900,
  },
  {
    id: "tablecards",
    title: "Настольные таблички для спикеров",
    description: "Плотный картон 300 г/м², расставим на столах до прихода участников",
    price: 600,
  },
  {
    id: "notepads",
    title: "Блокноты А5 с логотипом и ручки (20 шт.)",
    description: "Разложим готовый рабочий набор на каждое место за столом",
    price: 1500,
  },
];

export const INCLUDED_AMENITIES = [
  {
    label: "Штатная мебель и климат",
    value:
      "Столы и стулья в зале (самостоятельная расстановка бесплатна), кондиционеры и гардероб на этаже",
  },
  {
    label: "Флипчарт и канцелярия",
    value: "Флипчарт с чистым блокнотом, маркеры, бумага А4 и стикеры",
  },
  /* Временно скрыто до возврата:
  {
    label: "Парковка для спикера",
    value:
      "Закрепим машиноместо в закрытом дворе здания по предварительному запросу",
  },
  {
    label: "Кухня и горячие напитки",
    value:
      "Отдельная кухня на этаже: зерновой кофе, чай и питьевая вода без ограничений",
  },
  */
  {
    label: "Тихий закрытый двор",
    value:
      "Окна выходят во внутренний двор исторического здания — шум центра города сюда не долетает",
  },
];

export const ON_DEMAND_AMENITIES = [
  {
    label: "Бизнес-канал Wi-Fi — 500 ₽",
    value:
      "Отдельная сеть на всё мероприятие для гостей и проводной LAN к ноутбуку спикера",
  },
  {
    label: "Проектор или монитор 46\" — +500 ₽ к сету",
    value:
      "Проектор Full HD с экраном в залах «Альфа» и «Бета», монитор 46 дюймов в «Малом зале», кабели HDMI / Type-C",
  },
  {
    label: "Любая расстановка / подготовка зала — 1 000 ₽",
    value:
      "Бесплатно заказчик может самостоятельно сделать расстановку предоставленного оборудования (столы, стулья и т.д.)",
  },
  {
    label: "Фуршет и полиграфия — по запросу",
    value:
      "Фуршет или горячий кейтеринг (можно со своим без пробкового сбора), печать бейджей и материалов к началу встречи",
  },
];

export function getOnDemandAmenitiesForHall(
  hallId?: HallId
): { label: string; value: string }[] {
  if (!hallId) return ON_DEMAND_AMENITIES;
  return [
    ON_DEMAND_AMENITIES[0],
    hallId === "maly"
      ? {
          label: "Монитор 46 дюймов — +500 ₽ к сету",
          value:
            "Монитор 46 дюймов для презентаций и демонстрации материалов, кабели HDMI и переходники Type-C",
        }
      : {
          label: "Проектор и экран — +500 ₽ к сету",
          value:
            "Проектор Full HD, экран 200×150 см, переходники HDMI / Type-C и кликер",
        },
    ON_DEMAND_AMENITIES[2],
    ON_DEMAND_AMENITIES[3],
  ];
}

export const REVIEWS: Review[] = [
  {
    id: "rinat",
    author: "Участник мероприятия",
    date: "29 марта",
    eventFormat: "Научно-практический круглый стол",
    text: "Организовывали в этом зале научно-практический круглый стол. Все прошло на высшем уровне. Помещение великолепное, условия аренды адекватные. И очень понравилось отношение собственника помещения, очень теплый прием. Договоренности выполнялись вплоть до мелочей четко и порядочно! С радостью буду и далее использовать это помещение для своих мероприятий.",
  },
  {
    id: "yury",
    author: "Участник мероприятия",
    date: "9 июня",
    eventFormat: "Мастер-класс по дизайну",
    text: "Проводил мастер-класс по дизайну и векторной графике. Слушатели довольны, а значит, я тоже! Очень удобное расположение в центре, тихое и комфортное пространство — не слышно шума от центра города.",
  },
];
