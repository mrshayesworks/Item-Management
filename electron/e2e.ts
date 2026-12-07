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
    const loginWith = async (password) => {
      setValue(await waitFor(() => document.querySelector('input[name=password]'), 'login screen'), password);
      await tap(document.querySelector('form button[type=submit]'));
    };

    await step('log in: the first start shows the default user; nothing can be read before; a wrong password is refused', async () => {
      await waitFor(() => document.querySelector('input[name=password]'), 'login screen');
      expect(document.body.textContent.includes('admin123'), 'the first start should show the default password');
      expect(document.querySelector('input[name=username]').value === 'admin', 'user name not filled in');
      let refused = '';
      try { await call('contacts.list', {}); } catch (e) { refused = e.message; }
      expect(refused, 'data must not be readable before logging in');
      await loginWith('wrong');
      await waitFor(() => document.body.textContent.includes('not correct'), 'wrong password message');
      await loginWith('admin123');
      const d = await dialogWith('Change the default password?');
      await tap(button(d, 'Keep admin123'));
      await waitFor(() => !topDialog(), 'question closed');
      const s = await call('auth.status');
      expect(s.loggedIn && s.defaultPassword && s.keepDefault, 'status after keeping the default password: ' + JSON.stringify(s));
    });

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

    await step('not enough in stock (10 L bought, 0.5 L used): Save opens the window to record what was bought; go back', async () => {
      await go('#/sales?new=1');
      const d = await dialogWith('New sale');
      await pick(field(d, 'Service'), 'Car wash');
      await waitFor(() => field(d, 'Price per car').value === '20', 'price filled in');
      await tap(button(d, 'Add material'));
      await sleep(150);
      const combos = d.querySelectorAll('input[role=combobox]');
      const matInput = combos[combos.length - 1];
      await pick(matInput, 'Car shampoo');
      await waitFor(() => d.textContent.includes('In stock: 9.5 L'), 'stock shown under the material');
      setValue(matInput.closest('.grid').querySelectorAll('input')[1], '12');
      await waitFor(() => d.textContent.includes('Not enough in stock: 9.5 L'), 'red warning while typing');
      await tap(button(d, 'Save sale'));
      const r = await dialogWith('Not enough materials in stock');
      expect(r.textContent.includes('Missing: 2.5 L') && r.textContent.includes('Add the missing 2.5 L to the last order'), 'missing quantity not shown');
      expect(r.textContent.includes('10 L → 12.5 L') && r.textContent.includes('Ben Clark'), 'change of the last order not shown');
      await tap(button(r, 'Go back'));
      await waitFor(() => topDialog() === d, 'back to the sale');
      expect((await call('sales.list', {})).total === 1, 'the sale was saved although there is not enough in stock');
      await tap(button(d, 'Cancel'));
      await tap(button(await dialogWith('Discard your changes'), 'Discard'));
      await waitFor(() => !topDialog(), 'closed');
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

    await step('change the password in Settings, log out, then only the new password works', async () => {
      await go('#/settings');
      await tap(button(document, 'Change password'));
      const d = await dialogWith('Current password');
      setValue(d.querySelector('input[name=currentPassword]'), 'admin123');
      setValue(d.querySelector('input[name=newPassword]'), 'garage77');
      setValue(d.querySelector('input[name=repeatPassword]'), 'garage78');
      await tap(button(d, 'Change password'));
      await waitFor(() => d.textContent.includes('not the same'), 'message: the two passwords differ');
      setValue(d.querySelector('input[name=repeatPassword]'), 'garage77');
      await tap(button(d, 'Change password'));
      await waitFor(() => !topDialog(), 'dialog closed');
      expect(!(await call('auth.status')).defaultPassword, 'the password is still the default one');
      await tap(Array.from(document.querySelectorAll('aside button')).find((b) => b.textContent.includes('Log out')));
      await waitFor(() => document.querySelector('input[name=password]'), 'login screen after logging out');
      expect(!document.body.textContent.includes('admin123'), 'the default password must not be shown after the first start');
      await loginWith('admin123');
      await waitFor(() => document.body.textContent.includes('not correct'), 'old password refused');
      await loginWith('garage77');
      await waitFor(() => document.querySelector('aside'), 'program open again');
      await sleep(400);
      expect(!topDialog(), 'no question about the default password any more');
    });

    await step('text size setting enlarges the whole interface', async () => {
      await go('#/settings');
      const html = document.documentElement;
      await tap(button(document, 'Extra large'));
      await waitFor(() => html.classList.contains('text-xlarge') && getComputedStyle(html).fontSize === '18px', 'larger text');
      await tap(button(document, 'Normal'));
      await waitFor(() => !html.classList.contains('text-xlarge') && getComputedStyle(html).fontSize === '15px', 'normal text');
    });

    await step('appearance: a theme color, the side menu, a color of your own (kept when a backup is restored), a font file, the largest text, then the standard look', async () => {
      await go('#/settings');
      const root = document.documentElement;
      const cssVar = (name) => getComputedStyle(root).getPropertyValue(name).trim();
      const rgb = (name) => 'rgb(' + cssVar(name).split(' ').join(', ') + ')';
      const menu = () => getComputedStyle(document.querySelector('aside')).backgroundColor;
      const standardColor = cssVar('--brand-600');
      const standardMenu = menu();
      expect(standardColor === '79 70 229', 'the standard color should be indigo: ' + standardColor);

      await tap(await waitFor(() => document.querySelector('button[role=radio][title="Teal"]'), 'color Teal'));
      await waitFor(() => cssVar('--brand-600') !== standardColor, 'teal buttons');
      expect((await call('settings.get')).themeColor === 'teal', 'teal not saved');
      const sideMenu = Array.from(document.querySelectorAll('button[role=switch]')).find((b) => b.closest('label').textContent.includes('Color the side menu too'));
      await tap(sideMenu);
      await waitFor(() => menu() !== standardMenu, 'side menu in a dark teal');
      expect(menu() === rgb('--brand-950'), 'the side menu should take the darkest theme color: ' + menu());
      // (The switch changes color in 0.15 s.)
      await waitFor(() => getComputedStyle(sideMenu).backgroundColor === rgb('--brand-600'), 'a switch that is on in the theme color');
      expect((await call('settings.get')).sideMenuColored === true, 'side menu not saved');

      // A color of one's own: shown at once, saved a moment later.
      const backup = await call('backup.create');
      const teal = cssVar('--brand-600');
      setValue(document.querySelector('input[type=color]'), '#aa3366');
      await waitFor(() => cssVar('--brand-600') !== teal, 'own color shown');
      await sleep(700);
      expect((await call('settings.get')).themeColor === '#aa3366', 'own color not saved');
      // A color chosen just before leaving the page is saved too.
      setValue(document.querySelector('input[type=color]'), '#3366aa');
      window.location.hash = '#/';
      let saved = '';
      for (let i = 0; i < 30 && saved !== '#3366aa'; i++) { await sleep(100); saved = (await call('settings.get')).themeColor; }
      expect(saved === '#3366aa', 'a color chosen just before leaving the page was not saved: ' + saved);
      await go('#/settings');
      // The backup was made in teal; the look of this computer stays after restoring it.
      expect((await call('backup.restore', { path: backup.path })).restored, 'backup not restored');
      const restored = await call('settings.get');
      expect(restored.themeColor === '#3366aa' && restored.sideMenuColored, 'the look must stay when a backup is restored: ' + JSON.stringify(restored));

      // A font file of one's own (in this mode, "Add a font file…" takes the file given by ITEM_MGMT_TEST_FONT).
      await tap(button(document, 'Add a font file'));
      await waitFor(() => document.body.textContent.includes('Font added'), 'message: font added', 10000);
      const fonts = await call('appearance.fonts');
      const font = (await call('settings.get')).font;
      expect(fonts.length === 1 && font === 'file:' + fonts[0].file, 'the font added should be in use: ' + font + ' ' + JSON.stringify(fonts));
      await waitFor(() => cssVar('--font-choice').startsWith('"Item Font'), 'the program in the font added');
      expect(getComputedStyle(document.body).fontFamily.includes('Item Font'), 'the page does not use the font: ' + getComputedStyle(document.body).fontFamily);
      expect(document.fonts.check('16px ' + cssVar('--font-choice')), 'the font added is not loaded');
      const fontRow = Array.from(document.querySelectorAll('[role=radio][aria-checked=true]')).find((b) => b.textContent.includes(fonts[0].name));
      expect(fontRow, 'the font added should be chosen in the list');
      await tap(fontRow.parentElement.querySelector('button[aria-label="Delete font"]'));
      const c = await dialogWith('Delete this font?');
      await tap(button(c, 'Delete font'));
      await waitFor(() => !topDialog() && document.body.textContent.includes('Font deleted'), 'message: font deleted');
      expect((await call('settings.get')).font === 'default' && (await call('appearance.fonts')).length === 0, 'font not deleted');
      await waitFor(() => cssVar('--font-choice').includes('Inter'), 'the standard font again');

      await tap(button(document, 'Largest'));
      await waitFor(() => root.classList.contains('text-xxlarge') && getComputedStyle(root).fontSize === '20px', 'largest text');
      await tap(button(document, 'Normal'));
      await waitFor(() => !root.classList.contains('text-xxlarge') && getComputedStyle(root).fontSize === '15px', 'normal text');

      await tap(button(document, 'Standard colors and font'));
      await waitFor(() => cssVar('--brand-600') === standardColor && menu() === standardMenu, 'the standard look again');
      const end = await call('settings.get');
      expect(end.themeColor === 'indigo' && !end.sideMenuColored && end.font === 'default', 'standard look not saved: ' + JSON.stringify(end));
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

    await step('record the missing material with the sale: added to the last order, then as a new order at another price', async () => {
      // After the restore: Car shampoo 10 L bought at $3.50 ($15.00 of $35.00 paid), 0.5 L used.
      const newSale = async (description) => {
        await go('#/sales?new=1');
        const d = await dialogWith('New sale');
        await pick(field(d, 'Service'), 'Car wash');
        await waitFor(() => field(d, 'Price per car').value === '20', 'price filled in');
        setValue(field(d, 'Description'), description);
        await tap(button(d, 'Add material'));
        await sleep(150);
        const combos = d.querySelectorAll('input[role=combobox]');
        const matInput = combos[combos.length - 1];
        await pick(matInput, 'Car shampoo');
        return { d, qty: matInput.closest('.grid').querySelectorAll('input')[1] };
      };
      const shampoo = async () => (await call('materials.list', {})).find((x) => x.name === 'Car shampoo');

      // 12 L needed, 9.5 L in stock: the missing 2.5 L are added to the last order (the default choice).
      let { d, qty } = await newSale('Big truck');
      setValue(qty, '12');
      await tap(button(d, 'Save sale'));
      let r = await dialogWith('Not enough materials in stock');
      await waitFor(() => r.textContent.includes('Already paid: $15.00. Still to pay: $28.75.'), 'what is paid and what is owed');
      await tap(button(r, 'Save the order and the sale'));
      await waitFor(() => !topDialog(), 'sale saved');
      const order = (await call('purchases.list', { search: 'Car shampoo' })).rows[0];
      expect(order.quantity === 12.5 && order.total === 4375 && order.paid === 1500 && order.status === 'partial', 'order not extended: ' + JSON.stringify(order));
      expect((await shampoo()).stockQty === 0, 'stock should be 0');

      // 3 L more with nothing in stock: a new order at $4.00, paid in full. The cost of the sale follows the new price.
      ({ d, qty } = await newSale('Bus'));
      setValue(qty, '3');
      await tap(button(d, 'Save sale'));
      r = await dialogWith('Not enough materials in stock');
      await tap(Array.from(r.querySelectorAll('label')).find((l) => l.textContent.includes('Record a new order')));
      await waitFor(() => r.textContent.includes('Order date'), 'new order fields');
      setValue(field(r, 'Price per L'), '4');
      await tap(button(r, 'Paid in full'));
      await tap(button(r, 'Save the order and the sale'));
      await waitFor(() => !topDialog(), 'sale saved with a new order');
      const orders = (await call('purchases.list', { search: 'Car shampoo' })).rows;
      expect(orders.length === 2 && orders[0].quantity === 3 && orders[0].unitCost === 400 && orders[0].status === 'paid', 'new order wrong: ' + JSON.stringify(orders[0]));
      const sale = (await call('sales.list', { search: 'Bus' })).rows[0];
      expect(sale && sale.materialCost === 1200, 'the cost should follow the new price: ' + JSON.stringify(sale));
      expect((await shampoo()).stockQty === 0, 'stock should be 0 again');
    });

    await step('several currencies with exchange rates: add RUB with its rate, buy and sell in rubles, a cost in rubles converted in a dollar sale, reports in the main currency, make rubles the main currency and back', async () => {
      const t = new Date();
      const today = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
      const month = { from: today.slice(0, 8) + '01', to: today, groupBy: 'day' };
      const usdBefore = (await call('analysis.overview', month)).totals;
      // Rubles, from the common currencies: the rate is required; it is typed the other way round (1 USD = 100 RUB).
      await go('#/settings');
      await tap(button(document, 'Add a currency'));
      const cd = await dialogWith('Add a currency');
      await tap(Array.from(cd.querySelectorAll('button')).find((b) => b.textContent.trim() === '₽ RUB'));
      await waitFor(() => cd.querySelector('input[name=code]').value === 'RUB' && cd.textContent.includes('1,234.50 ₽'), 'rubles filled in');
      await tap(button(cd, 'Add currency'));
      await waitFor(() => cd.textContent.includes('Enter the exchange rate: the value of 1 RUB in USD.'), 'the rate is required');
      setValue(cd.querySelector('input[aria-label="Value of 1 USD in RUB"]'), '100');
      await waitFor(() => cd.querySelector('input[aria-label="Value of 1 RUB in USD"]').value === '0.01', 'the other box is calculated');
      await tap(button(cd, 'Add currency'));
      await waitFor(() => !topDialog(), 'currency added');
      const currencies = await call('currencies.list');
      const usd = currencies.find((c) => c.isDefault);
      const rub = currencies.find((c) => c.code === 'RUB');
      expect(usd && usd.code === 'USD' && rub && !rub.isDefault && rub.rate === 0.01, 'currencies: ' + JSON.stringify(currencies));
      await waitFor(() => document.body.textContent.includes('1 RUB = 0.01 USD'), 'the rate in the list of currencies');

      // 10 jars of wax bought at 150 ₽ = $15: the order keeps the rate of rubles.
      await go('#/materials?new=1');
      const md = await dialogWith('Register a material');
      setValue(field(md, 'Material name'), 'Car wax');
      setValue(field(md, 'Unit'), 'jar');
      await tap(button(md, 'Register material'));
      await waitFor(() => !topDialog(), 'material registered');
      await go('#/materials?tab=orders&new=1');
      const od = await dialogWith('New material order');
      await pick(field(od, 'Material'), 'Car wax');
      setValue(field(od, 'Quantity'), '10');
      setValue(od.querySelector('select[name=currency]'), String(rub.id));
      setValue(field(od, 'Price per jar'), '150');
      await waitFor(() => od.textContent.includes('1,500.00 ₽') && od.textContent.includes('≈ $15.00'), 'order total in rubles and in dollars');
      await waitFor(() => field(od, 'Exchange rate').value === '0.01', 'the rate of rubles is filled in');
      await tap(button(od, 'Paid in full'));
      await tap(Array.from(od.querySelectorAll('button')).reverse().find((b) => /^Save/.test(b.textContent.trim())));
      await waitFor(() => !topDialog(), 'order saved');
      const order = (await call('purchases.list', { search: 'Car wax' })).rows[0];
      expect(order && order.currencyId === rub.id && order.rate === 0.01 && order.total === 150000 && order.status === 'paid', 'order in rubles wrong: ' + JSON.stringify(order));
      const wax = (await call('materials.list', {})).find((x) => x.name === 'Car wax');
      expect(wax.currencyId === rub.id && wax.currentPrice === 15000 && wax.purchasesTotal === 1500, 'the wax: price in rubles, total in dollars: ' + JSON.stringify(wax));

      // A new service with the wax as material is priced in rubles, like the wax.
      await go('#/sales?tab=services&new=1');
      const sd = await dialogWith('New service');
      setValue(field(sd, 'Service name'), 'Polish');
      setValue(field(sd, 'Sold per'), 'car');
      await tap(button(sd, 'Add material'));
      await sleep(150);
      const serviceCombos = sd.querySelectorAll('input[role=combobox]');
      await pick(serviceCombos[serviceCombos.length - 1], 'Car wax');
      await waitFor(() => sd.querySelector('select[name=currency]').value === String(rub.id), 'currency of the material chosen for the service');
      setValue(field(sd, 'Usual price'), '500');
      await waitFor(() => sd.textContent.includes('350.00 ₽'), 'estimated profit in rubles');
      await tap(button(sd, 'Add service'));
      await waitFor(() => !topDialog(), 'service saved');
      const polish = (await call('services.list', {})).find((x) => x.name === 'Polish');
      expect(polish && polish.currencyId === rub.id && polish.defaultPrice === 50000, 'service in rubles wrong: ' + JSON.stringify(polish));

      // Its sale is in rubles at the usual price and the rate of rubles; the wax costs 150 ₽.
      await go('#/sales?new=1');
      const d = await dialogWith('New sale');
      await pick(field(d, 'Service'), 'Polish');
      const currencyOf = (dialog) => dialog.querySelector('select[name=currency]').value;
      await waitFor(() => field(d, 'Price per car').value === '500' && currencyOf(d) === String(rub.id), 'price and currency of the service');
      await waitFor(() => d.textContent.includes('150.00 ₽') && d.textContent.includes('350.00 ₽') && field(d, 'Exchange rate').value === '0.01', 'cost, profit and rate');
      // In dollars the usual price is converted at the rate ($5), and comes back in rubles.
      setValue(d.querySelector('select[name=currency]'), String(usd.id));
      await waitFor(() => field(d, 'Price per car').value === '5' && !d.textContent.includes('Exchange rate'), 'price converted into dollars');
      setValue(d.querySelector('select[name=currency]'), String(rub.id));
      await waitFor(() => field(d, 'Price per car').value === '500', 'usual price back in rubles');
      setValue(field(d, 'Description'), 'Black SUV');
      await pick(field(d, 'Buyer (customer)'), 'Tom Driver');
      await tap(button(d, 'Paid in full'));
      await tap(button(d, 'Save sale'));
      await waitFor(() => !topDialog(), 'sale in rubles saved');
      const s = (await call('sales.list', { search: 'Black SUV' })).rows[0];
      expect(s && s.currencyId === rub.id && s.rate === 0.01 && s.total === 50000 && s.materialCost === 15000 && s.profit === 35000 && s.paid === 50000,
        'sale in rubles wrong: ' + JSON.stringify(s));

      // A sale in dollars with the wax bought in rubles: its cost is converted (150 ₽ = $1.50).
      await go('#/sales?new=1');
      const d2 = await dialogWith('New sale');
      await pick(field(d2, 'Service'), 'Car wash');
      await waitFor(() => field(d2, 'Price per car').value === '20' && currencyOf(d2) === String(usd.id), 'price in dollars');
      setValue(field(d2, 'Description'), 'Waxed van');
      await tap(button(d2, 'Add material'));
      await sleep(150);
      const combos = d2.querySelectorAll('input[role=combobox]');
      await pick(combos[combos.length - 1], 'Car wax');
      await waitFor(() => d2.textContent.includes('≈ $1.50') && d2.textContent.includes('converted into the currency of the sale'), 'cost in rubles converted');
      await tap(button(d2, 'Paid in full'));
      await tap(button(d2, 'Save sale'));
      await waitFor(() => !topDialog(), 'sale in dollars saved');
      const v = (await call('sales.list', { search: 'Waxed van' })).rows[0];
      expect(v && v.currencyId === usd.id && v.total === 2000 && v.materialCost === 150 && v.profit === 1850, 'sale in dollars with a cost in rubles wrong: ' + JSON.stringify(v));

      // Reports are in the main currency: the ruble sale counts $5 and its wax $1.50.
      const ua = await call('analysis.overview', month);
      expect(ua.totals.revenue === usdBefore.revenue + 2500 && ua.totals.materialCost === usdBefore.materialCost + 300,
        'analysis in dollars: ' + JSON.stringify(ua.totals) + ' before: ' + JSON.stringify(usdBefore));
      await go('#/analysis');
      await waitFor(() => document.body.textContent.includes('Amounts in USD, the main currency.'), 'note about the main currency');
      expect(!Array.from(document.querySelectorAll('[role=tab]')).some((b) => b.textContent.includes('RUB')), 'no currency buttons any more');
      await go('#/sales');
      const listed = await waitFor(() => Array.from(document.querySelectorAll('tbody tr')).find((r) => r.textContent.includes('Black SUV')), 'the ruble sale in the list');
      expect(listed.textContent.includes('500.00 ₽') && listed.textContent.includes('≈ $5.00'), 'the list shows both amounts: ' + listed.textContent);

      // Rubles become the main currency (1 USD = 100 RUB): the same business, counted in rubles. Then back.
      const makeMain = async (code, main, rate) => {
        await go('#/settings');
        const row = await waitFor(() => Array.from(document.querySelectorAll('li')).find((li) => li.textContent.includes(code) && li.textContent.includes('Make main')), code + ' in the list');
        await tap(button(row, 'Make main'));
        const cf = await dialogWith('Make ' + code + ' the main currency?');
        expect(cf.textContent.includes('1 ' + main + ' = ' + rate + ' ' + code), 'the confirmation shows the rate: ' + cf.textContent);
        await tap(button(cf, 'Make main currency'));
        await waitFor(() => !topDialog(), 'main currency changed');
      };
      await makeMain('RUB', 'USD', '100');
      const inRub = await call('currencies.list');
      expect(inRub[0].code === 'RUB' && inRub[0].rate === 1 && Math.abs(inRub.find((c) => c.code === 'USD').rate - 100) < 1e-9, 'rates after the change: ' + JSON.stringify(inRub));
      const ra = await call('analysis.overview', month);
      expect(ra.totals.revenue === ua.totals.revenue * 100 && ra.totals.materialCost === ua.totals.materialCost * 100, 'analysis in rubles: ' + JSON.stringify(ra.totals));
      await makeMain('USD', 'RUB', '0.01');
      const back = await call('currencies.list');
      expect(back[0].code === 'USD' && Math.abs(back.find((c) => c.code === 'RUB').rate - 0.01) < 1e-12, 'rates back: ' + JSON.stringify(back));
      expect((await call('analysis.overview', month)).totals.revenue === ua.totals.revenue, 'analysis back in dollars');
    });

    await step('four payment methods: cash, bank transfer, phone payment, bill / invoice', async () => {
      await go('#/sales?new=1');
      const d = await dialogWith('New sale');
      await pick(field(d, 'Service'), 'Car wash');
      const labels = await waitFor(() => {
        const found = ['Cash', 'Bank transfer', 'Phone payment', 'Bill / Invoice'].filter((x) => Array.from(d.querySelectorAll('button')).some((b) => b.textContent.trim() === x));
        return found.length === 4 ? found : null;
      }, 'the four payment methods');
      expect(labels.length === 4 && !/\b(Card|Cheque|Mobile payment)\b/.test(d.textContent), 'payment methods: ' + d.textContent.slice(0, 400));
      await tap(button(d, 'Cancel'));
      const discard = topDialog();
      if (discard && discard.textContent.includes('Discard your changes')) await tap(button(discard, 'Discard'));
      await waitFor(() => !topDialog(), 'sale closed');
    });

    await step('receipt of a sale: business phone and address from Settings, no costs, saved as a PDF file, the page leaves the printing mode', async () => {
      // The phone and address of the business (Settings → Business) are printed at the top of receipts.
      await go('#/settings');
      setValue(field(document, 'Phone'), '555-0100');
      setValue(field(document, 'Address'), '1 Main Road, Springfield');
      await tap(Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Save'));
      await waitFor(() => document.body.textContent.includes('Settings saved'), 'business details saved');
      const settings = await call('settings.get');
      expect(settings.businessPhone === '555-0100' && settings.businessAddress === '1 Main Road, Springfield', 'business details: ' + JSON.stringify(settings));
      await go('#/sales');
      const row = await waitFor(() => Array.from(document.querySelectorAll('tbody tr.row-link')).find((r) => r.textContent.includes('Black SUV')), 'sale in the list');
      expect(row.textContent.includes('500.00 ₽'), 'the list should show the sale in rubles: ' + row.textContent);
      await tap(row);
      const drawer = await dialogWith('Payment history');
      await tap(button(drawer, 'Receipt (print or PDF)'));
      const rd = await dialogWith('Save the receipt as a PDF file');
      await waitFor(
        () => ['Test Garage', '555-0100', '1 Main Road, Springfield', 'Polish', 'Black SUV', '500.00 ₽', 'Tom Driver', 'Thank you!'].every((x) => rd.textContent.includes(x)),
        'receipt preview',
      );
      expect(!rd.textContent.includes('Profit') && !rd.textContent.includes('150.00 ₽'), 'costs and profit must not be on the receipt');
      const printed = document.getElementById('print-root');
      expect(printed && printed.textContent.includes('Black SUV') && getComputedStyle(printed).display === 'none', 'the copy to print must be hidden on the screen');
      await tap(button(rd, 'Save as PDF'));
      await waitFor(() => rd.textContent.includes('Receipt saved as PDF'), 'receipt saved', 15000);
      expect(!document.documentElement.classList.contains('printing'), 'the page must leave the printing mode');
      await tap(button(rd, 'Close'));
      await waitFor(() => topDialog() === drawer, 'back to the sale');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await waitFor(() => !topDialog(), 'details closed');
      expect(!document.getElementById('print-root') || !document.getElementById('print-root').textContent, 'the receipt to print is removed when closed');
    });

    await step('restaurant food cost by count period: food bought after the last count waits for the next count; the column "Used" of the count form', async () => {
      const day = (offset) => {
        const t = new Date();
        t.setDate(t.getDate() + offset);
        return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
      };
      const cafe = (await call('services.list', {})).find((s) => s.name === 'Garage café').id;
      const flour = (await call('materials.create', { name: 'Flour', unit: 'kg', defaultServiceId: cafe })).id;
      const order = (date, kg) => call('purchases.create', { materialId: flour, serviceId: cafe, orderDate: date, quantity: kg, unitCost: 200, paymentMethod: 'cash', amountPaid: kg * 200 });
      await order(day(-2), 10);
      await call('sales.create', { serviceId: cafe, saleDate: day(-1), quantity: 1, unitPrice: 10000, paymentMethod: 'cash', amountPaid: 10000 });
      // 4 kg left of the 10 kg bought: 12.00 of food used for 100.00 of sales (12 %).
      await call('stock.create', { serviceId: cafe, countDate: day(-1), lines: [{ materialId: flour, quantity: 4 }] });
      await order(day(0), 10);
      // 12.00 up to the count, and today's sale of 125.50 at 12 % (an estimate); the 20.00 bought today is not a cost yet.
      const r = await call('analysis.restaurant', { serviceId: cafe, from: day(-2), to: day(0), groupBy: 'day' });
      expect(r.costMethod === 'estimate' && r.cogs === 1200 + 1506 && r.purchases === 4000, 'food cost: ' + JSON.stringify({ method: r.costMethod, cogs: r.cogs, purchases: r.purchases }));
      expect(r.countPeriods.length === 1 && r.countPeriods[0].used === 1200, 'count period: ' + JSON.stringify(r.countPeriods));
      expect(r.uncounted.length === 1 && r.uncounted[0].orders === 2000 && r.uncounted[0].sales === 12550, 'after the count: ' + JSON.stringify(r.uncounted));
      await go('#/analysis?tab=restaurant');
      await waitFor(() => document.body.textContent.includes('How the food cost was calculated') && document.body.textContent.includes('is not a cost yet'), 'the food bought after the count explained');

      // The count form: last count 4 kg + bought since 10 kg − counted now = used.
      await go('#/materials?tab=stock&new=1');
      const d = await dialogWith('Count your stock');
      const input = await waitFor(() => d.querySelector('input[aria-label="Counted quantity of Flour"]'), 'the line of the flour');
      const row = input.closest('tr');
      setValue(input, '11');
      await waitFor(() => row.textContent.includes('3 kg') && !row.textContent.includes('Order missing?'), 'used: 4 + 10 − 11 = 3 kg');
      setValue(input, '15');
      await waitFor(() => row.textContent.includes('Order missing?'), 'more than the last count and the orders: an order may be missing');
      setValue(input, '');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await waitFor(() => !topDialog(), 'count form closed');
    });
  } catch (e) {
    // the failing step is already in the log
  }
  return log;
})()
`;

export async function runE2E(win: BrowserWindow, outDir: string): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  // "Add a font file…" opens no dialog in this mode: it takes ITEM_MGMT_TEST_FONT, by default the Inter font of the program.
  if (!process.env.ITEM_MGMT_TEST_FONT) {
    const inter = path.join(app.getAppPath(), 'node_modules', '@fontsource-variable', 'inter', 'files', 'inter-latin-wght-normal.woff2');
    if (fs.existsSync(inter)) process.env.ITEM_MGMT_TEST_FONT = inter;
  }
  const consoleLines: string[] = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) consoleLines.push(`[error] ${message}`);
  });
  // Receipts are saved as PDF in the output folder (no dialog in this mode): start without old ones.
  const isReceipt = (name: string) => /^Receipt .*\.pdf$/.test(name);
  for (const name of fs.readdirSync(outDir)) if (isReceipt(name)) fs.rmSync(path.join(outDir, name));
  await new Promise<void>((resolve) => win.webContents.once('did-finish-load', () => resolve()));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  let lines: string[];
  try {
    lines = (await win.webContents.executeJavaScript(SCRIPT, true)) as string[];
  } catch (err) {
    lines = [`FAIL  script error: ${(err as Error).message}`];
  }
  if (lines.some((l) => l.startsWith('PASS  receipt of a sale'))) {
    const receipt = fs.readdirSync(outDir).find(isReceipt);
    const bytes = receipt ? fs.readFileSync(path.join(outDir, receipt)) : null;
    lines.push(
      bytes && bytes.subarray(0, 5).toString('latin1') === '%PDF-' && bytes.length > 2000
        ? `PASS  the receipt is a PDF file: ${receipt} (${Math.round(bytes.length / 1024)} KB)`
        : `FAIL  the receipt PDF file was not written in ${outDir}`,
    );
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
