# Booking Platform

Система онлайн-бронирования площадки с несколькими залами: расчёт стоимости по сетам, атомарная защита от двойных броней на уровне PostgreSQL, синхронизация с Google Calendar и Google Sheets, админ-панель и управление через Telegram-бота.

> Репозиторий основан на реальном коммерческом проекте. Название площадки, домен, адрес, контакты, фотографии, тарифы и отзывы заменены демонстрационными данными. Архитектура, миграции БД, интеграции и автотесты полностью соответствуют боевой системе.

## Ключевые возможности

- **Конфигуратор и расчёт сметы:** выбор зала, дат и сетов (`Утро` / `День` / `Вечер`), формата рассадки и доп. оснащения, запрет разрывов внутри дня, печатное КП и проверка контрольных чисел ИНН ФНС (с автоподстановкой через DaData).
- **Железная защита от двойных броней в PostgreSQL:** таблица слотов `booking_slots`, триггер `trg_bookings_sync_slots`, частичный уникальный индекс `uq_booking_slots_confirmed_hall_date_set` (`WHERE status = 'confirmed'`) и транзакционные функции `confirm_booking_group` / `cancel_booking_group` с `SELECT ... FOR UPDATE`.
- **Интеграции с Google API (Service Account):**
  - **Google Calendar:** создание и идемпотентное удаление событий по сетам (`Europe/Moscow`), досинхронизация при частичных сетевых сбоях и сохранение `google_event_id` в БД до подтверждённого ответа API (`200/204/404/410`).
  - **Google Sheets:** выгрузка заявок и статусов строго в системный диапазон `A:M` с `valueInputOption=RAW` (защита от Formula Injection и полная неприкосновенность ручных колонок менеджера `N+`).
- **Админ-панель `/admin` и Telegram-бот:** подтверждение и 2-шаговая отмена броней, ручное закрытие телефонных слотов, генерация гостевых страниц `/event/[slug]` (`.ics`) и персональных VIP-офферов `/offer/[slug]`.
- **Продакшен-контур в Docker:** Next.js `output: "standalone"` (непривилегированный контейнер), локальный PostgreSQL 16, транзакционный раннер миграций под `pg_advisory_lock`, честный `GET /api/health` (`200`/`503`), автобэкапы `pg_dump -Fc` с проверкой `pg_restore --list` и конфиг Nginx (`301`, TLS, `X-Real-IP`, `limit_req_zone`).

## Стек

- **Frontend & API:** Next.js 15 (App Router, `standalone`), React 19, TypeScript 5.7, Tailwind CSS 4, Zod 4
- **Database:** PostgreSQL 16, `pg` (`node-postgres` Pool), версионируемые SQL-миграции
- **Quality & CI:** ESLint 9 (Flat Config), Vitest 5 + `@electric-sql/pglite` (интеграционные тесты на реальном движке PostgreSQL), GitHub Actions
- **Infra:** Docker Compose, Nginx, POSIX `pg_dump` backup worker

## Структура проекта

```text
db/migrations/     версионируемые SQL-миграции PostgreSQL 16
deploy/nginx/      конфигурация reverse-proxy Nginx (TLS, 301, rate-limit)
scripts/           раннер миграций (migrate.mjs), бэкапы (backup-db.sh), единая проверка (verify.sh)
src/app/           страницы, SEO-маршруты (robots, sitemap) и API Route Handlers
src/components/    интерфейс витрины, калькулятора, КП и админ-панели
src/data/          залы, сеты, тарифы и оснащение
src/lib/           пул pg, слой БД, расчёт цен, Zod-схемы, Google Calendar/Sheets, Telegram, авторизация
tests/             юнит- и интеграционные тесты (41 тест, включая жизненный цикл брони в PGlite)
```

## Быстрый старт

### Локальная разработка

```bash
npm ci
cp .env.example .env
docker compose up -d postgres
npm run db:migrate
npm run dev
```

### Полная проверка качества (типы + линтер + тесты + сборка)

```bash
./scripts/verify.sh
```

### Боевой запуск в Docker

Подробная инструкция по настройке `.env`, запуску `docker compose up -d --build`, подключению Nginx и восстановлению из бэкапов — в [DEPLOY.md](./DEPLOY.md).
