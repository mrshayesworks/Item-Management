import { app, type BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';

/**
 * Developer end-to-end test (only runs when ITEM_MGMT_E2E=1 and ITEM_MGMT_SMOKE_DIR are set, with an
 * empty data folder). It drives the real screens like a user: types, clicks, picks from lists, and
 * checks the saved data through the same API the screens use.
 */
const SCRIPT = String.raw`
(async () => {
  const log = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, what, timeout) => {
    const t0 = Date.now();
    for (;;) {
      let v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() - t0 > (timeout || 6000)) throw new Error('timeout waiting for ' + what);
      await sleep(50);
    }
  };
  const dialogs = () => Array.from(document.querySelectorAll('[role=dialog]'));
  const topDialog = () => { const d = dialogs(); return d.length ? d[d.length - 1] : null; };
  const dialogWith = (text) => waitFor(() => { const d = topDialog(); return d && d.textContent.includes(text) ? d : null; }, 'dialog "' + text + '"');
  const setValue = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  };
  const field = (root, label) => {
    const lab = Array.from(root.querySelectorAll('label')).find((l) => l.textContent.replace('*', '').trim().startsWith(label));
    if (!lab) throw new Error('no field "' + label + '"');
    return lab.closest('div').parentElement.querySelector('input, textarea, select');
  };
  const button = (root, text) => {
    const b = Array.from(root.querySelectorAll('button')).find((x) => x.textContent.trim().includes(text));
    if (!b) throw new Error('no button "' + text + '"');
    return b;
  };
  const tap = async (el) => { el.click(); await sleep(200); };
  const option = (text) => waitFor(() => Array.from(document.querySelectorAll('[role=option]')).find((o) => o.textContent.includes(text)), 'option "' + text + '"');
  const pick = async (input, text, typed) => {
    input.focus();
    input.click();
    if (typed !== undefined) setValue(input, typed);
    await tap(await option(text));
    await sleep(150);
  };
  const call = async (method, arg) => {
    const r = await window.itemApi.call(method, arg);
    if (!r.ok) throw new Error(r.error.message);
    return r.data;
  };
  const go = async (hash) => { window.location.hash = hash; await sleep(700); };
  const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
  const step = async (name, fn) => {
    try { await fn(); log.push('PASS  ' + name); }
    catch (e) {
      const d = topDialog();
      log.push('FAIL  ' + name + ': ' + e.message);
      if (d) log.push('      dialog text: ' + d.textContent.replace(/\s+/g, ' ').slice(0, 1200));
      throw e;
    }
  };

  try {
    await step('first start: welcome screen, start empty', async () => {
      await waitFor(() => document.body.textContent.includes('Welcome to Item Management'), 'welcome screen');
      setValue(field(document, 'Business name'), 'Test Garage');
      await tap(button(document, 'Start'));
      await waitFor(() => document.body.textContent.includes('Getting started'), 'dashboard');
      const s = await call('settings.get');
      expect(s.businessName === 'Test Garage' && s.onboarded, 'settings not saved: ' + JSON.stringify(s));
    });

    await step('create a normal service', async () => {
      await go('#/sales?tab=services&new=1');
      const d = await dialogWith('New service');
      setValue(field(d, 'Service name'), 'Car wash');
      setValue(field(d, 'Usual price'), '20');
      setValue(field(d, 'Sold per'), 'car');
      await tap(button(d, 'Add service'));
      await waitFor(() => !topDialog(), 'dialog closed');
      const list = await call('services.list', {});
      expect(list.length === 1 && list[0].defaultPrice === 2000 && list[0].type === 'normal', 'service not saved: ' + JSON.stringify(list));
    });

    await step('duplicate service name is refused, then discard', async () => {
      await go('#/sales?tab=services&new=1');
      const d = await dialogWith('New service');
      setValue(field(d, 'Service name'), '  car WASH ');
      await tap(button(d, 'Add service'));
      await waitFor(() => d.textContent.includes('already registered'), 'duplicate message');
      await tap(button(d, 'Cancel'));
      const c = await dialogWith('Discard your changes');
      await tap(button(c, 'Discard'));
      await waitFor(() => !topDialog(), 'dialogs closed');
      expect((await call('services.list', {})).length === 1, 'duplicate was saved');
    });

    await step('register a material with its first order; seller required for pay later; add seller with company on the spot', async () => {
      await go('#/materials?new=1');
      const d = await dialogWith('Register a material');
      setValue(field(d, 'Material name'), 'Car shampoo');
      setValue(field(d, 'Unit'), 'L');
      await tap(d.querySelector('button[role=switch]'));
      await waitFor(() => d.textContent.includes('Order total'), 'order section');
      setValue(field(d, 'Quantity'), '10');
      setValue(field(d, 'Price per L'), '3.5');
      await tap(button(d, 'Pay later'));
      await tap(button(d, 'Register and save order'));
      await waitFor(() => d.textContent.includes('Choose the seller'), 'seller required message');
      const seller = field(d, 'Usual seller');
      seller.focus();
      setValue(seller, 'Ben Clark');
      await tap(await option('as a new seller'));
      const cd = await dialogWith('New contact');
      expect(field(cd, 'Name').value === 'Ben Clark', 'name not prefilled');
      expect(!Array.from(cd.querySelectorAll('label')).some((l) => /mail/i.test(l.textContent)), 'the contact form must not ask for an email');
      setValue(field(cd, 'Company'), 'Clean Supply Co');
      setValue(field(cd, 'Phone'), '555-0777');
      await tap(button(cd, 'Add contact'));
      await waitFor(() => topDialog() === d, 'back to material form');
      await waitFor(() => (field(d, 'Usual seller').value || '').includes('Ben Clark'), 'seller selected');
      await tap(button(d, 'Register and save order'));
      await waitFor(() => !topDialog(), 'dialog closed');
      const m = (await call('materials.list', {}))[0];
      expect(m && m.name === 'Car shampoo' && m.purchasesTotal === 3500 && m.unpaidTotal === 3500 && m.supplierName === 'Ben Clark' && m.supplierCompany === 'Clean Supply Co' && m.currentPrice === 350,
        'material/order not saved correctly: ' + JSON.stringify(m));
      // The list of orders shows the seller with the company and the phone number.
      await go('#/materials?tab=orders');
      await waitFor(() => {
        const row = Array.from(document.querySelectorAll('tbody tr')).find((r) => r.textContent.includes('Car shampoo'));
        return row && row.textContent.includes('Ben Clark') && row.textContent.includes('Clean Supply Co') && row.textContent.includes('555-0777');
      }, 'seller name, company and phone in the orders list');
    });

    await step('duplicate material name is refused', async () => {
      await go('#/materials?new=1');
      const d = await dialogWith('Register a material');
      setValue(field(d, 'Material name'), 'CAR  shampoo');
      setValue(field(d, 'Unit'), 'L');
      await tap(button(d, 'Register material'));
      await waitFor(() => d.textContent.includes('already registered'), 'duplicate message');
      await tap(button(d, 'Cancel'));
      await tap(button(await dialogWith('Discard your changes'), 'Discard'));
      await waitFor(() => !topDialog(), 'closed');
      expect((await call('materials.list', {})).length === 1, 'duplicate material saved');
    });

    await step('sale of a normal service with materials; buyer required when paying later; add buyer on the spot', async () => {
      await go('#/sales?new=1');
      const d = await dialogWith('New sale');
      await pick(field(d, 'Service'), 'Car wash');
      await waitFor(() => field(d, 'Price per car').value === '20', 'price filled in');
      setValue(field(d, 'Quantity'), '2');
      await tap(button(d, 'Add material'));
      await sleep(150);
      const combos = d.querySelectorAll('input[role=combobox]');
      const matInput = combos[combos.length - 1];
      await pick(matInput, 'Car shampoo');
      const line = matInput.closest('.grid');
      setValue(line.querySelectorAll('input')[1], '0.5');
      await waitFor(() => d.textContent.includes('$1.75'), 'material cost shown');
      await tap(button(d, 'Will pay later'));
      await tap(button(d, 'Save sale'));
      await waitFor(() => d.textContent.includes('Choose the buyer'), 'buyer required message');
      const buyer = field(d, 'Buyer (customer)');
      buyer.focus();
      setValue(buyer, 'Tom Driver');
      await tap(await option('as a new buyer'));
      const cd = await dialogWith('New contact');
      await tap(button(cd, 'Add contact'));
      await waitFor(() => topDialog() === d, 'back to sale form');
      await waitFor(() => (field(d, 'Buyer (customer)').value || '').includes('Tom Driver'), 'buyer selected');
      await tap(button(d, 'Save sale'));
      await waitFor(() => !topDialog(), 'dialog closed');
      const s = (await call('sales.list', {})).rows[0];
      expect(s && s.total === 4000 && s.materialCost === 175 && s.profit === 3825 && s.status === 'unpaid' && s.buyerName === 'Tom Driver',
        'sale not saved correctly: ' + JSON.stringify(s));
    });

    await step('receive the payment from Transactions → Unpaid bills', async () => {
      await go('#/transactions?tab=bills');
      const btn = await waitFor(() => Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Receive'), 'Receive button');
      await tap(btn);
      const d = await dialogWith('Receive a payment');
      await waitFor(() => field(d, 'Amount').value === '40', 'amount filled in');
      await tap(button(d, 'Save payment'));
      await waitFor(() => !topDialog(), 'dialog closed');
      const s = (await call('sales.list', {})).rows[0];
      expect(s.status === 'paid' && s.paid === 4000, 'payment not recorded: ' + JSON.stringify(s));
    });

    await step('pay the seller from the order details (partial payment)', async () => {
      await go('#/materials?tab=orders');
      const row = await waitFor(() => Array.from(document.querySelectorAll('tr.row-link')).find((r) => r.textContent.includes('Car shampoo')), 'order row');
      await tap(row);
      const drawer = await dialogWith('Payment history');
      await tap(button(drawer, 'Pay now'));
      const d = await dialogWith('Pay a bill');
      setValue(field(d, 'Amount'), '15');
      await tap(button(d, 'Save payment'));
      await waitFor(() => topDialog() === drawer, 'back to details');
      await waitFor(() => drawer.textContent.includes('Partly paid'), 'status updated in details');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await waitFor(() => !topDialog(), 'details closed');
      const p = (await call('purchases.list', {})).rows[0];
      expect(p.paid === 1500 && p.balance === 2000 && p.status === 'partial', 'partial payment wrong: ' + JSON.stringify(p));
    });

    await step('restaurant service and a sale without buyer or materials', async () => {
      await go('#/sales?tab=services&new=1');
      const d = await dialogWith('New service');
      await tap(Array.from(d.querySelectorAll('label')).find((l) => l.textContent.includes('Restaurant / food service')));
      setValue(field(d, 'Service name'), 'Garage café');
      await tap(button(d, 'Add service'));
      await waitFor(() => !topDialog(), 'service saved');
      await go('#/sales?new=1');
      const sd = await dialogWith('New sale');
      await pick(field(sd, 'Service'), 'Garage café');
      await waitFor(() => sd.textContent.includes('Restaurant sale'), 'restaurant mode');
      expect(!sd.textContent.includes('Buyer (customer)') && !sd.textContent.includes('Materials used'), 'buyer/materials should be hidden for restaurants');
      setValue(field(sd, 'What was sold'), 'Daily sales (cash)');
      setValue(field(sd, 'Amount'), '125.50');
      await tap(button(sd, 'Save sale'));
      await waitFor(() => !topDialog(), 'sale saved');
      const s = (await call('sales.list', { serviceType: 'restaurant' })).rows[0];
      expect(s && s.total === 12550 && s.buyerId === null && s.status === 'paid', 'restaurant sale wrong: ' + JSON.stringify(s));
    });

    await step('other expense linked to a service', async () => {
      await go('#/transactions');
      await tap(button(document, 'Other income / expense'));
      const d = await dialogWith('Other income or expense');
      setValue(field(d, 'Amount'), '30');
      setValue(field(d, 'Category'), 'Electricity, water & gas');
      setValue(field(d, 'For which service?'), String((await call('services.list', {})).find((s) => s.name === 'Garage café').id));
      await tap(button(d, 'Save'));
      await waitFor(() => !topDialog(), 'saved');
      const l = await call('payments.list', { kind: 'other' });
      expect(l.total === 1 && l.rows[0].amount === 3000 && l.rows[0].serviceName === 'Garage café', 'expense wrong: ' + JSON.stringify(l.rows[0]));
    });

    await step('analysis totals match what was entered', async () => {
      const t = new Date();
      const today = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
      const a = await call('analysis.overview', { from: today.slice(0, 8) + '01', to: today, groupBy: 'day' });
      expect(a.totals.revenue === 16550, 'revenue ' + a.totals.revenue);
      expect(a.totals.materialCost === 175, 'material cost ' + a.totals.materialCost);
      expect(a.totals.otherExpenses === 3000 && a.totals.netProfit === 16550 - 175 - 3000, 'net profit ' + a.totals.netProfit);
      await go('#/analysis?tab=services');
      await waitFor(() => document.body.textContent.includes('Profit by service'), 'analysis screen');
    });

    await step('other expenses: open the list from Analysis, then delete the expense', async () => {
      await go('#/analysis');
      const link = await waitFor(
        () => Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Other expenses'),
        'clickable "Other expenses" in the profit and loss',
      );
      await tap(link);
      await waitFor(() => window.location.hash.startsWith('#/transactions'), 'transactions page');
      const row = await waitFor(
        () => Array.from(document.querySelectorAll('tbody tr.row-link')).find((r) => r.textContent.includes('Electricity, water & gas')),
        'expense in the filtered list',
      );
      const values = Array.from(document.querySelectorAll('select')).map((s) => s.value);
      expect(values.includes('other') && values.includes('out'), 'list not filtered to other expenses: ' + values.join(','));
      await tap(row);
      const d = await dialogWith('Edit income / expense');
      await tap(button(d, 'Delete'));
      const c = await dialogWith('Delete this payment?');
      await tap(button(c, 'Delete payment'));
      await waitFor(() => !topDialog(), 'dialogs closed');
      expect((await call('payments.list', { kind: 'other' })).total === 0, 'expense not deleted');
    });

    await step('back up, erase everything, then restore the backup', async () => {
      const b = await call('backup.create');
      await call('data.reset', { confirm: 'DELETE' });
      expect((await call('app.info')).isEmpty, 'data was not erased');
      const r = await call('backup.restore', { path: b.path });
      expect(r.restored, 'backup not restored');
      expect((await call('sales.list', {})).total === 2, 'sales did not come back');
      expect((await call('settings.get')).businessName === 'Test Garage', 'settings did not come back');
      expect((await call('backup.list')).some((x) => x.kind === 'safety'), 'no safety copy was made');
      let refused = false;
      try { await call('data.reset', { confirm: 'delete' }); } catch (e) { refused = true; }
      expect(refused && (await call('sales.list', {})).total === 2, 'erase without exact confirmation must be refused');
    });

    await step('text size setting enlarges the whole interface', async () => {
      await go('#/settings');
      await tap(button(document, 'Extra large'));
      await waitFor(() => document.documentElement.classList.contains('text-xlarge'), 'larger text');
      await tap(button(document, 'Normal'));
      await waitFor(() => !document.documentElement.classList.contains('text-xlarge'), 'normal text');
    });

    await step('switch the language in Settings (screen and messages), then back to English', async () => {
      const errorOf = async () => { try { await call('contacts.create', { name: '' }); } catch (e) { return e.message; } throw new Error('empty name was accepted'); };
      const englishError = await errorOf();
      const installed = (await call('i18n.get')).languages.filter((l) => l.code !== 'en' && l.translated > 0);
      const other = installed.find((l) => l.code === 'ru') || installed[0];
      expect(other, 'no translated language is installed');
      await go('#/settings');
      const languageButton = (name) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes(name));
      await tap(await waitFor(() => languageButton(other.name), 'button ' + other.name));
      await waitFor(() => document.documentElement.lang === other.code, 'html lang ' + other.code);
      const payload = await call('i18n.get');
      expect(payload.language === other.code, 'language not saved: ' + payload.language);
      const reload = payload.messages['Reload language files'];
      expect(reload && reload !== 'Reload language files', 'no translation for "Reload language files"');
      await waitFor(() => document.body.textContent.includes(reload) && !document.body.textContent.includes('Reload language files'), 'translated settings screen');
      const translatedError = await errorOf();
      expect(translatedError !== englishError, 'message of the program not translated: ' + translatedError);
      await tap(await waitFor(() => languageButton('English'), 'button English'));
      await waitFor(() => document.documentElement.lang === 'en' && document.body.textContent.includes('Reload language files'), 'English screen');
      expect((await errorOf()) === englishError, 'messages did not switch back to English');
    });
  } catch (e) {
    // the failing step is already in the log
  }
  return log;
})()
`;

export async function runE2E(win: BrowserWindow, outDir: string): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  const consoleLines: string[] = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) consoleLines.push(`[error] ${message}`);
  });
  await new Promise<void>((resolve) => win.webContents.once('did-finish-load', () => resolve()));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  let lines: string[];
  try {
    lines = (await win.webContents.executeJavaScript(SCRIPT, true)) as string[];
  } catch (err) {
    lines = [`FAIL  script error: ${(err as Error).message}`];
  }
  for (const [name, hash] of [
    ['e2e-dashboard', '#/'],
    ['e2e-sales', '#/sales'],
  ] as const) {
    await win.webContents.executeJavaScript(`window.location.hash = ${JSON.stringify(hash)}; void 0;`);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    fs.writeFileSync(path.join(outDir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
  }
  const failed = lines.filter((l) => l.startsWith('FAIL')).length;
  const summary = `${lines.length - failed} passed, ${failed} failed`;
  fs.writeFileSync(path.join(outDir, 'e2e.log'), [...lines, '', summary, '', ...consoleLines].join('\n'));
  app.exit(failed ? 1 : 0);
}
