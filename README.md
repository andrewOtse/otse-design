# Otse.design — custom code

Vanilla JS/CSS для Webflow-сайту otse.design. Деплой автоматичний через GitHub → Netlify.

## Файли

- `custom.js` — підключається в Webflow через `<script src="https://otse-design.netlify.app/custom.js" defer></script>`
- `custom.css` — підключається через `<link rel="stylesheet" href="https://otse-design.netlify.app/custom.css">`

## Розробка

Файли статичні, білд-степ не потрібен. Редагуй `custom.js` / `custom.css` напряму.

### Тестування в реальному часі (без push/деплою)

```bash
npm run dev
```

Тунель віддає лише файли, додані в git, тому локальні нотатки не стають публічними. Новий файл з'явиться після `git add` і перезапуску.

Видасть публічний HTTPS-лінк (`https://xxxx.netlify.live` або схожий). Тимчасово підстав його у Webflow Custom Code замість продакшн-лінка — зміни в локальних файлах відображаються на опублікованому Webflow-сайті одразу після збереження. Коли тестування завершено — поверни продакшн-лінк (`otse-design.netlify.app`) у Webflow.

## Деплой

Push у `main` → Netlify автоматично деплоїть у production. Cache-Control виставлено на 60с (`netlify.toml`), тож зміни на опублікованому Webflow-сайті з'являються протягом ~1 хв після деплою.

Для перегляду перед мержем у `main` можна також використовувати Netlify Deploy Previews (автоматичні для кожного PR).

## Голосові повідомлення (`/api/voice-message`)

Відвідувач записує до 3 хвилин аудіо, лишає email, Telegram або телефон і натискає «Надіслати». Функція `netlify/functions/voice-message.mjs` зберігає запис у Netlify Blobs і надсилає студії лист через Resend з аудіо у вкладенні, тож його можна слухати прямо в пошті. Форма Webflow не потрібна.

Допоміжний код лежить у `netlify/lib/` (поза `netlify/functions/`, щоб Netlify не розгортав його як окрему функцію).

### Блок на сторінці

- Окремо підключати нічого не треба. `custom.js` завантажує `voice-recorder.js` як модуль, лише коли на сторінці є `[data-voice]`; `custom.css` підключає `voice-recorder.css` через `@import`.
- Блок зверстаний у Webflow: Home, секція «Voice message» перед футером. Кнопки, поля й форма там є звичайними HTML-елементами (Custom Element). Не замінюй їх на рідну Webflow Form: вона відправить дані у Webflow.
- Скрипт знаходить елементи за атрибутами `data-voice-*`; без будь-якого обов'язкового він не запускається і пише в консоль, чого бракує. Порядок елементів, класи й обгортки можна міняти.
- Плеєр, кнопки, форма, таймер і тоуст зʼявляються лише на своєму кроці. До запуску скрипта їх ховає `voice-recorder.css`, далі ними керує скрипт. Атрибут `hidden` у Designer на сайт не впливає (Webflow викидає його при публікації), тож його можна прибрати, щоб бачити і стилізувати елементи. Плеєр це елемент з атрибутом `data-voice-player`, а без нього безпосередній батько цифр `data-voice-current`.
- `voice__rec_actions` і `voice__actions` на десктопі мають однакову ширину, тому фігура стоїть по центру, навіть коли колонки порожні.
- Фігура в Designer статична (HTML Embed у `voice__bubble-shape`), скрипт замінює її живою.
- Тестова сторінка: `/voice-test/`. Унизу є «Test report» зі станами і помилками, його зручно копіювати з телефона.

Зовнішній вигляд (розміри, кольори, відступи, шрифти, hover і focus) задають рідні стилі класів `voice__*` у Webflow. Колір фігури це колір тексту `voice__bubble-shape`, колір хвилі це колір тексту `voice__wave`. У `voice-recorder.css` лежить лише те, чого Webflow не вміє: смужки хвилі, стани, анімація, мінімальні розміри в px, поведінка дотику. Там же змінюються колір програної частини хвилі (`--voice-wave-played-color`), лінії поля з помилкою (`--voice-error`), ширина і розмір тексту тоуста (`.voice__toast`). `voice-test/webflow.css` це копія стилів Webflow для тестової сторінки, на сайт вона не потрапляє.

Поточний стан лежить в атрибуті `data-voice-state` (`idle`, `requesting`, `ready`, `recording`, `stopping`, `review`, `sending`, `sent`, `unsupported`), за ним можна стилізувати будь-який елемент.

Налаштування на секції: `data-voice-max-seconds` (ліміт, типово 180; функція приймає до 185 с), `data-voice-bars` (кількість смужок хвилі), `data-voice-endpoint` (інша адреса функції).

Повідомлення показує тоуст (`data-voice-toast`) угорі екрана. Звичайні зникають через 5 секунд (`TOAST_MS`), «Recording deleted» з кнопкою Undo через 8 (`UNDO_MS`), помилки лишаються до закриття або наступної дії. Помилка в полі контакту показується під полем.

