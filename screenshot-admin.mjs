import puppeteer from 'puppeteer';
import { existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dir = join(__dirname, 'temporary screenshots');
if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: 'C:/Users/marku/.cache/puppeteer/chrome/win64-147.0.7727.57/chrome-win64/chrome.exe',
  headless: true, args: ['--no-sandbox'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });

// Log in
await page.goto('http://localhost:3001/admin.html', { waitUntil: 'networkidle2' });
await page.type('#login-password', 'homebase2026');
await page.click('#login-btn');
await page.waitForFunction(() => document.getElementById('app').style.display !== 'none', { timeout: 6000 });
await new Promise(r => setTimeout(r, 1200));
await page.screenshot({ path: join(dir, 'screenshot-5-admin-dashboard.png') });
console.log('Dashboard saved');

// Open edit modal on first product
const editBtns = await page.$$('.btn-edit-sm');
if (editBtns.length) {
  await editBtns[0].click();
  await new Promise(r => setTimeout(r, 500));
  await page.screenshot({ path: join(dir, 'screenshot-6-admin-edit-modal.png') });
  console.log('Edit modal saved');
}

// Chairs page (dynamic)
await page.goto('http://localhost:3001/chairs.html', { waitUntil: 'networkidle2' });
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: join(dir, 'screenshot-7-chairs-dynamic.png') });
console.log('Chairs page saved');

await browser.close();
