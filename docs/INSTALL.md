# Install Item-Management (no internet needed)

This guide is for the person who installs the program, for example the owner of the
business or a helper. It takes about 5 minutes. No internet is needed at any step.

**Contents**
1. [What you need](#1-what-you-need)
2. [Install](#2-install)
3. [First start](#3-first-start)
4. [Prepare the program for someone else (pre-setup)](#4-prepare-the-program-for-someone-else-pre-setup)
5. [Where the program saves things](#5-where-the-program-saves-things)
6. [Backups and moving to a new computer](#6-backups-and-moving-to-a-new-computer)
7. [Install a new version](#7-install-a-new-version)
8. [Uninstall](#8-uninstall)
9. [Problems and solutions](#9-problems-and-solutions)

---

## 1. What you need

| | |
|---|---|
| **Computer** | Windows 7, 8, 8.1, 10 or 11. 32-bit or 64-bit: the same file works for both. |
| **Windows 7** | Must have **Service Pack 1**. To check: click Start, right-click **Computer**, click **Properties**. It must say "Service Pack 1". |
| **Disk space** | About 250 MB free. |
| **Internet** | Not needed. The program never uses the internet. |
| **Other programs** | None. The database, the language files and everything else are inside the program. You do not need to install a database, .NET, Java or a web browser. |
| **The installer** | The file `Item-Management-Setup-1.0.0.exe` (about 140 MB), for example on a USB stick. |

---

## 2. Install

1. Put the USB stick in the computer. Copy `Item-Management-Setup-1.0.0.exe` to the Desktop.
2. **Double-click** the file.
3. Wait a few seconds. There are no questions to answer.
4. The program opens by itself. An icon called **Item Management** is now on the Desktop and in the
   Start menu.

Good to know:

- **No administrator password is needed.** The program is installed for the Windows user who
  installs it. Use the same Windows user every day: each Windows user has their own data.
- **"Windows protected your PC"** (blue box on Windows 8, 10 and 11): click **More info**, then
  **Run anyway**. Windows shows this box for programs that have no paid digital signature.
  It usually does not appear when the file is copied from a USB stick.
- **Antivirus asks a question:** choose **Allow**.

---

## 3. First start

**Log in.** The program always starts with a login screen. The first time, use:

- user name: **admin**
- password: **admin123** (it is also shown on the screen the first time)

Then the program asks: **Change the default password?** Write your own password twice and click
**Change password**, or click **Keep admin123** to keep it for now. The password can be changed any
time in **Settings & backup → Login**. If you forget it, see
[Forgot the password](#forgot-the-password).

Then the program shows a welcome screen:

![First start screen](images/first-start.png)

1. **Language:** click your language at the top (English, Русский, Español, 中文). The screen
   changes at once.
2. **Business name:** it is shown at the top left of the window.
3. **Main currency:** click your currency (for example ₽ RUB or ¥ JPY). Choose if the symbol is
   before ($100) or after (100 ₽) the number, and if cents are shown. All totals and reports are in
   this currency. Other currencies can be added later in **Settings & backup → Currencies**, each
   with its exchange rate: each order, service and sale keeps its own currency and rate.
4. **Text size:** choose **Large**, **Extra large** or **Largest** if the text is hard to read.
   The colors and the font can be changed later in **Settings & backup → Appearance**.
5. **How do you want to start?**
   - **Start empty:** for real work.
   - **Practice with sample data:** an example café, to try everything without fear. Erase it later
     with **Settings & backup → Erase all data**.
6. Click **Start**.

Everything can be changed later in **Settings & backup**.

---

## 4. Prepare the program for someone else (pre-setup)

You can prepare the program so that the user does not have to choose anything.

### A. On one computer, before giving it to the user

Install the program and fill in the welcome screen yourself (language, business name, currency,
text size). You can also add the services, the materials and the contacts for the user.
The user then only clicks the **Item Management** icon.

### B. The same setup on many computers

Prepare one computer (A above), then:

1. On that computer: **Settings & backup → Save a copy to…** and save the copy on a USB stick.
2. On each other computer: install the program, click **Start empty**, then
   **Settings & backup → Restore from a file…** and choose the copy.

The services, materials, contacts, business name and currency are now the same on every computer.
The language is chosen on each computer: see [LANGUAGES.md](LANGUAGES.md).

### C. An installer that starts in your language (for the person who builds the installer)

Open the file `resources/config.txt` in the project with a text editor and change the values:

```
language = ru
currencySymbol = ₽
currencyPosition = after
currencyDecimals = 2
textSize = large
```

| Line | What it means | Values |
|---|---|---|
| `language` | Language at the first start | `en`, `ru`, `es`, `zh`, or the code of any language file |
| `currencySymbol` | Main currency chosen on the first start screen | for example `$` `€` `£` `₩` `₽` `¥` `so'm` |
| `currencyPosition` | Symbol before or after the number | `before` ($100) or `after` (100 ₽) |
| `currencyDecimals` | Show cents | `2` (show) or `0` (hide) |
| `textSize` | Text size | `small`, `normal`, `large`, `xlarge` (extra large) or `xxlarge` (largest) |

Then build the installer with `npm run dist:win`. Every computer that installs this installer
starts in that language with these choices already selected on the welcome screen.

The same file is installed next to the program (`resources\config.txt` in the program folder).
Changing it there works only for computers and Windows users that have **not** started the program
yet, and a new version of the installer replaces it. For a lasting change, use the project file
above.

---

## 5. Where the program saves things

Everything is saved on the computer, in the Windows user's folder:

| What | Where |
|---|---|
| Your data (one file) | `%APPDATA%\Item-Management\data\item-management.db` |
| Automatic backups | `%APPDATA%\Item-Management\data\backups\` |
| Settings file of this computer (language, password reset) | `%APPDATA%\Item-Management\data\config.txt` |
| Language files (you can edit them) | `%APPDATA%\Item-Management\data\languages\` |
| Fonts added in Settings & backup → Appearance | `%APPDATA%\Item-Management\data\fonts\` |
| Error log (for support) | `%APPDATA%\Item-Management\data\logs\app.log` |
| The program itself | `%LOCALAPPDATA%\Programs\item-management\` |
| Built-in language files and default settings | `resources\languages\` and `resources\config.txt` in the program folder |

**How to open the data folder:**
- In the program: **Settings & backup → Open data folder**, or
- Press the **Windows key + R**, type `%APPDATA%\Item-Management\data` and press **Enter**.

**How to open the program folder:** right-click the **Item Management** icon on the Desktop and
click **Open file location**.

---

## 6. Backups and moving to a new computer

**Automatic backups**
- Every day, when the program starts, a backup is made. The last 30 are kept.
- Before a restore or "Erase all data", a safety copy is made. The last 10 are kept.
- When a new version upgrades the data at its first start, a safety copy of the data as it was
  is made first (the older version can still open it).
- If the data file is damaged (for example after a power cut), the program restores the latest
  automatic backup by itself and keeps the damaged file next to it.

**A copy on a USB stick (do it at least once a month)**
1. Put a USB stick in the computer.
2. Open **Settings & backup** and click **Save a copy to…**
3. Choose the USB stick and click **Save**. The file is called, for example,
   `Item-Management-backup-2026-11-30.db`.

**Move to a new computer**
1. Install the program on the new computer, log in (admin / admin123) and click **Start empty**.
2. Open **Settings & backup → Restore from a file…** and choose the copy from the USB stick.
3. If you made your own translations, also copy the folder
   `%APPDATA%\Item-Management\data\languages` from the old computer to the same place on the new
   computer, then click **Reload language files** in Settings.
4. If you added fonts in **Settings & backup → Appearance**, also copy the folder
   `%APPDATA%\Item-Management\data\fonts` to the same place on the new computer, or add the fonts
   again there.

**The password** stays the one you use now when you restore a backup or erase all data: a backup
does not bring back an old password.

**The colors, the font and the text size** chosen on this computer stay the same too when you
restore a backup or erase all data. On a new computer where nothing was chosen yet, the restored
backup brings the look it was made with.

### Forgot the password

The password can be set back to **admin123** on the computer itself. Your data is kept.

1. Close the program.
2. Open the data folder: press the **Windows key + R**, type `%APPDATA%\Item-Management\data` and
   press **Enter** (or click **Forgot the password? → Open the data folder** on the login screen).
3. Open `config.txt` with Notepad.
4. On the line `resetPassword = no`, change `no` to `yes` and save the file.
5. Start the program and log in with **admin** / **admin123**, then choose a new password.
   The line goes back to `no` by itself.

The login keeps other people from opening the program on this computer. It does not encrypt the
data file, so keep your USB copies in a safe place too.

---

## 7. Install a new version

1. Close the program. (If it is still open, the installer asks to close it: click **OK**.)
2. Double-click the new `Item-Management-Setup-<version>.exe`.

Your data, your backups, your settings and your language corrections are kept.
If the new version has to upgrade your data, it first keeps a copy of it as it was: it is in
**Settings & backup**, in the list of backups, marked **Safety copy**.

**Coming from a version without exchange rates or with 7 payment methods**, the upgrade also:
- keeps 4 payment methods: **Cash**, **Bank transfer**, **Phone payment** and **Bill / Invoice**.
  Old payments marked *Card* or *Cheque* become **Bank transfer**, *Mobile payment* becomes
  **Phone payment** and *Other* becomes **Cash**;
- gives every record an exchange rate. Records in the main currency get 1. If you used other
  currencies, the program asks once for their rates after you log in (**Set the exchange
  rates**). The records made before take that rate.

---

## 8. Uninstall

- **Windows 10 and 11:** Start → Settings → Apps → **Item Management** → Uninstall.
- **Windows 7 and 8:** Control Panel → Programs and Features → **Item Management** → Uninstall.

Your data is **not** deleted, so the program can be installed again later with all the data.
To delete the data too, delete the folder `%APPDATA%\Item-Management` after uninstalling.
Make a copy on a USB stick first if you may need the data again.

---

## 9. Problems and solutions

| Problem | Solution |
|---|---|
| "Windows protected your PC" | Click **More info**, then **Run anyway**. |
| The program does not start on Windows 7 | Windows 7 needs Service Pack 1 (see [What you need](#1-what-you-need)). |
| Double-clicking the icon again does nothing new | The program is already open. Its window comes to the front. Look at the taskbar at the bottom of the screen. |
| A message says the data file was damaged | The latest automatic backup was restored. Check the last records and enter again what is missing. |
| The text is too small | **Settings & backup → Appearance → Text size: Large**, **Extra large** or **Largest**. |
| A message in **Appearance** says the chosen font cannot be shown | The font file is no longer in the `fonts` folder, or it is damaged. Click **Add a font file…** and choose it again, or choose another font. Until then the standard font is used. |
| A font file is refused | Only single fonts can be added: `.ttf`, `.otf`, `.woff` or `.woff2`, up to 30 MB. A `.ttc` file holds several fonts and cannot be used. |
| Wrong language | **Settings & backup → Language**, click your language. |
| Forgot the password | See [Forgot the password](#forgot-the-password): `resetPassword = yes` in `config.txt`. |
| Strange letters or squares in a translation | The language file was not saved as UTF-8. See [LANGUAGES.md](LANGUAGES.md#10-problems-and-solutions). |
| You need help from a technician | Send them the file `%APPDATA%\Item-Management\data\logs\app.log`. It contains program messages and error details, not your sales, prices or contacts. |
