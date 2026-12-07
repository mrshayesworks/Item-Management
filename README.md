# Item-Management

Offline desktop program for small businesses and restaurants: materials and orders, services and sales,
buyers and sellers, payments, and profit analysis. Built for people who are not used to computers:
big buttons, plain language, one-click install, automatic saving and daily backups.

- **Runs on:** Windows 7 SP1, 8, 8.1, 10 and 11 — 32-bit and 64-bit (one installer for all).
- **Offline:** no internet, no server, no database to install. Everything is inside the program
  (database engine, fonts, language files, help). The program blocks every internet request.
- **Install:** double-click `Item-Management-Setup-1.0.0.exe`. It installs in a few seconds without
  questions or admin rights, creates desktop and Start-menu shortcuts, and opens the program.
- **Languages:** English, Русский, Español, 中文. Each language is a plain text file on the
  computer that anyone can correct with Notepad; new languages can be added from Settings.
- **Login:** user **admin**, password **admin123** at the first start; the program then offers to
  change it (Settings → Login). A forgotten password is reset with `resetPassword = yes` in
  `config.txt` (see [docs/INSTALL.md](docs/INSTALL.md#forgot-the-password)). The password is stored
  as a salted scrypt hash.

## Documentation

| Guide | For whom |
|---|---|
| [docs/USER-GUIDE.md](docs/USER-GUIDE.md) | The person who uses the program every day |
| [docs/INSTALL.md](docs/INSTALL.md) | The person who installs it: offline install, pre-setup, backups, moving to a new computer, updates |
| [docs/LANGUAGES.md](docs/LANGUAGES.md) | Changing, correcting and adding languages; the settings file `config.txt` |
| **Help & guide** inside the program | Everyone: the same steps in the user's language, printable and savable as PDF |
| `languages\README.txt` (installed with the program) | Plain-text language guide next to the language files |

---

## What the program does

| Part | What you can do |
|---|---|
| **Materials** (order materials) | Register materials (duplicate names are refused), record orders with quantity, price, seller, payment method, amount paid and pay-by date. Every order updates the **price history**, and prices can also be changed by hand from a date. Estimated stock, unpaid amounts, search and filters, export to Excel. |
| **Services & sales** | Services catalogue (duplicate names refused) with two **service types**. *Normal*: each sale tracks the buyer, the materials used and their cost (taken from the price on the sale date) and the profit. A sale cannot use more material than is in stock: the program offers to record the missing material (added to the last order or as a new order) together with the sale. *Restaurant*: sales are recorded without a buyer or per-dish materials, for example daily totals by payment method. Every sale has a **receipt** that can be printed or saved as **PDF** (business name, phone and address at the top; no costs or profit). Selling history shows the **last 1 month** by default, with search by words, dates, service, type and payment status. |
| **Contacts** (user management) | Buyers and sellers with name, company, job, phone, address and notes (no email: the program is local). Every list shows a seller's company and phone number next to the name. For each contact: total sales, money received, what they owe you, orders, money paid, what you owe them, and last activity. |
| **Transactions** | Every payment in and out (sales, material orders, other income and expenses such as rent and salaries). Totals by period, payment method, service and category; unpaid bills with one-click "Receive" / "Pay"; partial payments. |
| **Analysis** | Profit and loss for any period (by day, week, month or year): revenue − material cost = gross profit, then other income and expenses = net profit. Per-service table with material bought, cost, margin and net profit. A **restaurant report** with food cost %, best weekdays, top ingredients and stock counts. |
| **Currencies** | Buy and sell in several currencies (for example dollars, rubles and yen). Every currency has an **exchange rate** to the **main currency** (required when it is added; typed either way, 1 EUR = 1.08 USD or 1 USD = 0.925926 EUR). Each material order, service, sale and payment keeps its own currency and **the rate it was made at**: changing a rate later only affects new records. Totals, the home screen, transactions and analysis are all in the main currency; lists show both amounts (500.00 ₽ ≈ $5.00). The main currency can be changed in Settings (**Make main**): the other rates are converted. |

| **Appearance** | Settings → Appearance: the theme color (10 ready colors or any color of your own; the lighter and darker shades are computed so text stays readable on every color), the side menu in the theme color, the font (Inter, the Windows fonts of the computer, or a font file the user adds: `.ttf`, `.otf`, `.woff`, `.woff2`) and five text sizes. The look belongs to the computer: it is kept when a backup is restored, and the login screen uses it too. |

Payment methods: **cash, bank transfer, phone payment, bill / invoice**.
Each sale and order can be *paid in full*, *paid in part* or *paid later* (with a pay-by date and overdue warnings).

### How restaurant food cost is calculated

A restaurant cannot know how much of each ingredient every dish uses, so the program follows the
**periodic inventory method** of restaurant accounting (Uniform System of Accounts for Restaurants):

```
Food used from one count to the next = Stock at the first count + Food bought in between − Stock at the next count
Food cost %                          = Food cost ÷ Food sales            (usual range 28–35 %)
```

- Link food materials or orders to the restaurant service ("Used for").
- Count the stock at the end of each week or month: **Materials → Stock counts**. Each count is
  valued at the material prices of that day; the column *Used* shows last count + bought since −
  counted now for each material (in red when the count is higher: an order may be missing).
- The food used between two counts is the food cost of the sales made between them. When a report
  period covers only part of a count period, its food used is shared out by sales (by days when it
  had no sales), so every report period, chart bar and the home page use the same numbers.
- **Food bought after the last count is not a cost yet**: it is in stock until the next count shows
  how much of it was used. The sales after the last count get an estimated food cost: their amount ×
  the food cost % of the last count periods (at least 4 weeks of them); the next count replaces it.
- Before the first count the stock is taken as empty before the first order. When nothing was
  bought before the first count (or it holds more than was bought), it is the starting stock.
  Without any stock count, the food cost is the food bought for the restaurant in the period.
- The report shows the calculation count period by count period (`electron/services/foodcost.ts`).

Normal services instead use the materials recorded on each sale, at their price on the sale date.

---

## For the person using the program

1. **First start:** choose the language, enter the business name, choose the main currency and text size,
   and choose either *Start empty* or *Practice with sample data*. The sample data can be erased
   later in **Settings → Erase all data**.
2. Use the **New sale** and **New material order** buttons at the top left from any screen.
3. Your data is **saved automatically** after every change. Nothing needs to be saved by hand.

**Where the data is:** `%APPDATA%\Item-Management\data\`
- `item-management.db` — all records (a normal SQLite file)
- `backups\` — automatic and manual backups
- `config.txt` — settings file of this computer (language, password reset)
- `languages\` — editable language files (see [docs/LANGUAGES.md](docs/LANGUAGES.md))
- `logs\app.log` — program messages for support

**Backups**
- A backup is made automatically every day when the program starts. The last 30 are kept in
  `%APPDATA%\Item-Management\data\backups`.
- **Settings → Save a copy to…** saves a copy to a USB stick or any folder.
- **Settings → Restore** brings back any backup. A safety copy of the current data is made first.
- If the data file is ever damaged (for example after a power cut), the program restores the latest
  daily backup automatically and keeps the damaged file aside.
- Uninstalling the program does **not** delete the data.

**Windows "protected your PC" message:** the installer is not code-signed, so Windows 8/10/11 may
show a blue SmartScreen box when it was downloaded from the internet. Click **More info → Run anyway**.
Copying the installer from a USB stick usually avoids the message. To remove it completely, sign the
installer with a code-signing certificate (see below).

**Windows 7:** Service Pack 1 is required. Installing the latest Windows updates is recommended.

---

## For developers

### Requirements
- Node.js 18 or newer (developed with Node 22 LTS).

### Commands
```bash
npm install          # install everything
npm run dev          # run the program in development (data in ./.dev-data)
npm test             # business-rule tests (database, prices, payments, analysis)
npm run typecheck    # TypeScript checks
npm run build        # production build into dist/
npm start            # run the production build
npm run dist:win     # build the Windows installer -> release/Item-Management-Setup-<version>.exe
npm run icons        # re-render build/icon.png from build/icon.svg
npm run i18n:extract # collect every English text into resources/languages/en.txt (part of build)
npm run i18n:check   # check the other language files (missing texts, {placeholders}, broken lines)
```

**Default settings of the installer:** `resources/config.txt` (language, currency, text size used at
the first start). **Built-in languages:** `resources/languages/*.txt`. Both are installed next to
the program (`extraResources`). See [docs/LANGUAGES.md](docs/LANGUAGES.md#11-for-developers).

`npm run dist:win` works on Windows and on macOS (no Wine needed). The first run downloads the
Windows Electron runtime (about 90 MB per architecture).

**Code signing (optional):** set `CSC_LINK` (path to a .pfx file) and `CSC_KEY_PASSWORD` before
`npm run dist:win`.

### Technology and why
| Choice | Reason |
|---|---|
| **Electron 22.3.27** | The last Electron version that supports Windows 7/8/8.1. It ships its own Chromium 108, so the modern UI looks the same on every Windows version without depending on Internet Explorer or WebView2. |
| **SQLite via sql.js (WebAssembly)** | A real SQLite database with no native modules to compile, so one build works on 32-bit and 64-bit Windows. Changes are written to disk after every save: write a temporary file, flush it, then rename it into place. |
| **React 18 + Tailwind CSS 3 + Chart.js 4** | A modern, responsive interface. Tailwind 3 is used instead of 4 because Tailwind 4 needs a newer browser than Chromium 108. |
| **TypeScript everywhere** | Shared types between the database side and the UI (`shared/api.ts`). |

Money is stored as integer cents (no rounding errors). Dates are local calendar dates (`YYYY-MM-DD`);
weeks follow ISO 8601 (Monday first).

### Project structure
```
electron/            main process (Node)
  main.ts            window, startup, backups/restore dialogs, single-instance lock
  preload.ts         the only bridge to the UI (one validated IPC channel)
  handlers.ts        list of all operations the UI can call
  languages.ts       language files and config.txt on the user's computer
  fonts.ts           fonts the user adds (the fonts folder; reads font names, refuses non-fonts)
  translate.ts       tr() for messages of the main process
  db/                sql.js wrapper (atomic saving) and schema migrations
  services/          business rules: materials, purchases, services, sales, contacts,
                     payments, analysis, restaurant food cost (foodcost.ts), stock counts,
                     dashboard, sample data
shared/              types, API contract, money, date and language-file helpers (both sides);
                     theme.ts: theme colors (OKLCH palettes), text sizes, font choices
src/                 user interface (React)
  components/ui/     buttons, forms, dialogs, tables, charts, pickers
  features/          screens: dashboard, services & sales, materials, contacts,
                     transactions, analysis, settings, help
  lib/i18n.tsx       t(), date and number formats of the active language
  lib/appearance.ts  applies the theme color, the font and the text size (CSS variables)
resources/           installed next to the program
  config.txt         default settings for the first start
  languages/         built-in language files (en.txt is generated) and README.txt
docs/                user guide, install guide, language guide
scripts/i18n.mjs     extract / check language files
tests/               automated tests (vitest)
build/               icon and installer resources
electron-builder.yml Windows installer settings
```

Developer self-checks (after `npm run build`):
- `ITEM_MGMT_DATA_DIR=/tmp/x ITEM_MGMT_SEED=1 ITEM_MGMT_SMOKE_DIR=/tmp/shots npx electron .`
  opens every screen with sample data, saves screenshots and a console log, then quits.
  Write `language = ru` in `/tmp/x/config.txt` first to check the screens in another language.
- `ITEM_MGMT_DATA_DIR=/tmp/y ITEM_MGMT_E2E=1 ITEM_MGMT_SMOKE_DIR=/tmp/e2e npx electron .`
  drives the real interface from an empty start (setup, sales, orders, payments, language switch,
  backup, erase, restore, colors, fonts and text size) and writes `e2e.log`. "Add a font file…" takes
  the file given by `ITEM_MGMT_TEST_FONT` (by default the bundled Inter font) instead of a dialog.
