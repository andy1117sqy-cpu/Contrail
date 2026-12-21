// Headless Edge game test: node tools/play.mjs <out.png|-> "<query>" "<async js returning a value>" [w] [h]
// The page is game.html; the JS runs after __ready (use window.__game.run(sec, bot) to fly scripted pilots).
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/Lenovo/Desktop/Claude Code Output/Panzer/tools/package.json');
const { chromium } = require('playwright-core');

const [, , out, query = '', js = 'null', w = '1600', h = '900'] = process.argv;
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
page.on('console', m => { if (/error|warn/i.test(m.type()) && !/X4122|THREE.Clock/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(`${process.env.CONTRAIL_URL || 'http://127.0.0.1:5210'}/game.html?${query}`);
try { await page.waitForFunction('window.__ready === true', null, { timeout: 120000, polling: 250 }); } catch { logs.push('[timeout] no __ready'); }
let result = null;
try { result = await page.evaluate(`(async () => { ${js} })()`); } catch (e) { logs.push('[eval] ' + e.message); }
await page.waitForTimeout(700);
if (out !== '-') await page.screenshot({ path: out });
console.log(logs.slice(-20).join('\n'));
console.log('RESULT', JSON.stringify(result));
await browser.close();
