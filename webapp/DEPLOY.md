# Выкладка Mini App на app.logivo.uz

Схема: Mini App живёт на `https://app.logivo.uz` на том же сервере, что и API (`https://api.logivo.uz`). Контейнер `webapp` (nginx) раздаёт собранное приложение и проксирует `/api/` и `/ws/` в тот же Django (`web`), которым пользуются мобилки. Отдельного бэкенда нет, CORS не нужен.

```
Telegram ──https──> app.logivo.uz ──(TLS-прокси сервера)──> webapp:80 (nginx)
                                                              ├─ /            → собранный webapp
                                                              ├─ /api/, /ws/  → web:8000 (Django, общий с мобилками)
                                                              └─ /media/      → backend/media (только чтение)
```

## 1. Бэкенд: выкатить ветку и добавить переменные

Сначала выкатите код из PR (ветка `feature/telegram-mini-app`) как обычно. Миграции применятся сами: сервис `web` запускает `migrate` при старте. Новая миграция одна, `payments.0010`, и она меняет только `choices`.

В `.env` сервера (рядом с `docker-compose.yml`) добавьте:

| Переменная | Значение | Зачем |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | токен @logivo_bot | проверка подписи Telegram при входе. Без него вход отвечает 503 |
| `ALLOWED_HOSTS` | добавить `app.logivo.uz` к текущему списку | запросы и WebSocket приходят с этим `Host`/`Origin`. Без этого API отвечает 400, а WebSocket — 403 |
| `TELEGRAM_BOT_USERNAME` | `logivo_bot` (необязательно) | ссылка «Открыть в боте» на странице вне Telegram |
| `WEBAPP_PORT` | `8080` (по умолчанию) | на каком порту сервера слушает контейнер `webapp` |

`CORS_ALLOWED_ORIGINS` менять не нужно: Mini App и API работают на одном адресе через прокси.

Перезапуск:

```bash
docker compose up -d --build web celery celery-beat webapp
```

Проверка API:

```bash
curl -s -X POST https://api.logivo.uz/api/auth/telegram/webapp/ -H 'Content-Type: application/json' -d '{"init_data":"x"}'
# ожидается 400 {"code": "init_data_invalid"}. 404 — код не выкатился, 503 — нет TELEGRAM_BOT_TOKEN
```

## 2. DNS и HTTPS для app.logivo.uz

1. Создайте A-запись `app.logivo.uz`, указывающую на IP сервера (тот же, что у `api.logivo.uz`).
2. В TLS-прокси сервера (тот же nginx/Caddy, который сейчас обслуживает `api.logivo.uz`) добавьте сайт, который проксирует на `127.0.0.1:8080`. Пример для nginx + certbot:

```nginx
server {
    server_name app.logivo.uz;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;     # WebSocket чата и диспетчера
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
        client_max_body_size 25m;

        location = /api/auth/upload-documents/ {
            proxy_pass http://127.0.0.1:8080;
            client_max_body_size 51m;
        }
    }
    listen 80;
}
```

```bash
sudo certbot --nginx -d app.logivo.uz
sudo nginx -t && sudo systemctl reload nginx
```

Для загрузки пяти фото документов по 10 МиБ задайте лимит `51m` для `/api/auth/upload-documents/` также на внешнем прокси `api.logivo.uz`.

Проверка: `https://app.logivo.uz/healthz` отвечает `ok`. Если открыть `https://app.logivo.uz` в обычном браузере, должна появиться страница «Вход только через Telegram».

## 3. Кнопка бота

В @BotFather откройте @logivo_bot → Bot Settings → Menu Button и укажите `https://app.logivo.uz`. Если нужна прямая ссылка `t.me/logivo_bot/app`, создайте Mini App через `/newapp` с тем же адресом.

## 4. Проверка после выкладки

- Откройте бота, нажмите кнопку меню, поделитесь номером и выберите роль. Вход должен пройти.
- Отправьте сообщение в чате заказа. Оно должно прийти сразу, без обновления страницы, через WebSocket. Если сообщения появляются с задержкой около 5 секунд, значит `/ws/` не проксируется или `app.logivo.uz` нет в `ALLOWED_HOSTS`.
- Откройте публичную ссылку трекинга (`#/track/<token>`). Пока водитель едет, бейдж должен стать «онлайн» через `/ws/orders/share/<token>/tracking/` (без логина). Если бейдж остаётся на «обновление…», проверьте прокси `/ws/`.
- Водитель в пути: геолокация идёт глобальной сессией (не только экран заказа). **Фон после kill ОС** — только в нативном приложении (`logistika://main/driver/orders/:id`). Mini App сам предлагает handoff и при сворачивании один раз открывает deep link. Нужны установленное приложение и `ACCESS_BACKGROUND_LOCATION` / Always.
- Откройте фото груза или машины. Если файлы хранятся в S3, ссылки абсолютные и nginx не участвует.

## Частые проблемы

| Симптом | Причина |
|---|---|
| `Bad Request (400)` на всех `/api/` | `app.logivo.uz` нет в `ALLOWED_HOSTS` |
| Бесконечный редирект | TLS-прокси не передаёт `X-Forwarded-Proto`. Контейнер подставляет `https` по умолчанию, но лучше передавать заголовок явно |
| «Вход через Telegram временно недоступен» | не задан `TELEGRAM_BOT_TOKEN` или он от другого бота |
| «Не удалось проверить данные Telegram» | токен не совпадает с ботом, из которого открыто приложение |
| Чат обновляется раз в 5 с | WebSocket не доходит: проверьте `Upgrade`/`Connection` в TLS-прокси и `ALLOWED_HOSTS` |
| Публичный трек без «онлайн» | Тот же `/ws/` прокси; путь `ws/orders/share/<uuid>/tracking/` должен доходить до Daphne |
| Мобилка: публичный трек без live | Нативно `api.*` хост: TLS-vhost для API тоже должен проксировать `/ws/` с `Upgrade` (не только `app.*` → webapp) |

## Обновление

После каждого слияния в `main` повторите:

```bash
git pull
docker compose up -d --build web webapp
```

`index.html` отдаётся без кеша, поэтому Telegram подхватит новую версию при следующем открытии.
