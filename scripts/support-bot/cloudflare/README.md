# Meowave Stars — Cloudflare Worker

Один файл `worker.mjs` для загрузки как **ES module**, JavaScript без зависимостей, Node API и runtime-флагов. Исходник адаптера — `adapter.mjs`, общая логика оплаты — в соседнем `bot.mjs`.

```sh
node scripts/support-bot/cloudflare/build.mjs
node --test scripts/support-bot/cloudflare/worker.test.mjs supabase/functions/meowave-stars-bridge/bridge.test.mjs
```

Эти проверки полностью автономные (Web Crypto, Request/Response и подставные Telegram/Supabase). Это не настоящие платежи и не живой тест Cloudflare.

## Первый запуск — только информационный

1. Создай отдельный Cloudflare Worker, загрузи `worker.mjs`, назначь ему актуальную дату совместимости и HTTPS URL. Не включай автоматическую публикацию из Git. Никакого Node-сервера, KV, R2 или очереди для начального режима не нужно.
2. В Settings → Variables and Secrets запиши как **Secret**:
   - `TELEGRAM_BOT_TOKEN` — приватный токен выделенного бота из BotFather.
   - `TELEGRAM_WEBHOOK_SECRET` — отдельная случайная строка длиной от 32 до 256 символов из букв, цифр, `_` и `-`. Например, 32 случайных байта в hex. Не используй токен самого бота.
   - Опциональная обычная переменная `BOT_USERNAME` — имя без @, а `SUPPORT_CONTACT` — действующий контакт оператора с @.
   - `PAYMENTS_ENABLED` — обычная строка **false** (можно вовсе не задавать).
