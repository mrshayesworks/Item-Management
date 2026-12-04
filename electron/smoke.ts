import { app, type BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';

/**
 * Developer self-check (only runs when ITEM_MGMT_SMOKE_DIR is set): opens every screen,
 * saves a screenshot of each and records console errors, then quits.
 */
const ROUTES: [string, string][] = [
  ['01-dashboard', '/'],
  ['02-sales', '/sales'],
  ['03-sale-new', '/sales?new=1'],
  ['04-services', '/sales?tab=services'],
  ['05-service-new', '/sales?tab=services&new=1'],
  ['06-materials', '/materials'],
  ['07-material-new', '/materials?new=1'],
  ['08-orders', '/materials?tab=orders'],
  ['09-order-new', '/materials?tab=orders&new=1'],
  ['10-stock', '/materials?tab=stock'],
  ['11-contacts', '/contacts'],
  ['12-contact-new', '/contacts?new=1'],
  ['13-transactions', '/transactions'],
  ['14-bills', '/transactions?tab=bills'],
  ['15-analysis', '/analysis'],
  ['16-analysis-services', '/analysis?tab=services'],
  ['17-analysis-restaurant', '/analysis?tab=restaurant'],
  ['18-settings', '/settings'],
  ['19-material-detail', '/materials/1'],
  ['20-contact-detail', '/contacts/1'],
  ['21-service-detail', '/services/2'],
  ['22-help', '/help'],
];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runSmokeTest(win: BrowserWindow, outDir: string): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  const logs: string[] = [];
  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    if (level >= 1) logs.push(`[${level === 1 ? 'warn' : level === 2 ? 'error' : 'info'}] ${message} (${sourceId}:${line})`);
  });
  win.webContents.on('render-process-gone', (_e, details) => logs.push(`[crash] ${details.reason}`));
  await new Promise<void>((resolve) => win.webContents.once('did-finish-load', () => resolve()));
  await wait(2500);
  const page = await win.webContents.executeJavaScript('`${innerWidth}x${innerHeight}`');
  logs.push(`[info] window ${win.getSize().join('x')}, page ${page}`);
  // The login screen, then log in like a user and keep the default password (the program asks about it).
  fs.writeFileSync(path.join(outDir, '00-login.png'), (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(`(() => {
    const set = (el, v) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set(document.querySelector('input[name=username]'), 'admin');
    set(document.querySelector('input[name=password]'), 'admin123');
    document.querySelector('form button[type=submit]').click();
  })(); void 0;`);
  await wait(1800);
  fs.writeFileSync(path.join(outDir, '00-password.png'), (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript("document.querySelector('[data-action=keep-default-password]')?.click(); void 0;");
  await wait(800);
  const only = process.env.ITEM_MGMT_SMOKE_ONLY;
  for (const [name, route] of ROUTES) {
    if (only && !name.includes(only)) continue;
    await win.webContents.executeJavaScript(`window.location.hash = ${JSON.stringify(`#${route}`)}; void 0;`);
    await wait(1600);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, `${name}.png`), image.toPNG());
    // Tables wider than their box (they would need sideways scrolling), also below the visible part of the page.
    const wide: string[] = await win.webContents.executeJavaScript(`
      Array.from(document.querySelectorAll('.overflow-x-auto'))
        .filter((box) => box.querySelector('table') && box.scrollWidth > box.clientWidth + 1)
        .map((box) => {
          const card = box.parentElement && box.parentElement.closest('div[class*="rounded"]');
          const title = card && card.querySelector('h2, h3');
          return (title ? title.textContent.trim() + ': ' : '') + box.scrollWidth + ' > ' + box.clientWidth + ' px';
        })`);
    for (const w of wide) logs.push(`[layout] ${name} table too wide: ${w}`);
    // Close any open dialog before the next screen.
    await win.webContents.executeJavaScript(
      "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); void 0;",
    );
    await wait(300);
  }
  fs.writeFileSync(path.join(outDir, 'console.log'), logs.join('\n') || '(no warnings or errors)');
  app.quit();
}
