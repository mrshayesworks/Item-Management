# Item-Management: user guide

Item-Management keeps the records of a small business or a restaurant: what you buy, what you
sell, who owes money, and how much you earn.

- It works **without internet**. Your data stays on your computer.
- It **saves by itself** after every change. There is no Save button for the whole program.
- It makes a **backup every day**.

The same guide is inside the program, in your language: click **Help & guide** at the bottom left.
It can be printed.

**Contents**
1. [Open the program](#1-open-the-program)
2. [The main screen](#2-the-main-screen)
3. [Before the first day](#3-before-the-first-day)
4. [Every day: sales, orders and expenses](#4-every-day-sales-orders-and-expenses)
5. [Money owed: unpaid bills](#5-money-owed-unpaid-bills)
6. [Prices of materials](#6-prices-of-materials)
7. [Count your stock (restaurants)](#7-count-your-stock-restaurants)
8. [How is the business doing? (Analysis)](#8-how-is-the-business-doing-analysis)
9. [Find, change or delete a record](#9-find-change-or-delete-a-record)
10. [Excel and printing](#10-excel-and-printing)
11. [Keep your data safe](#11-keep-your-data-safe)
12. [Colors, font and text size](#12-colors-font-and-text-size)
13. [Words used in the program](#13-words-used-in-the-program)

Installing the program, moving it to a new computer and other technical topics are in
[INSTALL.md](INSTALL.md). Changing and translating the language is in
[LANGUAGES.md](LANGUAGES.md).

---

## 1. Open the program

Double-click the **Item Management** icon on the Desktop. You can also find it in the Start menu.

The program asks for your **user name** and **password**. The first time, they are **admin** and
**admin123**. After you log in, choose your own password (or keep admin123 for now). Change it any
time in **Settings & backup → Login**. Click **Log out** at the bottom left when you leave the
computer.

The first time, the program also asks for your language, your business name and your currency. See
[INSTALL.md → First start](INSTALL.md#3-first-start).

---

## 2. The main screen

![Home screen](images/home.png)

The menu on the left is always there:

| Button | What it is for |
|---|---|
| **New sale** | Record something you sold. |
| **New material order** | Record something you bought. |
| **Home** | Today and this month at a glance, who owes you money, and whom you owe. |
| **Services & sales** | What you sell, and every sale. |
| **Materials** | What you buy, your orders, price history and stock counts. |
| **Contacts** | Your buyers (customers) and sellers (suppliers). |
| **Transactions** | All money in and out, unpaid bills, rent, salaries and other costs. |
| **Analysis** | Profit by day, week, month or year. |
| **Help & guide** | Short instructions, in your language. |
| **Settings & backup** | Language, business name, phone and address, currencies, colors, font and text size, backups. |

---

## 3. Before the first day

Tell the program once what you sell and what you buy. After that you only record sales and orders.

### 3.1 What you sell (services)

Open **Services & sales → Services** and click **New service**. Choose the type of service:

| | **Normal** service | **Restaurant** service |
|---|---|---|
| Example | Catering for an event, a birthday cake, a repair | A café or a restaurant: many small sales every day |
| Each sale keeps | The buyer, the materials used, the profit | Only the amount and how it was paid |
| Material cost | The materials of each sale, at their price on the day of the sale | The food used between your stock counts (the food bought, until you count) |

### 3.2 What you buy (materials)

Open **Materials** and click **Register material**: for example "Beef", "Flour" or "Coffee beans",
with the unit (kg, L, piece…) and the usual price.

You can also skip this step: when you record an order, type a new name and the material is
registered for you.

### 3.3 Buyers and sellers (contacts)

Open **Contacts** and click **New contact**. Write the name, the **company** (for example the
shop of a seller) and the **phone** number. Or type a new name while you record a sale or an
order: the contact is added for you.

In every list, a seller is shown with their company and phone number under the name, so you can
see at once whom to call.

---

## 4. Every day: sales, orders and expenses

### 4.1 Record a sale

![New sale](images/new-sale.png)

1. Click **New sale** (top left).
2. Choose the service. The usual price, its currency and the materials are filled in for you.
3. Change the quantity, the price or the materials if needed. To sell in another currency, choose
   it next to the price and check the exchange rate (see [4.5](#45-several-currencies)).
4. Choose the buyer, or type a new name.
5. Choose the payment method: **Cash**, **Bank transfer**, **Phone payment** or **Bill / Invoice**.
6. **Has the customer paid?** Choose **Paid in full**, **Paid a part** or **Pay later**.
   For "Pay later", write the pay-by date: the program reminds you when it is late.
   **Bill / Invoice** chooses "Pay later" for you, with a pay-by date in 14 days.
7. Click **Save sale**.

Under each material, the program shows how much is **in stock**: what you bought minus what your
sales used (or your last stock count). A sale cannot use more than you have. For example, if you
bought 2 kg of beef and the sale needs 5 kg, the line turns red.

When you click **Save sale**, the program asks what to do with the missing 3 kg:

- **Add them to the last order** (the order of 2 kg becomes 5 kg, at the same price). What you
  already paid stays paid; the rest is owed to the seller and appears in **Unpaid bills**.
- **Record a new order**, for example when you bought them at another price or from another
  seller. Write the price, the seller and whether you paid.

The order and the sale are then saved together. Or click **Go back** and lower the quantity.

If you change or delete an order whose material was already used in sales, the program asks you to
confirm, because the stock would go below zero.

The program calculates the profit with the price of each material on the day of the sale.
If you enter the same sale twice by mistake, the program asks if it is a double entry.

### 4.2 Restaurant: record the day's sales

1. Click **New sale** and choose your restaurant service.
2. Write what was sold, for example "Daily sales (cash)", and the amount.
3. Record bank transfers and phone payments as separate sales, for example "Daily sales (bank
   transfer)". Each payment method is then counted.

You do not choose a buyer or materials for restaurant sales.

### 4.3 Record a material order

![New material order](images/new-order.png)

1. Click **New material order** (top left).
2. Choose the material, or type a new name.
3. Write the quantity and the price per unit, and choose the currency you paid in next to the
   price. The total is calculated for you. For a currency other than the main one, check the
   exchange rate below the price.
4. **Used for:** choose your restaurant if the material is food for the restaurant. This makes the
   restaurant food cost correct.
5. Choose the seller and the payment method.
6. **Have you paid?** Choose **Paid in full**, **Paid a part** or **Pay later**.
7. Click **Save order**.

### 4.4 Record rent, salaries and other costs

**Other expenses** are the money you spend that is not for materials: rent, salaries,
electricity, water and gas, transport, repairs, equipment, taxes, marketing, bank charges.
**Other income** is money you receive that is not a sale, for example a refund or a loan.
They are taken away from (or added to) the gross profit to give the **net profit**.

**Record one:** on the **Home** screen click **Record an expense**, or open **Transactions** and
click **Other income / expense**. Choose **Money out (expense)** or **Money in (income)**, the
amount, the date and a category (rent, salaries, electricity…). If the cost belongs to one
service, choose it in **For which service?** so it counts in the profit of that service.
You can choose another currency next to the amount: then check its exchange rate.

**Change or delete one:**
1. Open **Transactions**. In the list, choose the type **Other income / expenses**.
2. Click the line. The form opens.
3. Change what you need and click **Save**, or click **Delete** to remove it.

In **Analysis → Overview**, you can also click **Other expenses** (or **Other income**) in the
profit and loss to see the list for the chosen period.

### 4.5 Several currencies

You can buy and sell in several currencies, for example dollars, rubles and yen. **Each material
order, service, sale and payment keeps its own currency and its own exchange rate.** All totals,
the **Home** screen, **Transactions** and **Analysis** are in **one currency: the main currency**.

**The main currency** is the one you chose on the first start. To use another one, open
**Settings & backup → Currencies** and click **Make main** next to it. The rates of the other
currencies are converted for you; nothing else changes.

**Add a currency (once):** open **Settings & backup → Currencies** and click **Add a currency**.
Click one of the common currencies (₽ RUB, ¥ JPY, € EUR…) or write its code and symbol.
**The exchange rate is required:** what 1 unit is worth in the main currency. Fill in either box,
the other is calculated: for example **1 EUR = 1.08 USD** or **1 USD = 0.925926 EUR**. You can
also choose **+ Add a currency…** in any currency list.

**Records in another currency:**

| Record | Its currency and rate |
|---|---|
| **Material order** | The currency you paid in, at the rate of that currency today. The next order of the same material starts in the same currency. |
| **Service** | The currency of its usual price. |
| **Sale** | The currency of its service. You can choose another one next to the price: the usual price is converted at the rates. |
| **Payment** | A payment of a sale or an order is always in its currency and at its rate. Other income and expenses have their own currency and rate. |

Next to the price of a record in another currency there is an **Exchange rate** box. It is filled
in with the rate of the currency today. Change it if you got another rate that day: it is used for
**this record only**. The form shows the amount in the main currency, for example
**€50.00 ≈ $54.00**, so you can check the rate.

**When the rate changes:** change it in **Settings & backup → Currencies** (pencil button). New
records take the new rate. **Records made before keep the rate they were made at**, so old totals
do not move.

**Example:** your main currency is the dollar and 1 RUB = 0.01 USD. You buy wax for 150 ₽: the
order counts as $1.50. A sale of 500 ₽ counts as $5.00 in the totals.

**Materials bought in another currency:** if a sale in dollars uses wax bought in rubles, the wax
cost is converted into dollars with the rate of the ruble when you record the sale (150 ₽ → $1.50),
so the profit of the sale is complete.

**What you see:**
- Lists show each record in its own currency, and its value in the main currency below it:
  **500.00 ₽ ≈ $5.00**.
- Totals at the top of lists, the **Home** screen, **Transactions** and **Analysis** are in the
  main currency. A note under the title says so when you use more than one currency.
- **Export to Excel** has the columns **Currency**, **Exchange rate** and the amount in the main
  currency.

**Change the currency of a record:** open it and choose another currency. Its rate becomes the rate
of that currency (change it if needed), and its payments change with it. Use this to correct a
mistake.

**After the update from the version without exchange rates:** if you used other currencies, the
program asks once for their rates after you log in (**Set the exchange rates**). The records made
before take that rate. Until a rate is set, records in that currency show "rate not set" and are
left out of the totals. You can also set the rates later in **Settings & backup → Currencies**.

### 4.6 Receipts: print or save as PDF

Every sale has a **receipt** for the customer.

1. Click the sale in the list (or the printer button at the end of its line).
2. Click **Receipt (print or PDF)**. The receipt is shown: your business name, phone and address,
   the receipt number and date, the buyer, what was sold, the total, what was paid and what is
   still owed, in the currency of the sale.
3. Click **Save as PDF** to keep it as a file or send it to the customer (by e-mail or messenger),
   or **Print** to print it on paper.

- Fill in your business **name, phone and address** once in **Settings & backup → Business**.
- Costs and profit are never printed. The notes of the sale are printed only if you turn on
  **Show the notes on the receipt**.

---

## 5. Money owed: unpaid bills

![Unpaid bills](images/unpaid-bills.png)

Open **Transactions → Unpaid bills**:

- **Customers owe you:** click **Receive** when a customer pays you.
- **You owe sellers:** click **Pay** when you pay a seller.

Write the amount. It can be only a part of what is owed; the rest stays in the list.
Bills that are late are shown in **red** with the word **Overdue**, also on the Home screen.

---

## 6. Prices of materials

Every order saves the price of the material on that day, so the program knows the **price
history**. Open a material (click its name in **Materials**) to see its orders, a chart of its price
and where it was used.

If a price changes without an order, click **Change price** on the page of the material and write
the new price and the date.

---

## 7. Count your stock (restaurants)

A restaurant cannot know how much of each ingredient every dish uses. A stock count makes the food
cost exact. From one count to the next:

> **Food used = stock at the first count + food bought in between − stock at the next count**

1. At the end of a week or a month, after closing, open **Materials → Stock counts** and click
   **New stock count**.
2. Write how much of each ingredient is left. Leave a line empty if you did not count it.
3. The column **Used** shows how much of each ingredient was used: last count + bought since −
   counted now. For example, 3.8 kg at the last count + 3 kg bought − 5 kg now = 1.8 kg used.
   In red, the count is higher than the last count and the orders together: an order may be missing,
   or the count is wrong.
4. Click **Save**. The program calculates the value of the stock with the prices of that day.

Count on the same day every week or every month.

How the food cost is counted:

- The food used between two counts is the food cost of the sales made between them.
- **Food you buy after a count is not a cost yet.** You may buy more while you cook with the food
  you have: what you did not use is still in your stock, and the next count shows how much was used.
  So a big order does not make the profit fall below zero.
- The sales after the last count get an estimated food cost: their amount × the food cost % of your
  last counts (at least the last 4 weeks). The next count replaces the estimate with the real amount.
- When the period you look at covers only part of the time between two counts, the food used is
  shared out by the sales of each part.
- Before your first stock count, the food cost is the food you bought.
- Open a count in **Materials → Stock counts** to see, for each ingredient, the last count, what was
  bought since and what was used.

---

## 8. How is the business doing? (Analysis)

![Analysis](images/analysis.png)

1. Open **Analysis**.
2. At the top, choose the period (this month, last month, this year…) and **Day**, **Week**,
   **Month** or **Year**. All amounts are in the main currency: records in other currencies are
   converted at their own exchange rate.
3. Choose a tab:
   - **Overview:** money earned and spent for the whole business.
   - **By service:** the profit of each service.
   - **Restaurant:** the food cost of the restaurant.

How to read the numbers:

| Word | Meaning |
|---|---|
| **Revenue** | All the money of your sales. |
| **Material cost** | What the materials used for these sales cost. |
| **Gross profit** | Revenue − material cost. |
| **Other expenses** | Rent, salaries, electricity and other costs. |
| **Net profit** | Gross profit + other income − other expenses. What the business really earned. |
| **Food cost** | Restaurant: the food used, from your stock counts (see [section 7](#7-count-your-stock-restaurants)). |
| **Food cost %** | Food cost ÷ restaurant sales. Most restaurants are between **28% and 35%**. |

![Restaurant analysis](images/restaurant-analysis.png)

Click **Table** above any chart to see the exact numbers.

---

## 9. Find, change or delete a record

- **Find:** every list has a search box at the top. Type a word: a name, a phone number, a
  material… You can also choose the dates and other filters.
- The list of sales shows the **last month** first. Choose other dates at the top to see older sales.
- **Change:** click the pencil ✏ at the end of a line.
- **See the details or delete:** click the line. The details open on the right side, with the
  buttons **Edit** and **Delete**. The program always asks before it deletes something.

---

## 10. Excel and printing

- Click **Export to Excel** above a list and choose where to save the file. It opens in Excel.
  Each line keeps its currency in the **Currency** column, with its **Exchange rate** and the
  amount in the main currency.
- The receipt of every sale can be printed or saved as PDF: see [4.6](#46-receipts-print-or-save-as-pdf).
- The guide inside the program (**Help & guide**) has the buttons **Print** and **Save as PDF**.

---

## 11. Keep your data safe

- The program saves every change at once and makes a **backup every day**.
- **Once a month**, save a copy on a USB stick: **Settings & backup → Save a copy to…**
- To go back to an earlier day: **Settings & backup**, choose a backup in the list, click
  **Restore**. A safety copy of your current data is made first, so you can change your mind.
- New computer: install the program, then **Settings & backup → Restore from a file…** and choose
  the copy from the USB stick. More details in [INSTALL.md](INSTALL.md#6-backups-and-moving-to-a-new-computer).

---

## 12. Colors, font and text size

Open **Settings & backup → Appearance**. Every change is shown at once.

- **Theme color:** the color of the buttons, the links and the selected menu item. Click one of the
  10 colors, or **Your own** to pick any color. The program makes the lighter and darker shades by
  itself and keeps the text easy to read on every color.
- **Color the side menu too:** the menu on the left takes a dark shade of the theme color instead of
  dark gray.
- **Font:** click a font to use it. The list shows the standard font (Inter), the Windows fonts of
  this computer and the fonts you added, each written in its own letters.
- **Add a font file…:** choose a font file, for example from a USB stick: a `.ttf` or `.otf` file
  (`.woff` and `.woff2` work too). The font is copied into the program, so the USB stick can be
  removed. Letters the font does not have (for example Cyrillic or Chinese letters in a font made
  for English) are shown in the standard font. The trash button next to a font you added deletes it.
- **Text size:** Small, Normal, Large, Extra large or Largest. All text and buttons get bigger or
  smaller.
- **Standard colors and font** brings back the indigo color, the dark gray menu and the Inter font.

The colors, the font and the text size belong to this computer, and the login screen uses them too.
Restoring a backup or erasing all data keeps them. Fonts you added are not in backups: on a new
computer, add them again (or copy the `fonts` folder, see
[INSTALL.md](INSTALL.md#6-backups-and-moving-to-a-new-computer)).

---

## 13. Words used in the program

| Word | Meaning |
|---|---|
| **Service** | Something you sell: a dish, a cake, catering, a repair. |
| **Sale** | One time you sold a service. |
| **Material** | Something you buy to make your services: ingredients, parts, supplies. |
| **Material order** | One time you bought materials. |
| **Buyer** | A customer. |
| **Seller** | A supplier. |
| **Paid / Partly paid / Not paid** | How much of a sale or an order has been paid. |
| **Pay-by date** | The date when an unpaid bill must be paid. |
| **Overdue** | The pay-by date has passed and the bill is not paid. |
| **Stock count** | Counting what is left in the kitchen or the store room. |
| **Backup** | A copy of all your data, to bring it back if something goes wrong. |
| **Currency** | The money of a record (dollars, rubles, yen…). Each order, service, sale and payment keeps its own. |
| **Main currency** | The currency of all totals and reports, and the one chosen first in new records. Change it with **Make main** in Settings & backup → Currencies. |
| **Exchange rate** | What 1 unit of a currency is worth in the main currency, for example 1 EUR = 1.08 USD. Each record keeps the rate it was made at. |
| **Payment method** | How the money was paid: Cash, Bank transfer, Phone payment or Bill / Invoice. |
| **Receipt** | The paper (or PDF file) for the customer: what was sold, the total and what was paid. |
