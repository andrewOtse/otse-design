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

## Відеоплеєр

Свій плеєр на HTML5 `<video>` без бібліотек: `video-player.js` і `video-player.css`. `custom.js` завантажує модуль, лише коли на сторінці є `[data-video-player]`; `custom.css` підключає стилі через `@import`. Перше використання: третя картка секції Magazine на Home. Можна ставити будь-де і скільки завгодно разів; запуск одного плеєра ставить інші на паузу.

### Розмітка (у Webflow)

```html
<div class="video-player" data-video-player data-video-src="https://...mp4">
  <img class="video-player__poster" data-video-poster src="..." alt="...">
</div>
```

- `<img>` це обкладинка: видно до першого запуску. Заміни картинку на кадр з відео.
- Решту (відео, кнопки, хвилю) створює скрипт усередині `.video-player`. Нічого більше в блок класти не треба.
- Відео вантажиться лише після кліку (до того браузер бере тільки метадані, щоб показати тривалість). Автозапуску немає, звук увімкнений.

### Посилання на відео

- Підходить пряме `https://` посилання на MP4.
- Посилання «Поділитися» з Dropbox можна вставляти як є (`https://www.dropbox.com/scl/fi/...?rlkey=...&dl=0` або старе `https://www.dropbox.com/s/...?dl=0`). Скрипт сам перетворить його на пряме посилання `dl.dropboxusercontent.com`, зберігши `rlkey`. Посилання на папку Dropbox не працює, потрібне посилання на сам файл.
- Порожнє посилання, `http://` або будь-що інше, крім `https://`: відео не завантажується, лишається обкладинка, кнопки неактивні, у консолі одне попередження `[video-player]`. Так можна поставити блок на сайт, поки хостинг відео не вибрано.
- Тестове відео. Якщо `data-video-src` порожній і сторінка відкрита на тестовому хості, плеєр грає вбудоване тестове відео: Big Buck Bunny (© Blender Foundation, CC BY 3.0, 9:56, MP4 H.264 + AAC, 640×360, 62 МБ) з Internet Archive: `https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4` (віддає `video/mp4` і підтримує range-запити, тож браузер качає лише те, що дивляться, і перемотування працює). У консолі одне повідомлення `[video-player] Test video: no link in data-video-src`. Тестові хости (точний збіг імені, функція `isTestHost` у `video-player.js`): `*.webflow.io` (staging), деплой-превʼю і branch deploy цього проєкту `<щось>--otse-design.netlify.app`, `localhost`, `127.0.0.1`. На `otse.design`, `www.otse.design`, `otse-design.netlify.app` і будь-якому іншому хості порожнє посилання, як і раніше, лишає плеєр неактивним. Непорожнє, але неправильне посилання вимикає плеєр і на тестових хостах, щоб помилку було видно. Коли буде справжнє відео, просто встав посилання в `data-video-src`.

### Керування

