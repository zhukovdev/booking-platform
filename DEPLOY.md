# Деплой на Vercel + Supabase (`example.com`)

Проект полностью подготовлен под **Vercel Serverless** (без локальных файлов и нативных C++-зависимостей).

## Шаг 1. Настройка базы в Supabase (1 минута)

1. Создайте проект в [Supabase Dashboard](https://supabase.com/dashboard).
2. Перейдите в **SQL Editor** → **New query**.
3. Скопируйте содержимое файла [`supabase/schema.sql`](./supabase/schema.sql) и нажмите **Run** — создадутся все 6 таблиц с включённым RLS и готовыми демо-записями для `/event/demo` и `/offer/demo`.
4. В разделе **Project Settings → API** скопируйте:
   - `Project URL` → `SUPABASE_URL`
   - `service_role` secret key → `SUPABASE_SERVICE_ROLE_KEY`

## Шаг 2. Деплой на Vercel

1. Импортируйте репозиторий в Vercel.
2. В **Settings → Environment Variables** задайте:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ADMIN_PASSWORD` (обязательно, значения по умолчанию нет)
   - `NEXT_PUBLIC_SITE_URL` (опционально, например `https://example.com`)
3. Нажмите **Deploy**.

## Шаг 3. Подключение Telegram-бота

Откройте `https://<ваш-домен>/admin` → блок **Telegram-бот**:
- Вставьте токен от `@BotFather`, нажмите **«Найти автоматически»** (предварительно нажав `/start` в боту) и **«Сохранить и тест»**.
- Сервер автоматически определит текущий HTTPS-домен из заголовков Vercel и зарегистрирует Webhook `/api/telegram/webhook`.
