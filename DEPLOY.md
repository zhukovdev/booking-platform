# Продакшен-деплой `example.com` (VPS + Docker + PostgreSQL 16 + Nginx)

Целевой контур работает полностью автономно на выделенном сервере заказчика (Node.js 22 `standalone` + локальный PostgreSQL 16 + автобэкапы `pg_dump` + Nginx) без зависимостей от Vercel и облачного Supabase (соблюдение 152-ФЗ).

## 1. Подготовка `.env` на сервере

Скопируйте шаблон и заполните секреты:

```bash
cp .env.example .env
chmod 600 .env
```

Сгенерируйте SHA-256 хеш пароля для `/admin` и случайные секреты сессий / Telegram Webhook:

```bash
# Хеш пароля администратора -> вставьте в ADMIN_PASSWORD_SHA256 (ADMIN_PASSWORD оставьте пустым)
printf '%s' 'ВАШ_ПАРОЛЬ_АДМИНКИ' | shasum -a 256 | awk '{print $1}'

# Случайные секреты -> вставьте в ADMIN_SESSION_SECRET и TELEGRAM_WEBHOOK_SECRET
openssl rand -hex 32
openssl rand -hex 24
```

Обязательные переменные в `.env`:
- `POSTGRES_PASSWORD` и `DATABASE_URL`
- `NEXT_PUBLIC_SITE_URL=https://example.com`
- `ADMIN_PASSWORD_SHA256` и `ADMIN_SESSION_SECRET`
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`
- Опционально: `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CALENDAR_ID`, `GOOGLE_SPREADSHEET_ID`, `GOOGLE_SHEETS_TAB_NAME`, `DADATA_API_KEY`.

## 2. Запуск контейнеров и автоматический накат миграций

```bash
docker compose up -d --build
```

Что происходит автоматически:
1. Поднимается `postgres` (`postgres:16-alpine`, `TZ=Europe/Moscow`) и проходит `pg_isready`.
2. Одноразовый сервис `migrate` применяет все неприменённые SQL-миграции из `db/migrations/*.sql` под `pg_advisory_lock`.
3. Стартует `app` (`127.0.0.1:3000`, непривилегированный пользователь `nextjs`, `output: "standalone"`).
4. Стартует `backup` (ежедневный сжатый дамп `pg_dump -Fc` с проверкой `pg_restore --list` и ротацией за `BACKUP_KEEP_DAYS`, по умолчанию 14 дней).

Проверка здоровья приложения и БД:

```bash
curl -fsS http://127.0.0.1:3000/api/health
```

Ожидаемый ответ: HTTP `200` с `"ok":true,"db":{"connected":true}`.

## 3. Подключение Nginx и TLS

1. Выпустите сертификат Let's Encrypt для `example.com` и `www.example.com`.
2. Скопируйте конфиг [`deploy/nginx/example.com.conf`](./deploy/nginx/example.com.conf) в `/etc/nginx/sites-available/example.com.conf`, активируйте симлинк и проверьте синтаксис:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

Конфиг обеспечивает:
- одношаговый `301` для `http -> https` и `www -> non-www`, а также старых `.html`/`.php` страниц;
- принудительный `proxy_set_header X-Real-IP $remote_addr;` (защита серверного rate-limit от спуфинга заголовков);
- `limit_req_zone` для `/api/admin` и `/api/booking`.

## 4. Привязка Telegram Webhook после переключения DNS

Откройте `https://example.com/admin`, войдите с вашим паролем администратора и в блоке **Telegram-бот** нажмите **«Сохранить и тест»** (токен читается строго из `.env`, сервер автоматически зарегистрирует HTTPS Webhook с секретом `TELEGRAM_WEBHOOK_SECRET`).

## 5. Ручной бэкап и восстановление БД

Создать внеочередной проверенный дамп перед обновлением:

```bash
docker compose exec backup /bin/sh /scripts/backup-db.sh
```

Проверить список архивов и восстановить БД из дампа:

```bash
docker compose exec backup ls -lh /backups

# Восстановление из выбранного файла дампа:
docker compose exec -T backup pg_restore \
  --clean --if-exists --no-owner --no-acl \
  -h postgres -U "${POSTGRES_USER:-booking}" -d "${POSTGRES_DB:-booking}" \
  /backups/booking_YYYYMMDDTHHMMSSZ.dump
```