- Клік по відео або по квадратній кнопці: відтворення і пауза.
- Хвиля декоративна (не з реального звуку), програна частина світла. Клік або перетягування по ній перемотує, з клавіатури: стрілки ±5 с, Page Up/Down ±10 с, Home/End.
- «– Volume +» показує рівень гучності хакі-заливкою зліва (`--green`) на сірій плашці: ширина заливки = гучність, без звуку (muted) заливка 0. Заливка оновлюється від будь-якої зміни гучності. Кнопки «–» і «+» прозорі, без ховеру, лежать поверх заливки, тож малий рівень видно і під «–». Кнопки міняють гучність рівно на 10% від поточного рівня (з 45% на 35% або 55%, без прив'язки до сітки 10%). Сама плашка це повзунок (`role="slider"`, «Volume», 0–100%): клік або перетягування мишею чи пальцем по плашці поза кнопками ставить гучність (крок 1%), з клавіатури стрілки ±10%, Home 0%, End 100%. Будь-яка гучність, яку вибрав користувач, знімає mute. Коли плеєр вимкнений (немає відео), заливки немає. На iPhone і iPad гучність змінювати не можна, тому там замість плашки кнопка Mute (плашка з заливкою схована).
- «Open full» відкриває цей плеєр на весь екран зі своїми кнопками, «Exit full» або Escape повертає назад. На iPhone відкривається системний повноекранний плеєр.

### Стилі

Стилі в двох місцях:

- **Webflow Designer** (класи, що є в розмітці Webflow). Клас `.video-player`: `position: relative`, колір `--black`, шрифт 1.375rem / 1.625rem (≤767: 1rem / 1.25rem, ≤479: 0.875rem / 1.125rem). Клас `.video-player__poster`: `display: block`, ширина 100%, висота auto, max-width none, `aspect-ratio: 16 / 9`, `object-fit: cover`. Завдяки цьому в Designer видно заглушку плеєра правильного розміру ще до запуску скрипта. Ці класи вже налаштовані на сайті, тож новий плеєр з тими самими класами їх отримає; якщо плеєр переносять на інший сайт Webflow, ці стилі треба задати там у Designer. Ширину плеєра задає сітка секції і комбо-клас на корені (у Magazine це `video-player mod--magazine`: ≤767 ширина 100% і відступ зверху 0.6rem; на десктопі ширину дає колонка сітки `magazine__card mod--video`), а не сам `.video-player`.
- **`video-player.css`**: усе, що створює скрипт (екран, кнопки, хвиля, стани, повний екран), і постер після того, як скрипт переніс його в екран. Пропорції (`--video-player-ratio`, типово 16 / 9), заповнення кадру (`--video-player-fit`: `cover` обрізає, `contain` лишає поля) і кольори (`--video-player-chip`, `--video-player-hover`, `--video-player-volume-fill`, `--video-player-bar-bg`, `--video-player-bar-idle`, `--video-player-bar-played`) задаються змінними на `.video-player` угорі файлу. Якщо міняєш `--video-player-ratio`, зміни й `aspect-ratio` постера в Designer, інакше заглушка до запуску скрипта матиме іншу форму. На планшеті й телефоні всі кнопки мають щонайменше 44 px для пальця.

### Класи станів

Скрипт ставить класи станів у форматі `mod--*`, як комбо-класи Webflow. На корені `.video-player`: `mod--ready` (скрипт запустився), `mod--disabled` (немає відео), `mod--playing`, `mod--started` (перший кадр показано, обкладинка схована), `mod--seeking` (перетягування по хвилі), `mod--muted`, `mod--error` (відео не завантажилось), `mod--fullscreen`. На поточному часі `video-player__current`: `mod--raised` (піднятий над кнопками). На шарі програної хвилі: `video-player__bars mod--played`. На плашці гучності `video-player__volume` скрипт ставить змінну `--video-player-volume` (0–1, 0 без звуку); з неї `video-player.css` рахує ширину заливки `video-player__volume-fill` у шарі-повзунку `video-player__volume-slider`. На самому повзунку гучності `video-player__volume-slider`: `mod--pointer` (на нього клікнули або тапнули, рамку фокусу сховано; знімається на blur або натискання клавіші). Елементи, які створює скрипт, мають BEM-класи `video-player__*`. Щоб стилізувати стан у Designer, створи комбо з тією самою назвою (наприклад `video-player` + `mod--playing`).

## Голосові повідомлення (`/api/voice-message`)

Відвідувач записує до 3 хвилин аудіо, лишає email, Telegram або телефон і натискає «Надіслати». Функція `netlify/functions/voice-message.mjs` зберігає запис у Netlify Blobs і надсилає студії лист через Resend з аудіо у вкладенні, тож його можна слухати прямо в пошті. Форма Webflow не потрібна.

Допоміжний код лежить у `netlify/lib/` (поза `netlify/functions/`, щоб Netlify не розгортав його як окрему функцію).

### Блок на сторінці

- Окремо підключати нічого не треба. `custom.js` завантажує `voice-recorder.js` як модуль, лише коли на сторінці є `[data-voice]`; `custom.css` підключає `voice-recorder.css` через `@import`.
- Блок зверстаний у Webflow: Home, секція «Voice message» перед футером. Кнопки, поля й форма там є звичайними HTML-елементами (Custom Element). Не замінюй їх на рідну Webflow Form: вона відправить дані у Webflow.
- Скрипт знаходить елементи за атрибутами `data-voice-*`; без будь-якого обов'язкового він не запускається і пише в консоль, чого бракує. Порядок елементів, класи й обгортки можна міняти.
- Плеєр, кнопки, форма, таймер і тоуст зʼявляються лише на своєму кроці. До запуску скрипта їх ховає `voice-recorder.css`, далі ними керує скрипт. Атрибут `hidden` у Designer на сайт не впливає (Webflow викидає його при публікації), тож його можна прибрати, щоб бачити і стилізувати елементи.
- `voice__stage` це сітка з однієї колонки: бабл і плеєр (`voice__player`) стоять в одній клітинці (рядок 1, колонка 1). Поки запис переглядають (`review`, `sending`), бабл невидимий (`visibility: hidden` у `voice-recorder.css`), але тримає місце, тож блок не стрибає, а плеєр стоїть по центру на його місці (Figma `7563:1771`).
- Фігура в Designer статична (HTML Embed у `voice__bubble-shape`), скрипт замінює її живою.
- Тестова сторінка: `/voice-test/`. Унизу є «Test report» зі станами і помилками, його зручно копіювати з телефона.

Розмітка плеєра (класи як у Webflow; без обовʼязкових атрибутів `data-voice-*` скрипт не стартує і пише `[voice-recorder] Missing elements: ...`):

```
voice__player [data-voice-player]
  voice__player-head
    voice__delete [data-voice-delete]                «Delete and record again»
    voice__volume [data-voice-volume] role=group     «– Volume +», як у відеоплеєрі
      voice__volume-slider [data-voice-volume-slider] role=slider tabindex=0 > voice__volume-fill (HTML Embed з порожнім SVG, хакі)
      voice__volume-button [data-voice-volume-down], voice__volume-label, voice__volume-button [data-voice-volume-up]
  voice__bar
    voice__play [data-voice-play] > voice__play-icon (HTML Embed з SVG: voice__play-shape і voice__pause-shape)
    voice__timeline
      voice__track [data-voice-seek] role=slider tabindex=0 > voice__wave [data-voice-wave]   плейхед це ::after трека
      voice__duration [data-voice-duration]
  voice__current-row > voice__current [data-voice-current]   поточний час під плейхедом
  form voice__review [data-voice-review]
    voice__field > input voice__input [data-voice-contact], voice__send [data-voice-send] > voice__send-label [data-voice-send-label] + стрілка
    voice__error [data-voice-contact-error], voice__trap > input [data-voice-website]
```

Скрипт перемикає `mod--playing`, `mod--started` (запис уже грав або його перемотували; до цього лінія плейхеда схована) і `mod--muted` (гучність 0) на `voice__player`, `mod--played` на смужках хвилі, `mod--pointer` на повзунку гучності; задає `--voice-progress` (0..1) на `voice__player`, `--voice-volume` на `voice__volume`, `--voice-time-x` на `voice__current`. Хвиля малюється з рівнів самого запису. Перемотка: клік, перетягування або клавіші (стрілки ±1 с, Page Up/Down ±5 с, Home/End). Гучність: «–»/«+» по 10%, клік або перетягування по чипу, стрілки на повзунку; логіка спільна з відеоплеєром у `volume-control.js`. Кнопки Mute в голосовому блоці немає: на iPhone і iPad, де гучність змінити не можна, «– Volume +» просто схована. Після запису фокус переходить на кнопку Play, після «Delete and record again» на бабл, після Undo знову на Play. Після відправки плеєр зникає, одразу повертається бабл «Hold and tell» для нового повідомлення (фокус на ньому), а тоуст «Message sent. We will reply to …» підтверджує відправку. Коли бабл і плеєр міняються місцями (після запису, Delete, Undo, відправки), блок разом із тоустом 0,7 с не реагує на клік і тап (`SWAP_GUARD_MS`, атрибут `data-voice-guard` на `[data-voice]`), щоб другий клік подвійного кліку чи тапу не натиснув Play, Delete, Send чи Undo і не почав новий запис; кожне проігнороване натискання починає відлік знову. Клавіатура працює одразу.

Розміри: десктоп як у макеті (ширина плеєра 31.25rem, 500px на 1920). Планшет (≤991, макета немає): та сама композиція, пропорційно до більшого шрифту блоку (ширина 44rem, щоб «Delete and record again» і гучність стали в один рядок, чипи 2.25rem), з мінімумами 44px для дотику. ≤767: розміри як на десктопі (31.25rem, але не ширше блоку). ≤479: плеєр на всю ширину, шрифт 0.875rem. На телефонах, де «Delete and record again» і гучність не вміщаються в один рядок (зокрема на ширині 375 px і менше), гучність переноситься на другий.

Зовнішній вигляд (розміри, кольори, відступи, шрифти, hover і focus) задають рідні стилі класів `voice__*` у Webflow. Колір фігури це колір тексту `voice__bubble-shape`, колір непрограної хвилі це колір тексту `voice__wave`. Те, чого Style panel не вміє, лежить у двох місцях. Дефолтний вигляд елементів усередині `voice__stage` (заливка SVG бабла, однакова ширина цифр, схована форма pause в іконці, смужки хвилі, плейхед (`::after` на `voice__track`), ширина заливки гучності й позиція поточного часу за змінними, розмір шрифту поля) живе в HTML Embed «voice-stage-styles» на сторінці Home, щоб Designer показував блок готовим; його копія вбудована у `voice-test/index.html`, правити треба обидва місця. Designer роздуває порожні елементи приблизно до 75×75 px, тому іконка play і заливка гучності це HTML Embed з SVG усередині, а плейхед це псевдоелемент. Колір іконки це колір тексту `voice__play-icon`. У `voice-recorder.css` лишаються стани (pause, програна частина хвилі, вимкнені кнопки, помилка поля, прихований бабл під час перегляду), кільце фокуса повзунка, зони дотику 44px, анімація, поведінка дотику і тоуст. Там же змінюються колір програної частини хвилі (`--voice-wave-played-color`), лінії поля з помилкою (`--voice-error`), ширина і розмір тексту тоуста (`.voice__toast`). `voice-test/webflow.css` це копія стилів Webflow для тестової сторінки, на сайт вона не потрапляє.

Поточний стан лежить в атрибуті `data-voice-state` (`idle`, `requesting`, `ready`, `recording`, `stopping`, `review`, `sending`, `unsupported`), за ним можна стилізувати будь-який елемент. Після успішної відправки стан повертається в `idle`, а на `[data-voice]` спрацьовує подія `voice:sent`.

Налаштування на секції: `data-voice-max-seconds` (ліміт, типово 180; функція приймає до 185 с), `data-voice-bars` (найбільша кількість смужок хвилі, типово 160; зазвичай їх стільки, скільки влазить у ширину), `data-voice-endpoint` (інша адреса функції).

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
