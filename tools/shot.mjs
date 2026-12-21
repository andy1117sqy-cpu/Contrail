// Headless Edge screenshots of the showcase (RTX via --force_high_performance_gpu).
// node tools/shot.mjs <out.png> <query> [waitSec] [js-before-shot] [w] [h]
// playwright-core is borrowed from the Panzerfront tools folder (no install needed here).
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/Lenovo/Desktop/Claude Code Output/Panzer/tools/package.json');
const { chromium } = require('playwright-core');

const [, , out, query = '', wait = '3', js = '', w = '1600', h = '900'] = process.argv;
const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
});
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
page.on('console', m => { if (m.type() !== 'log' || /error|warn/i.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(`http://127.0.0.1:5210/showcase.html?${query}`);
try { await page.waitForFunction('window.__ready === true', null, { timeout: 90000, polling: 250 }); }
catch { logs.push('[timeout] __ready never set'); }
if (js) { try { await page.evaluate(js); } catch (e) { logs.push('[eval] ' + e.message); } }
await page.waitForTimeout(+wait * 1000);
await page.screenshot({ path: out });
const rep = await page.evaluate(() => window.__report ? window.__report() : null).catch(() => null);
console.log(logs.slice(-30).join('\n'));
console.log('REPORT', JSON.stringify(rep));
await browser.close();
