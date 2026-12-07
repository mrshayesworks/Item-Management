import {
  BarChart3,
  CircleHelp,
  ClipboardList,
  Coins,
  Download,
  FileDown,
  HandCoins,
  KeyRound,
  Languages,
  Lightbulb,
  Package,
  Palette,
  Printer,
  ReceiptText,
  Rocket,
  ShieldCheck,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/Display';
import { useToast } from '@/components/ui/Feedback';
import { api, errorMessage } from '@/lib/api';
import { useT } from '@/lib/i18n';

interface Topic {
  id: string;
  icon: LucideIcon;
  title: string;
  intro: string;
  steps: string[];
  tip?: string;
}

function useTopics(): Topic[] {
  const t = useT();
  return [
    {
      id: 'start',
      icon: Rocket,
      title: t('Getting started'),
      intro: t('Set up the program once. After that you only record what you sell and what you buy.'),
      steps: [
        t('Open “Services & sales” → “Services” and add what you sell. Choose “Restaurant” for food sold without tracking each customer.'),
        t('Open “Materials” and register what you buy: ingredients, parts or supplies.'),
        t('Add your buyers and sellers in “Contacts”, or simply type a new name while recording a sale or an order.'),
        t('Use the big buttons “New sale” and “New material order” at the top left every day.'),
      ],
      tip: t('Everything is saved automatically. There is no Save button for the whole program.'),
    },
    {
      id: 'sale',
      icon: ReceiptText,
      title: t('Record a sale'),
      intro: t('A sale is a service you sold. Normal services keep the buyer, the materials used and the profit of every sale.'),
      steps: [
        t('Click “New sale” and choose the service.'),
        t('The usual price and materials are filled in. Change the quantity, price or materials if needed.'),
        t('Under each material you see how much is in stock. If the sale needs more, the program asks when you save: add what is missing to the last order, or record a new order.'),
        t('The sale is in the currency of its service. To sell in another currency, choose it next to the price.'),
        t('Choose the buyer. Type a new name to add a new customer.'),
        t('Choose how the customer paid: in full, a part, or later. For “later”, the pay-by date is remembered.'),
        t('Click “Save sale”. The profit is calculated with the price of each material on the sale date.'),
      ],
      tip: t('If you enter the same sale twice by mistake, the program asks if it is a double entry.'),
    },
    {
      id: 'receipt',
      icon: Printer,
      title: t('Receipts: print or save as PDF'),
      intro: t('Every sale has a receipt for the customer: what was sold, the total, what was paid and what is still owed.'),
      steps: [
        t('Click a sale in the list, then click “Receipt (print or PDF)”. You can also click the printer button at the end of the line.'),
        t('Click “Save as PDF” to keep the receipt as a file or send it to the customer, or “Print” to print it on paper.'),
        t('Your business name, phone and address are printed at the top. Fill them in Settings & backup → Business.'),
      ],
      tip: t('The notes of a sale are printed only if you turn on “Show the notes on the receipt”. Costs and profit are never printed.'),
    },
    {
      id: 'restaurant',
      icon: UtensilsCrossed,
      title: t('Restaurant sales'),
      intro: t('In a restaurant you cannot track the buyer or the ingredients of every dish. You record the money you take in.'),
      steps: [
        t('Click “New sale” and choose your restaurant service.'),
        t('Write what was sold, for example “Daily sales (cash)”, and the amount.'),
        t('Record bank transfers and phone payments as separate entries, for example “Daily sales (bank transfer)”, so each payment method is counted.'),
        t('Link your food purchases to the restaurant (field “Used for” in the order).'),
      ],
      tip: t('The food cost of the restaurant is shown in Analysis → Restaurant, by day, week and month.'),
    },
    {
      id: 'materials',
      icon: Package,
      title: t('Buy materials and follow prices'),
      intro: t('Record every order. The program keeps the price history of each material and what you still owe.'),
      steps: [
        t('Click “New material order” and choose the material (or type a new name to register it).'),
        t('Enter the quantity and the price per unit. The total is calculated for you.'),
        t('Choose the seller and how you paid: in full, a part or later.'),
        t('Open a material to see its orders, its price history with a chart, and where it was used.'),
      ],
      tip: t('If a price changes without an order, use “Change price” on the material page.'),
    },
    {
      id: 'payments',
      icon: HandCoins,
      title: t('Pay later and unpaid bills'),
      intro: t('Sales and orders can be paid in several parts. The program shows who owes you and whom you owe.'),
      steps: [
        t('Open “Transactions” → “Unpaid bills”.'),
        t('Click “Receive” when a customer pays you, or “Pay” when you pay a seller.'),
        t('Enter the amount. It can be only a part of what is owed.'),
        t('Late bills are marked “Overdue” in red, also on the Home screen.'),
        t('To change or delete rent, salaries and other costs: open “Transactions”, choose “Other income / expenses” and click the line.'),
      ],
      tip: t('Rent, salaries and other costs are recorded with “Other income / expense” in Transactions.'),
    },
    {
      id: 'currencies',
      icon: Coins,
      title: t('Several currencies'),
      intro: t('Each material order, service, sale and payment keeps its own currency and its exchange rate. Totals, the Home screen, Transactions and Analysis are all in the main currency.'),
      steps: [
        t('Add the currencies you use in Settings & backup → Currencies, with their exchange rate: what 1 unit is worth in the main currency. You can type it either way, for example 1 $ = 92.5 ₽.'),
        t('Choose the main currency there too (“Make main”). The rates of the other currencies are then converted for you.'),
        t('A material order or a sale in another currency takes the rate of that currency. You can change the rate of that record only, next to its price.'),
        t('Changing the rate in Settings is used by new records only. Records made before keep the rate they were made at.'),
        t('The cost of a material bought in another currency is converted into the currency of the sale, so the profit of every sale is complete.'),
      ],
      tip: t('A payment of a sale or an order is in its currency and at its rate. Lists show both amounts, for example €100.00 ≈ $108.00.'),
    },
    {
      id: 'stock',
      icon: ClipboardList,
      title: t('Count your stock (restaurants)'),
      intro: t('A stock count makes the restaurant food cost exact: stock at the start + purchases − stock at the end.'),
      steps: [
        t('At the end of a week or month, after closing, open Materials → Stock counts → New stock count.'),
        t('Write how much of each ingredient is left. Leave a line empty if you did not count it.'),
        t('The column “Used” shows: last count + bought since − counted now. Red means the count is higher than that: an order may be missing.'),
        t('Save. The value of the stock is calculated with the prices of that day.'),
        t('Food you buy after a count is not a cost yet: it counts at the next count. Until then, the sales after the last count get an estimated food cost.'),
      ],
      tip: t('Count on the same day every week or month for the best results.'),
    },
    {
      id: 'analysis',
      icon: BarChart3,
      title: t('Read the analysis'),
      intro: t('The Analysis screen shows how much you earn and spend for any period.'),
      steps: [
        t('Choose the period at the top (this month, last month, this year…) and Day, Week, Month or Year.'),
        t('Overview: revenue − material cost = gross profit; minus other expenses = net profit.'),
        t('By service: the profit of each service and the materials bought for it.'),
        t('Restaurant: the food cost percentage. Most restaurants are between 28% and 35%.'),
      ],
      tip: t('Click “Table” on any chart to see the exact numbers.'),
    },
    {
      id: 'contacts',
      icon: Users,
      title: t('Buyers and sellers'),
      intro: t('Contacts keep the phone, address and the full history of money with each person or company.'),
      steps: [
        t('Open “Contacts” and click “New contact”, or add contacts while recording a sale or an order.'),
        t('Open a contact to see their sales, orders, payments and what is still owed.'),
      ],
    },
    {
      id: 'login',
      icon: KeyRound,
      title: t('Log in and password'),
      intro: t('The program asks for a user name and a password when it starts, so other people cannot open your data.'),
      steps: [
        t('The first time, log in with the user name admin and the password admin123.'),
        t('Then choose your own password, or keep admin123. You can change it any time in Settings & backup → Login.'),
        t('Click “Log out” at the bottom left when you leave the computer.'),
        t('Forgot the password? Click “Forgot the password?” on the login screen and follow the steps.'),
      ],
    },
    {
      id: 'backup',
      icon: ShieldCheck,
      title: t('Backups and moving to another computer'),
      intro: t('Your data is saved on this computer, and a backup copy is made every day automatically.'),
      steps: [
        t('Open “Settings & backup” and click “Save a copy to…” to save your data on a USB stick.'),
        t('On a new computer, install the program, then use “Restore from a file…” and choose the copy.'),
        t('If something went wrong, choose any backup in the list and click “Restore”. A safety copy is made first.'),
      ],
      tip: t('Make a copy on a USB stick at least once a month.'),
    },
    {
      id: 'languages',
      icon: Languages,
      title: t('Change or translate the language'),
      intro: t('The program can be used in several languages. Language files are simple text files on this computer and work without internet.'),
      steps: [
        t('To change the language: open “Settings & backup” and click a language at the top.'),
        t('To correct a translation: click “Edit this language file”. Each line is: English text = translation. Change only the text after the "=" sign.'),
        t('Save the file in Notepad, then click “Reload language files”. Texts that are not translated are shown in English.'),
        t('To add a new language: click “Add a new language…”, write its code and name, then translate the file that opens.'),
        t('The settings file (config.txt) keeps the language of this computer. It can be changed with Notepad too.'),
      ],
      tip: t('Keep words in {curly brackets} exactly as they are: the program puts numbers and names there.'),
    },
    {
      id: 'appearance',
      icon: Palette,
      title: t('Colors, font and text size'),
      intro: t('You can change how the program looks on this computer: its color, its font and the size of the text.'),
      steps: [
        t('Open “Settings & backup” and find “Appearance”.'),
        t('Click a color to change the color of the buttons and links. With “Your own” you can pick any color.'),
        t('Click a font to use it. To use a font of your own, click “Add a font file…” and choose a .ttf or .otf file, for example from a USB stick.'),
        t('Text size makes all text and buttons bigger. Choose “Largest” if the text is hard to read.'),
        t('“Standard colors and font” brings back the colors and the font the program had at the start.'),
      ],
      tip: t('Fonts you add stay on this computer, in the “fonts” folder. On another computer, add them again.'),
    },
    {
      id: 'export',
      icon: Download,
      title: t('Excel and printing'),
      intro: t('Most lists can be saved as a file that opens in Excel.'),
      steps: [
        t('Click “Export to Excel” above a list. Choose where to save the file.'),
        t('Each line of an export keeps its currency in the “Currency” column.'),
        t('This guide can be saved as a PDF file with the button at the top of this page, then printed.'),
        t('Receipts of sales are printed or saved as PDF from the sale (see “Receipts: print or save as PDF”).'),
      ],
    },
  ];
}

export function HelpPage() {
  const t = useT();
  const toast = useToast();
  const topics = useTopics();
  const [saving, setSaving] = useState(false);

  const savePdf = async () => {
    setSaving(true);
    try {
      const result = await api('help.savePdf');
      if (result) toast.success(t('Guide saved as PDF'), result.path);
    } catch (err) {
      toast.error(t('Could not save'), errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title={t('Help & guide')}
          subtitle={t('Short step-by-step instructions for everything you can do. Works without internet.')}
          icon={CircleHelp}
          actions={
            <>
              <Button icon={Printer} onClick={() => window.print()}>
                {t('Print')}
              </Button>
              <Button variant="primary" icon={FileDown} loading={saving} onClick={() => void savePdf()}>
                {t('Save as PDF')}
              </Button>
            </>
          }
        />
      </div>
      <h1 className="mb-6 hidden text-2xl font-semibold print:block">{t('Item Management: user guide')}</h1>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[15rem_minmax(0,1fr)] print:block">
        <nav className="print:hidden">
          <div className="sticky top-4 space-y-1">
            {topics.map((topic) => (
              <a
                key={topic.id}
                href={`#help-${topic.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(`help-${topic.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <topic.icon size={16} className="shrink-0 text-slate-400" />
                {topic.title}
              </a>
            ))}
          </div>
        </nav>
        <div className="space-y-5">
          {topics.map((topic, index) => (
            <section key={topic.id} id={`help-${topic.id}`} className="card break-inside-avoid scroll-mt-4 p-6 print:mb-4 print:shadow-none">
              <div className="mb-3 flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <topic.icon size={20} />
                </span>
                <h2 className="text-lg font-semibold text-slate-900">
                  {index + 1}. {topic.title}
                </h2>
              </div>
              <p className="mb-3 text-[0.95rem] leading-relaxed text-slate-600">{topic.intro}</p>
              <ol className="space-y-2">
                {topic.steps.map((step, i) => (
                  <li key={i} className="flex gap-3 text-[0.95rem] leading-relaxed text-slate-700">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{i + 1}</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
              {topic.tip && (
                <p className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
                  <Lightbulb size={16} className="mt-0.5 shrink-0 text-amber-500" />
                  {topic.tip}
                </p>
              )}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
