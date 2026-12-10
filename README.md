# Logistika

Мобильная логистическая платформа для рынка грузоперевозок: клиент публикует груз, водитель предлагает цену, стороны оформляют и отслеживают заказ. Диспетчерский контроль — в веб-кабинете; операторский (updater) кабинет — внутренний staff-инструмент, не публичная роль магазина приложений.

## Состав проекта

- `backend/` — Django 5 + Django REST Framework, PostgreSQL, Redis, Celery и Django Channels.
- `mobile/` — React Native 0.73 + TypeScript для Android и iOS.
- `webapp/` — Telegram Mini App (React + Vite) для клиентов и водителей, вход по Telegram `initData`; см. [webapp/README.md](webapp/README.md).
- `docker-compose.yml` — PostgreSQL, Redis, API, Celery worker и Celery Beat.
- `.github/workflows/ci.yml` — миграции, backend-тесты, OpenAPI, TypeScript, ESLint, Jest и production dependency audit.

Основные домены backend: пользователи и компании, объявления, ставки, заказы и маршрутные точки, чат, платежи и подписки, рейтинги, уведомления, диспетчерский и операторский кабинеты.

## Аутентификация

Войти можно по номеру телефона и паролю или через Telegram. Регистрация через Telegram использует официальный OIDC и бота проекта, настроенного через BotFather. Регистрация по номеру и паролю требует подтверждения номера по SMS.

Поток регистрации через Telegram:

1. Пользователь выбирает роль (водитель или клиент) и, для клиента, вводит ИНН.
2. Мобильное приложение получает у API одноразовый Telegram authorization URL.
3. Telegram подтверждает личность и передаёт backend проверенный ID token.
4. Backend проверяет подпись, issuer, audience, nonce, срок действия и подтверждённый номер `+998`.
5. API связывает существующий аккаунт по Telegram ID/номеру либо создаёт новый и возвращает JWT через одноразовый ticket.

Для регистрации и восстановления пароля по SMS укажите рабочие `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`, `TELEGRAM_ONLY_REGISTRATION=False` и `SMS_VERIFICATION_REQUIRED=True` в окружении бэкенда. Приложение показывает эти варианты, когда API подтверждает их доступность. Демо-аккаунты доступны в режиме разработки.

## Быстрый запуск backend

```bash
cp backend/.env.example backend/.env
# Обязательно задайте SECRET_KEY, POSTGRES_PASSWORD и ALLOWED_HOSTS (см. комментарии в .env.example)
docker compose --env-file backend/.env up --build
```

API будет доступен на `http://localhost:8000`, Swagger — на `http://localhost:8000/api/docs/`, health checks — `/health/` и `/ready/`.

Postgres и Redis по умолчанию не публикуются наружу. Для локального доступа с хоста: `cp docker-compose.override.example.yml docker-compose.override.yml` (только `127.0.0.1`).

Без Telegram credentials контейнеры запускаются, но Telegram-вход вернёт ошибку конфигурации. Настройка приведена в [backend/README.md](backend/README.md).

## Проверки

```bash
cd backend
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test
python manage.py spectacular --file /tmp/logistika-schema.yml --validate

cd ../mobile
npm ci
npm run lint
npx tsc --noEmit
npm test -- --runInBand
npm run audit:prod
```

Подробности мобильной сборки и deep link: [mobile/README.md](mobile/README.md).
