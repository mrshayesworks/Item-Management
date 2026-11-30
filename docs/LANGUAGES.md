# Languages: change, correct and add

The program can be used in several languages. Each language is a simple text file on the
computer, so everything works **without internet**. You can correct any word yourself with
Notepad, and you can add a new language.

**Contents**
1. [Languages included](#1-languages-included)
2. [Change the language](#2-change-the-language)
3. [How the language files work](#3-how-the-language-files-work)
4. [Correct a translation](#4-correct-a-translation)
5. [Rules for language files](#5-rules-for-language-files)
6. [Add a new language](#6-add-a-new-language)
7. [The settings file (config.txt)](#7-the-settings-file-configtxt)
8. [Prepare computers or an installer in a language](#8-prepare-computers-or-an-installer-in-a-language)
9. [After an update of the program](#9-after-an-update-of-the-program)
10. [Problems and solutions](#10-problems-and-solutions)
11. [For developers](#11-for-developers)

---

## 1. Languages included

| Code | Language |
|---|---|
| `en` | English |
| `ru` | Русский (Russian) |
| `es` | Español (Spanish) |
| `zh` | 中文（简体）(Chinese, Simplified) |

If a word does not fit your business, correct it in a few seconds: see
[section 4](#4-correct-a-translation).

---

## 2. Change the language

**At the first start:** click your language at the top of the welcome screen.

**Later:** open **Settings & backup**. Under **Language**, click a language. The program changes
at once.

![Language settings](images/settings-language.png)

Good to know:
- The date boxes (the fields where you pick a date) use the new language after you close and open
  the program again.
- The language is saved for this computer in the settings file `config.txt`
  ([section 7](#7-the-settings-file-configtxt)).

---

## 3. How the language files work

The language files are in two places:

| Folder | What it contains | Who changes it |
|---|---|---|
| `resources\languages\` in the program folder | The files that come with the program | Each new version of the program. **Do not edit here.** |
| `%APPDATA%\Item-Management\data\languages\` | **Your copy** of these files | You |

At the first start, the program copies its files to your folder. For every text on the screen, the
program uses:

1. the translation in **your** file, if there is one;
2. otherwise the translation that comes with the program;
3. otherwise the English text.

So a file with only some lines translated is fine: the rest is shown in English.

**Open your languages folder:** Settings & backup → **Open languages folder**.

---

## 4. Correct a translation

Example: in Russian you want the menu «Контакты» (Contacts) to say «Клиенты».

1. Open **Settings & backup** and click **Edit this language file**. The file (here `ru.txt`) opens
   in Notepad.
2. Press **Ctrl + F**, type the English word `Contacts` and press **Enter**.
3. You find the line:
   ```
   Contacts = Контакты
   ```
   Change only the part after the `=` sign:
   ```
   Contacts = Клиенты
   ```
4. Save the file: **File → Save** (or **Ctrl + S**).
5. In the program, click **Reload language files**. The new word is shown at once.

The same English word can be on several lines (for example in a menu and in a title). Correct each
line you want to change.

---

## 5. Rules for language files

```
# A line that starts with # is a note. The program ignores it.

@name = Español                           information about the language (section 6)

New sale = Nueva venta                    English text = translation
Sales today: {count} · {amount} = Ventas de hoy: {count} · {amount}
                                          the program puts the numbers where {count} and {amount} are
```

| Rule | Example |
|---|---|
| **Left** of the `=` sign: the English text. **Do not change it.** | `New sale` |
| **Right** of the `=` sign: the translation. Change only this part. | `새 판매` |
| Keep words in `{curly brackets}` exactly as they are. You can move them. The program puts numbers, names or dates there. | `{date}`, `{count}`, `{amount}` |
| Nothing after the `=` sign: the English text is shown. | `New sale =` |
| Some English texts contain an `=` sign themselves (formulas). Translate only after the `=` that follows the full English text. | `Overview: revenue − material cost = gross profit; … = 개요: …` |
| The word `DELETE` (in "type DELETE") must stay `DELETE` in Latin capital letters. The program checks for this word before it erases data. | `… DELETE …` |
| The order of the lines does not matter. Empty lines and spaces around `=` do not matter. | |
| Save the file as **UTF-8** (Notepad keeps UTF-8 when you save an existing file). | |

If a line has a mistake, **Settings & backup → Language** shows the line number and what is
wrong. All the other lines still work.

---

## 6. Add a new language

### Easy way (in the program)

1. Open **Settings & backup** and click **Add a new language…**
2. Fill in:
   - **Language code:** 2 or 3 letters, for example `uz` (Uzbek), `vi` (Vietnamese), `kk` (Kazakh),
     or with a country: `pt-br` (Portuguese of Brazil).
   - **Name in that language:** for example `O'zbekcha`. It is shown on the language button.
   - **Name in English** (optional): for example `Uzbek`.
3. Click **Create language file**. Notepad opens the new file. It contains every English text with
   an empty place after each `=` sign:
   ```
   New sale =
   ```
4. Write the translations after the `=` signs. You can translate a part today and the rest later:
   empty lines are shown in English.
5. Save the file, click **Reload language files**, then click the new language.

### By hand

1. Open the languages folder (Settings & backup → **Open languages folder**).
2. Copy `en.txt` and rename the copy with the language code, for example `uz.txt`.
3. Change the information lines at the top:
   ```
   @code = uz
   @name = O'zbekcha
   @englishName = Uzbek
   @locale = uz
   ```
4. Replace the text after each `=` sign with the translation, save, and click
   **Reload language files**.

### The information lines

| Line | What it means | Example |
|---|---|---|
| `@code` | The language code. It must be the same as the file name. | `uz` for `uz.txt` |
| `@name` | The name in the language itself, shown on the language button | `O'zbekcha` |
| `@englishName` | The name in English, shown under it | `Uzbek` |
| `@locale` | How dates and numbers are written | `uz`, `ru-RU`, `en-US` |

What `@locale` changes:

| `@locale` | Date in lists | Number |
|---|---|---|
| `en-GB` (English, the default) | 30 Nov 2026 | 12,345.50 |
| `en-US` | Nov 30, 2026 | 12,345.50 |
| `ru-RU` | 30 нояб. 2026 г. | 12 345,50 |
| `es-ES` | 30 nov 2026 | 12.345,50 |
| `zh-CN` | 2026年11月30日 | 12,345.50 |

The date boxes (where you pick a date) use the Windows date format of the same `@locale`, after
the program is opened again.

To write English dates the American way, open your `en.txt` (Settings & backup → English →
**Edit this language file**), change `@locale = en-GB` to `@locale = en-US`, save, and open the
program again.

---

## 7. The settings file (config.txt)

The settings file keeps the language of this computer:

- **Where:** `%APPDATA%\Item-Management\data\config.txt`
- **Open it:** Settings & backup → **Open settings file**

It contains one value:

```
language = ru
```

To change the language with Notepad: write the code of a language file, save the file, then close
and open the program. The program writes this file again each time you click a language in
Settings.

A second file, `resources\config.txt` in the program folder, contains the values used at the very
first start (language, currency, text size). See [INSTALL.md](INSTALL.md#4-prepare-the-program-for-someone-else-pre-setup).

---

## 8. Prepare computers or an installer in a language

| What you want | How |
|---|---|
| One computer in a language | Click the language on the welcome screen or in Settings. |
| Every new installation starts in a language | Before building the installer, set `language = ru` (for example) in `resources/config.txt` of the project. See [INSTALL.md](INSTALL.md#c-an-installer-that-starts-in-your-language-for-the-person-who-builds-the-installer). |
| Your own language or corrections on other computers (no new installer) | Copy your file (for example `uz.txt`) into `%APPDATA%\Item-Management\data\languages\` on the other computer, then click **Reload language files**. |
| Your own language or corrections in every installation | Give the file to the person who builds the installer. They put it in `resources/languages/` of the project and build a new version. Users who update keep their own corrections ([section 9](#9-after-an-update-of-the-program)). |

---

## 9. After an update of the program

Your corrections are kept. At the first start after an update, the program updates your copies by
itself:

- lines you did **not** change get the new, better translation;
- lines you changed stay as you wrote them;
- new texts are added at the end of the file.

For a language you added yourself, the program cannot know the new texts. Settings shows the button
**Add missing texts to the file (number)**: click it, then translate the new lines at the end of
the file.

The folder `.builtin` inside your languages folder keeps the original files of the program, so the
program can see what you changed. Do not change it.

If a new version no longer includes a language, its file is removed from your languages folder,
unless you changed it. A changed file stays and works as one of your own languages.

**Go back to the original translation:** close the program, delete the file of that language in
your languages folder (for example `ru.txt`) and open the program again. A new copy is made.

---

## 10. Problems and solutions

| Problem | Why | What to do |
|---|---|---|
| Strange letters, for example `ÐÑÐ¾` or `???` | The file was not saved as UTF-8. | In Notepad: **File → Save As**, at the bottom choose **Encoding: UTF-8**, click **Save**. Then type the wrong letters again and click **Reload language files**. |
| Settings shows "Line 25: The "=" sign is missing on this line." | Line 25 has no `=` sign. | In Notepad press **Ctrl + G**, type `25`, press **Enter**. Add the `=` sign, or put `#` at the start of the line. (If **Go To** is grey, turn off **Format → Word Wrap**.) |
| Settings shows "Keep {date} in the translation." | A word in `{curly brackets}` was deleted or translated. | Write it back exactly, for example `{date}`. |
| A new language does not appear | The file name must be the code and `.txt`, for example `uz.txt`. Names like `uz - Copy.txt` or `uz.txt.txt` are not used; Settings lists them. | Rename the file, then click **Reload language files**. |
| A correction does not appear | The file was not saved, or the program has not read it again. | Save in Notepad (**Ctrl + S**), then click **Reload language files**. |
| A translation is too long for a button | Some places are small. | Write a shorter translation. |
| Letters are shown as empty squares | The computer has no font for this alphabet. | Korean, Chinese, Japanese, Thai, Hindi, Arabic and Cyrillic fonts are part of Windows 7–11. For other alphabets, install a font for that language. |

---

## 11. For developers

- **Texts in the code:** the English text is the key.
  - `t('...')` in React components (`useT()` from `src/lib/i18n.tsx`)
  - `tr('...')` in the main process (`electron/translate.ts`)
  - `msg('...')` marks texts in lists outside components; they are translated when shown
  - Values go into placeholders: `t('Last sale {date}', { date })`
- **No plural forms.** Write `Sales: {count}`, not `{count} sales`.
- `npm run i18n:extract` collects every text into `resources/languages/en.txt`. `npm run build`
  runs it. Do not edit `en.txt` by hand.
- `npm run i18n:check` lists the missing and unknown texts and the `{placeholder}` mistakes of
  each language, and saves the files as UTF-8 with BOM and Windows line endings (CRLF), so that
  Notepad on Windows 7 reads them correctly. It fails on placeholder mistakes and broken lines.
- **Add a built-in language:** create `resources/languages/xx.txt` (copy `en.txt`, change the
  information lines, translate), run `npm run i18n:check`, then build. electron-builder installs
  every `resources/languages/*.txt` with the program (`extraResources` in `electron-builder.yml`).
- **Fonts:** Inter is bundled (Latin, Cyrillic, Greek, Vietnamese). For Korean, Chinese, Japanese,
  Thai and Hindi, `src/index.css` picks the Windows font of that alphabet through `:lang()` rules
  (`<html lang>` is the language code). Add a rule there for a new alphabet if needed.
- **Date boxes:** the main process starts Chromium with `--lang=<@locale>` so `<input type="date">`
  follows the language. A language change applies to date boxes after a restart. Chromium honours
  `--lang` on Windows only (on macOS it follows the system languages), so check this on Windows.
- **Copies on the user's computer:** `electron/languages.ts` (`LanguageManager`). The copies are
  updated after a program update with the help of `languages/.builtin/` (see section 9).
  Tests: `tests/i18n.test.ts`.
- The Russian, Spanish and Chinese files were translated with AI assistance. Have a native
  speaker review them before giving the program to users.