Амплітуда фігури: `RETRACT` (наскільки зубці ховаються в тиші) і `OVERSHOOT` (наскільки виходять за макет на гучному звуці) у `voice-recorder.js`.

### Запит

`POST /api/voice-message`, `multipart/form-data`:

| Поле | Значення |
|---|---|
| `audio` | файл: webm, mp4/m4a або ogg, до 4 МБ (формат перевіряється за першими байтами) |
| `contact` | email, `@username`, `username`, посилання `t.me/...` або телефон (9-15 цифр) |
| `duration` | тривалість у секундах, не більше 185 |
| `id` | UUID, який клієнт створює на кожен запис і лишає тим самим при повторі |
| `website` | honeypot, має бути порожнім |

Відповідь: `200 {"ok":true,"emailed":true|false}` або `{"ok":false,"error":"<код>"}`. Коди: `method_not_allowed` 405, `forbidden_origin` 403, `invalid_request` 400, `invalid_contact` 422, `invalid_audio` 415, `too_large` 413, `not_configured` 503, `storage_failed` 502, `email_failed` 502 (і `server_error` 500 для несподіваних збоїв). Ліміт Netlify по IP (5 запитів на хвилину) повертає порожню відповідь `429` без JSON і без CORS-заголовків, інтерфейс має трактувати це як загальну помилку.

Запит приймається лише з `otse.design`, `www.otse.design`, `otse-design.webflow.io`, `otse-design.netlify.app`, деплой-превʼю `*--otse-design.netlify.app` і з того самого хоста, що й сама функція (локальний сервер, тунель).

### Налаштування Resend (разовий)

1. Зареєструйся на https://resend.com.
2. **API Keys** → створи ключ з доступом Sending access (`re_...`).
3. Для листів з власної адреси: **Domains** → Add Domain → `otse.design`, додай DNS-записи (SPF, DKIM) у DNS домену і дочекайся статусу Verified. Тоді `VOICE_EMAIL_FROM` може бути, наприклад, `Otse Design <voice@otse.design>`.
4. У Netlify: Project configuration → Environment variables, додай три змінні (див. нижче) і зроби новий деплой, бо змінні читаються при запуску функції нового деплою.
   - Для `RESEND_API_KEY` вибери **Different value for each deploy context** і заповни лише Production. Репозиторій публічний, тож ключ не має потрапляти у превʼю, зібрані з чужих PR. Без ключа превʼю працює як тест: запис зберігається, лист не надсилається.
   - Щоб перевірити лист до мержу, тимчасово додай для Deploy Previews окремий ключ із Sending access, а потім видали його.
5. Перевір, що Project configuration → Build & deploy → Deploy Previews не збирає PR від сторонніх без підтвердження.

Пісочниця: поки домен не підтверджено, можна використати відправника `onboarding@resend.dev`, але Resend дозволяє надсилати з нього лише на email власника акаунта Resend. Будь-який інший отримувач повертає помилку, і функція відповість `502 email_failed`. Для реальних листів треба підтверджений домен.

### Змінні середовища

| Змінна | Що це |
|---|---|
| `RESEND_API_KEY` | ключ Resend (`re_...`) |
| `VOICE_EMAIL_FROM` | відправник, адреса на підтвердженому домені (або `onboarding@resend.dev` для тесту) |
| `VOICE_EMAIL_TO` | отримувач; кілька адрес через кому |

Ключ ніколи не кладемо в репозиторій чи `custom.js`. Для локальної роботи скопіюй `.env.example` у `.env` (він в `.gitignore`).

Поведінка без змінних: у production запис усе одно зберігається, у лог іде помилка, а відвідувач бачить `503 not_configured`. В інших контекстах (превʼю, локально) відповідь `200` з `emailed:false`, щоб інтерфейс можна було тестувати до підключення Resend. Якщо Resend відхилив лист, функція відповідає `502 email_failed`; повтор з тим самим `id` перезаписує той самий файл і не створює дубль листа (Idempotency-Key).

### Де лежать записи

Netlify Blobs: Netlify UI → проєкт → Blobs.

- Store `voice-messages` для production, ключ `<id>.webm|m4a|ogg`.
- Store `voice-messages-test` для всіх інших контекстів (превʼю, branch deploy, локально), щоб тести не змішувалися з реальними заявками.
- У метаданих: контакт, тривалість, тип файлу, час створення.

Записи самі не видаляються. Якщо потрібно, очищай їх вручну в UI або CLI (`netlify blobs:list voice-messages`).

### Локальний запуск і тести

```bash
npm install
npm test                       # юніт-тести (node --test), без мережі
netlify dev --offline          # функція на http://localhost:8888/api/voice-message
```

Локально Blobs працюють у пісочниці `.netlify/blobs-serve`, ліміт 5 запитів на хвилину на localhost не застосовується (діє лише на деплої). Не використовуй `netlify deploy` з цієї папки.