3. Убедись, что GET на `https://<worker-host>/health` отвечает `ok`. Endpoint не сообщает состояние секретов. GET на `/telegram`, POST с неправильным секретом или без него возвращает 404 и не вызывает Telegram.
4. Через официальный [setWebhook](https://core.telegram.org/bots/api#setwebhook) отправь JSON-параметры `url: "https://<worker-host>/telegram"`, `secret_token` (тот же отдельный секрет), `allowed_updates: ["message","pre_checkout_query","callback_query"]`, `drop_pending_updates: false`, `max_connections: 1`. При первом подключении меньше параллелизма проще: корректно проходят /start → /donate. Не открывай URL API с токеном в браузере, не передавай секреты как аргументы процессов или через общие логи, используй приватный операторский инструмент.
5. Проверь `getWebhookInfo` и настоящую команду /start боту. Бот объяснит, что поддержка готовится. /donate не выставит счёт. Старые кнопки и pre-checkout тоже отклоняются. Не запускай параллельно Node long polling — Telegram не поддерживает его одновременно с webhook.
6. Не включай захват полных HTTP-запросов/ответов, outbound URLs или автоматические HTTP-трейсы в этом Worker: протокол Telegram Bot API содержит секрет в исходящем URL, а webhook и DB содержат платёжные данные. Допустимы безопасные счётчики статусов/ошибок без тел и URL. В коде нет логирования токенов, HTTP-тел, идентификаторов пользователей и чеков.

## Активация платежей — отдельное решение после тестов

Следуй `docs/SUPPORTERS.md`: установить **FULL_SCHEMA.sql** v20, проверить приватность закрытого бета-bucket, включить RLS, подготовить ограниченный Edge Function bridge. Ключ Supabase остаётся в runtime Supabase, не передаётся Cloudflare. Проверить соответствие реального username и числового Telegram ID из официального `getMe`. В SQL Editor владелец один раз фиксирует merchant через `public.support_configure_bot(username,bot_id,is_test)`. Вызов только из доверенной серверной среды; чужой ID или режим отклоняется. Worker никогда не регистрирует merchant автоматически.

Разверни Supabase Edge Function `meowave-stars-bridge` из `supabase/functions/meowave-stars-bridge/index.ts` с **verify_jwt=false**: она проверяет собственный высокоэнтропийный секрет до чтения тела запроса. Для каждой среды создай независимый случайный секрет: 32 байта в lowercase hex (64 символа), вычисли SHA-256 от этой ASCII-строки. Укажи только хеш в `__BRIDGE_SECRET_SHA256__`, числовой ID бота в `__MEOWAVE_STARS_BOT_ID__` и `__MEOWAVE_STARS_IS_TEST__` как 0 или 1, либо эквивалентные серверные переменные `MEOWAVE_STARS_BRIDGE_SHA256`, `MEOWAVE_STARS_BOT_ID`, `MEOWAVE_STARS_IS_TEST`. Не вставляй исходный секрет в код. Функция использует автоматически доступный `SUPABASE_SECRET_KEYS.default` (legacy `SUPABASE_SERVICE_ROLE_KEY` — fallback). Доступны ровно шесть валидируемых RPC, с обязательной проверкой merchant на каждой операции. Прямой вызов конфигурации, произвольных RPC или таблиц невозможен.

Добавь в Worker:
- `SUPABASE_URL`: HTTPS origin проекта.
- Secret `SUPABASE_BRIDGE_SECRET`: тот самый исходный 64-символьный случайный секрет, **не хеш**. Это отдельный секрет от токена Telegram и webhook. НЕ добавляй `SUPABASE_SERVICE_ROLE_KEY` или `SUPABASE_SECRET_KEY` в Cloudflare.
- `BOT_USERNAME`: действительный username бота без @.
- `SUPPORT_CONTACT`: мониторируемый контакт поддержки с @, не имя самого бота.

Для тестов используй **отдельный Worker и отдельный проект Supabase**, отдельные секреты `TEST_TELEGRAM_BOT_TOKEN`, `TEST_TELEGRAM_WEBHOOK_SECRET`, `TEST_SUPABASE_URL`, `TEST_SUPABASE_BRIDGE_SECRET`, обычную переменную `TELEGRAM_TEST_ENV=1`. При установке webhook и проверке getMe используй тестовый Bot API (`/test/` перед именем метода); пин merchant должен иметь `is_test=true`. Нет fallback к live credentials. Для production — `TELEGRAM_TEST_ENV=0` или отсутствует, `is_test=false`. Убедись, что credentials не перепутаны.

До включения платежей проверь POST `/ready` с HTTP-заголовком `x-meowave-bridge-secret` (исходный секрет). 200 `ok` означает достоверный read-only merchant ping по маршруту Worker → Edge Function → Supabase; 503 означает bridge/pin недоступен. Без секрета ответ 404, GET не поддерживается. Не передавай секрет через query string, публичные логи или аргументы shell. Эта проверка не создаёт счетов и не меняет оплаченные суммы; она специально работает при `PAYMENTS_ENABLED=false`. После проверки всё равно убедись в корректном контакте /paysupport.

Установи строку `PAYMENTS_ENABLED=true` в отдельном тестовом Worker после подготовки тестовой базы. Прогони полный тестовый цикл: привязка Meowave → /donate 1 → согласие с условиями → авторизация checkout → подтверждённая покупка → накопительная сумма/значки → закрытая beta → возврат и отзыв бонусов. Проверь отказ для чужой базы, отсутствие доступа у неподходящего профиля и недоступность платежей при отключении. Только после успешного цикла и решения владельца установи `PAYMENTS_ENABLED=true` у боевого Worker. Даже если флаг установлен, несовпадение или отсутствие merchant не позволяет открывать счета.

## Надёжность и возвраты

- Платёжные суммы и уровни сохранены из общей логики: произвольная целая сумма от 1 ⭐, 100/250/500/1000 ⭐ накопительно и за вычетом возвратов, бесплатные базовые функции.
- Вебхук принимает только события с независимым секретом, проверяет метод, путь и размер тела (128 KiB). Сравнение секрета — Web Crypto constant-time fixed-size digest.
- Успешный платёж или возврат получает HTTP 200 **только после** завершения транзакционного RPC, а сбой/неизвестная квитанция — 503. В Telegram ретраи не вечные; база идемпотентна по charge ID. При долгих сбоях и спорных квитанциях сверять историю через `getStarTransactions` и серверный журнал, см. SUPPORTERS.md. Не удалять накопившиеся updates вслепую. 
- В maintenance запрещаются любые новые счета/checkout, но уже разрешённые оплаты и поздние возвраты всё равно записываются при наличии правильно привязанной базы. Если база недоступна, Worker не подтверждает финансовое событие.
- Для возврата оператор сверяет точного плательщика, направление операции и receipt в официальном API. После подтверждения refundStarPayment нужно синхронизировать событие в Supabase через серверный RPC. Старый Node refund helper рассчитан на long polling и требует адаптации проверки webhook перед использованием на этом Worker. Не отключай webhook, чтобы «обойти» это.
- Следи за pending_update_count и last_error_date через официальный getWebhookInfo. Не копируй сырые сообщения ошибок, токены или квитанции в чат.

Справка: [Cloudflare Workers](https://developers.cloudflare.com/workers/), [secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [Telegram Stars](https://core.telegram.org/bots/payments-stars), [Telegram Bot API](https://core.telegram.org/bots/api).
