// End-to-end tests: real Chromium at phone size against the static app.
// Run: npm run e2e   (set CHROMIUM_PATH if Chromium is not at /opt/pw-browsers/chromium)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { fixture } from './fixture.mjs';
import { localDate, line, firstSetResult, menuExercises, prefill, weekHeat, clearCount,
  bodyAvg7, feed, setHistory, weekStart, value, load, COACH_PRINCIPLES, sessionCoaching } from '../logic.js';

const root = path.resolve(import.meta.dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.mp4': 'video/mp4' };
let server, base, browser;

before(async () => {
  server = http.createServer((req, res) => {
    const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html')));
    if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, resolve));
  base = `http://localhost:${server.address().port}/`;
  const executablePath = process.env.CHROMIUM_PATH ?? (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  browser = await chromium.launch({ executablePath });
});
after(async () => { await browser?.close(); server?.close(); });

/** Fresh phone-sized page. `data` → kintore:data, `extra` → other localStorage keys. GitHub API is stubbed. */
async function open({ data, extra = {}, github, timezoneId, now } = {}) {
  const context = await browser.newContext({ timezoneId, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const api = { puts: [], fail: false, posts: null, remote: null };
  await context.route('https://api.github.com/**', route => {
    const req = route.request();
    if (api.fail) return route.fulfill({ status: 500, body: '{}' });
    if (req.url().endsWith('plan.json')) {
      return api.plan
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: Buffer.from(JSON.stringify(api.plan)).toString('base64') }) })
        : route.fulfill({ status: 404, body: '{}' });
    }
    if (req.url().endsWith('posts.json')) {
      return api.posts
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: Buffer.from(JSON.stringify(api.posts)).toString('base64') }) })
        : route.fulfill({ status: 404, body: '{}' });
    }
    if (req.method() === 'GET') {
      return api.remote
        ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sha: 'abc', content: api.remote }) })
        : route.fulfill({ status: 404, body: '{}' });
    }
    const body = JSON.parse(req.postData());
    api.puts.push(JSON.parse(Buffer.from(body.content, 'base64').toString('utf8')));
    api.remote = body.content;
    return route.fulfill({ status: 200, body: '{}' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.addInitScript(([data, extra, github]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    if (data) localStorage.setItem('kintore:data', typeof data === 'string' ? data : JSON.stringify(data));
    if (github) localStorage.setItem('kintore:github', JSON.stringify(github));
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, JSON.stringify(v));
  }, [data ?? null, extra, github ?? null]);
  if (now) await page.clock.setFixedTime(now);
  await page.goto(base);
  return { page, api, errors, close: () => context.close() };
}

// Existing menu, prefill and line tests exercise the user's manual selection for today.
function openManual({ data, extra, github } = {}) {
  return open({ data, github, extra: { 'kintore:manual': localDate(new Date()), ...extra } });
}

const manage = async page => {
  await settings(page);
  await page.getByRole('button', { name: '種目・テンプレート管理' }).click();
};
const historySheet = page => page.getByRole('button', { name: /過去のやり取り/ }).click();

const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('kintore:data')));
const press = (page, text) => page.locator('.press').getByRole('button', { name: text, exact: true });
const complete = page => page.locator('.press .go').filter({ hasText: /^\d+セット目を完了$/ }).click();
const tab = (page, text) => page.locator('.tabs').getByRole('button', { name: text === 'コーチ' ? /^コーチ(?:\s*\d+)?$/ : text, exact: true });
const sheet = page => page.locator('dialog.sheet[open]').last();
const settings = page => tab(page, '設定').click();
const pill = (page, text) => page.locator('.see .pill').getByText(text, { exact: true });

async function startLight(page) {
  await pill(page, '種目を変える').click();
  const toggle = sheet(page).getByRole('button', { name: '軽めの日（各1セット）', exact: true });
  if (await toggle.getAttribute('aria-pressed') === 'false') await toggle.click();
  await sheet(page).getByRole('button', { name: '決定', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  await press(page, '始める').click();
}

async function home(page) {
  if (await sheet(page).count()) await closeSheet(page);
  if (await page.locator('.tabs').isVisible()) await tab(page, '今日').click();
  else await press(page, 'ホーム').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'today');
}

async function finishTraining(page) {
  await page.locator('.tr-top .end').click();
  if (await page.locator('dialog[open]').count()) {
    await sheet(page).getByRole('button', { name: 'ここまでで終える', exact: true }).click();
  }
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'summary');
}

async function leaveTraining(page) {
  await finishTraining(page);
  await principles(page);
  await press(page, 'ホームへ').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'today');
}

async function principles(page) {
  assert.deepEqual(await page.$$eval('button, a[href], select, input, textarea, [role=slider]', elements =>
    elements.filter(element => !element.closest('.press, dialog.sheet, .slab, .tabs, #toast button') &&
      !element.closest('.see .ln, .see .rec, .see .ex, .see .pill, .see .back, .see .sets .r.done, .see .hist .r, .see .seg, .see .day, .see .bl, .see .big input, .see .tr-top .prog, .see .tr-top .end, .see .card, .see .tw .src, .see .xc, .see .dc, .see .rest, .see .cal .mv, .see .cal .g button, .see .record-tools, .see .coach-link, .see .feedback button'))
      .map(element => element.outerHTML)), []);
  const size = await page.evaluate(() => {
    const tabs = document.querySelector('.tabs');
    const visibleTabs = !tabs.hidden;
    return {
      w: document.scrollingElement.scrollWidth, h: document.scrollingElement.scrollHeight,
      top: document.scrollingElement.scrollTop, iw: innerWidth, ih: innerHeight,
      bottom: document.querySelector('.press').getBoundingClientRect().bottom,
      tabsBottom: visibleTabs ? tabs.getBoundingClientRect().bottom : null,
      buttons: [...document.querySelectorAll('.press .go')].map(button => {
        const rect = button.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom };
      })
    };
  });
  assert.ok(size.w <= size.iw, 'page scrolls sideways');
  assert.ok(size.h <= size.ih && size.top === 0, 'page scrolls vertically');
  assert.ok(size.bottom <= size.ih, 'press is cut off');
  if (size.tabsBottom !== null) assert.equal(size.tabsBottom, size.ih);
  for (const button of size.buttons) {
    assert.ok(button.top >= size.ih / 2, 'main button is above the lower half');
    assert.ok(button.bottom <= size.ih, 'main button is cut off');
  }
}

async function swipe(page, dx, dy = 0, selector = '.see') {
  await page.evaluate(([dx, dy, selector]) => {
    const target = document.querySelector(selector);
    const touch = (x, y) => new Touch({ identifier: 1, target, clientX: x, clientY: y });
    const start = touch(180, 250);
    const end = touch(180 + dx, 250 + dy);
    target.dispatchEvent(new TouchEvent('touchstart', { touches: [start], bubbles: true }));
    target.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [end], bubbles: true }));
  }, [dx, dy, selector]);
}

async function closeSheet(page) {
  await sheet(page).getByRole('button', { name: '閉じる', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
}

async function backTo(page, mode) {
  await page.evaluate(() => window.history.back());
  await page.waitForFunction(mode => document.querySelector('.app').dataset.mode === mode, mode);
}

test('paper/slab principles hold on both phone sizes, modes, editors and open sheets', async () => {
  const { page, errors, close } = await openManual({ data: fixture(), extra: {
    'kintore:posts': [{ id: 'p1', at: '2099-01-01', kind: 'reading', text: '読み物',
      source: { title: '出典', url: 'https://example.com' } }]
  } });
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    await principles(page);
    for (const text of ['種目を変える', '今日は休む', '体重を記録']) {
      await pill(page, text).click();
      await principles(page);
      await closeSheet(page);
    }
    await press(page, '始める').click();
    assert.equal(await page.getAttribute('.app', 'data-mode'), 'train');
    assert.equal(await page.locator('.tabs').isVisible(), false);
    await principles(page);
    await leaveTraining(page);
    await startLight(page);
    assert.equal(await page.getAttribute('.app', 'data-mode'), 'train');
    await principles(page);
    await leaveTraining(page);
    await tab(page, '進捗').click();
    await page.locator('.seg [data-view=analysis]').click();
    await principles(page);
    await page.locator('.xc').first().click();
    await principles(page);
    await page.getByRole('button', { name: '‹ 進捗', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'records');
    await tab(page, 'コーチ').click();
    await principles(page);
    await historySheet(page);
    assert.ok(await page.locator('.tl').getByRole('link', { name: '出典 example.com' }).isVisible());
    await closeSheet(page);
    await manage(page);
    await principles(page);
    for (const text of ['＋ 新しい種目', '＋ テンプレート']) {
      await page.getByRole('button', { name: text, exact: true }).click();
      await principles(page);
      assert.equal(await page.locator('.tabs').isVisible(), false);
      await press(page, 'キャンセル').click();
      await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'exercises');
    }
    await settings(page);
    await principles(page);
    await page.getByRole('button', { name: '＋ バンド', exact: true }).click();
    await principles(page);
    await press(page, 'キャンセル').click();
    await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'settings');
    await page.setInputFiles('input[type=file]', {
      name: 'data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture()))
    });
    await sheet(page).waitFor();
    await principles(page);
    await page.locator('#confirm-dialog button[value=cancel]').click();
    await page.waitForFunction(() => !window.history.state?.sheet);
    await home(page);
    assert.equal(await page.getAttribute('.app', 'data-mode'), 'today');
  }
  assert.deepEqual(errors, []);
  await close();
});
test('today lines follow menuExercises and line, including custom and template selection', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({ data });
  const today = localDate(new Date());
  async function check(menu) {
    const ids = menuExercises(data, menu, today);
    assert.deepEqual(await page.locator('.ln').evaluateAll(rows => rows.map(row => row.dataset.exerciseId)), ids);
    for (const id of ids) {
      const expected = line(data, id, today);
      const ex = data.exercises.find(ex => ex.id === id);
      assert.equal(await page.locator('.ln[data-exercise-id="' + id + '"] .num').textContent(),
        expected.kind === 'base' ? '初回' : expected.kind === 'up' ? expected.next + 'へ' :
          String(expected.value) + (ex.type === 'time' ? '秒' : ''));
    }
  }
  await check({ kind: 'same' });
  await pill(page, '種目を変える').click();
  await sheet(page).getByRole('button', { name: '胸と背中', exact: true }).click();
  assert.deepEqual(await sheet(page).locator('.check.on').evaluateAll(rows =>
    rows.map(row => row.dataset.exerciseId)), ['e1', 'e2', 'e3']);
  assert.equal(await sheet(page).locator('.chips2 .on').textContent(), '胸と背中');
  await sheet(page).getByRole('button', { name: '決定', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  await check({ kind: 'template', templateId: 't1' });
  assert.match(await page.textContent('.hello'), /胸と背中/);
  await pill(page, '種目を変える').click();
  await sheet(page).locator('.check[data-exercise-id=e1]').click();
  assert.equal(await sheet(page).locator('.chips2 .on').count(), 0);
  await sheet(page).locator('.check[data-exercise-id=e4]').click();
  await sheet(page).getByRole('button', { name: '決定' }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  const menu = { kind: 'custom', exerciseIds: ['e2', 'e3', 'e4'] };
  await check(menu);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:menu'))), menu);
  await page.reload();
  await check(menu);
  assert.deepEqual(errors, []);
  await close();
});

test('picker drafts replace checks, disable empty menus and discard changes when closed', async () => {
  const data = fixture();
  data.exercises[3].archived = true;
  data.templates.push({ id: 't2', name: '体幹の日', exerciseIds: ['e3'], sets: 2 });
  const menu = { kind: 'custom', exerciseIds: ['e2', 'e1'] };
  const { page, errors, close } = await openManual({ data, extra: { 'kintore:menu': menu } });
  const before = await page.evaluate(() => localStorage.getItem('kintore:menu'));
  await pill(page, '種目を変える').click();
  assert.equal(await sheet(page).getAttribute('aria-label'), '今日の種目');
  assert.deepEqual(await sheet(page).locator('.chips2 button').allTextContents(),
    ['前回と同じ', '胸と背中', '体幹の日']);
  assert.equal(await sheet(page).locator('.chips2 .on').count(), 0);
  assert.deepEqual(await sheet(page).locator('.check').evaluateAll(rows =>
    rows.map(row => row.dataset.exerciseId)), ['e1', 'e2', 'e3']);
  for (const ex of data.exercises.filter(ex => !ex.archived)) {
    const target = line(data, ex.id, localDate(new Date()));
    const row = sheet(page).locator('.check[data-exercise-id="' + ex.id + '"]');
    assert.equal(await row.locator('span small').textContent(), ex.part);
    assert.equal(await row.locator(':scope > small').textContent(),
      target.kind === 'base' ? '初回' : target.kind === 'up' ? target.next + 'へ' :
        'ライン ' + target.value + (ex.type === 'time' ? '秒' : ''));
  }
  await sheet(page).getByRole('button', { name: '体幹の日', exact: true }).click();
  assert.deepEqual(await sheet(page).locator('.check.on').evaluateAll(rows =>
    rows.map(row => row.dataset.exerciseId)), ['e3']);
  await sheet(page).getByRole('button', { name: '前回と同じ', exact: true }).click();
  assert.deepEqual(await sheet(page).locator('.check.on').evaluateAll(rows =>
    rows.map(row => row.dataset.exerciseId)), ['e1', 'e2', 'e3']);
  for (const id of ['e1', 'e2', 'e3']) {
    await sheet(page).locator('.check[data-exercise-id="' + id + '"]').click();
  }
  assert.ok(await sheet(page).getByRole('button', { name: '決定', exact: true }).isDisabled());
  assert.equal(await sheet(page).locator('.chips2 .on').count(), 0);
  await sheet(page).getByRole('button', { name: '軽めの日（各1セット）', exact: true }).click();
  await closeSheet(page);
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:menu')), before);
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:light')), null);
  await pill(page, '種目を変える').click();
  assert.deepEqual(await sheet(page).locator('.check.on').evaluateAll(rows =>
    rows.map(row => row.dataset.exerciseId)), ['e1', 'e2']);
  await sheet(page).locator('.check[data-exercise-id=e3]').click();
  await page.evaluate(() => window.history.back());
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:menu')), before);
  assert.deepEqual(errors, []);
  await close();
});

test('picker creates an exercise at the end of the home menu and editor cancel changes nothing', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: ['e2', 'e1'] }
  } });
  await pill(page, '種目を変える').click();
  await sheet(page).getByRole('button', { name: '＋ 新しい種目を作る', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'exercise-editor');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.getByLabel('名前', { exact: true }).fill('スクワット');
  await press(page, '保存').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'today');
  const created = (await stored(page)).exercises.at(-1);
  assert.equal(created.name, 'スクワット');
  assert.deepEqual(await page.locator('.ln').evaluateAll(rows => rows.map(row => row.dataset.exerciseId)),
    ['e2', 'e1', created.id]);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:menu'))),
    { kind: 'custom', exerciseIds: ['e2', 'e1', created.id] });
  assert.match(await page.textContent('.hello'), /今日のメニュー/);
  const before = await stored(page);
  const menu = await page.evaluate(() => localStorage.getItem('kintore:menu'));
  await pill(page, '種目を変える').click();
  await sheet(page).getByRole('button', { name: '＋ 新しい種目を作る', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'exercise-editor');
  await press(page, 'キャンセル').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'today');
  assert.deepEqual(await stored(page), before);
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:menu')), menu);
  assert.deepEqual(errors, []);
  await close();
});

test('home exercise rows open detail and return home through the button and history', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  assert.equal(await page.locator('.head .pill svg[aria-hidden=true]').count(), 1);
  for (const historyBack of [false, true]) {
    await page.locator('.ln[data-exercise-id=e1]').click();
    assert.equal(await page.getAttribute('.app', 'data-mode'), 'detail');
    assert.equal(await page.textContent('.exname'), '腕立て伏せ');
    assert.equal(await tab(page, '進捗').getAttribute('aria-current'), 'page');
    await principles(page);
    if (historyBack) await backTo(page, 'today');
    else {
      await page.getByRole('button', { name: '‹ 今日', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'today');
    }
  }
  assert.deepEqual(errors, []);
  await close();
});

test('light choice persists today, can be turned off and expires the next day', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  const today = localDate(new Date());
  await page.clock.install({ time: new Date(today + 'T12:00:00') });
  await pill(page, '種目を変える').click();
  await sheet(page).getByRole('button', { name: '軽めの日（各1セット）', exact: true }).click();
  await sheet(page).getByRole('button', { name: '決定', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:light'))), today);
  await page.reload();
  await pill(page, '種目を変える').click();
  const toggle = sheet(page).getByRole('button', { name: '軽めの日（各1セット）', exact: true });
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
  await toggle.click();
  await sheet(page).getByRole('button', { name: '決定', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  await pill(page, '種目を変える').click();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  await closeSheet(page);
  await startLight(page);
  await complete(page);
  assert.equal((await stored(page)).sessions.at(-1).light, true);
  await leaveTraining(page);
  const tomorrow = new Date(today + 'T12:00:00');
  tomorrow.setDate(tomorrow.getDate() + 1);
  await page.clock.setFixedTime(tomorrow);
  await pill(page, '種目を変える').click();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  await closeSheet(page);
  await press(page, '始める').click();
  await complete(page);
  const session = (await stored(page)).sessions.at(-1);
  assert.equal(session.date, localDate(tomorrow));
  assert.equal(session.light, false);
  assert.deepEqual(errors, []);
  await close();
});

test('previous short is vermilion; base and up use the small word treatment', async () => {
  const data = fixture();
  const date = n => localDate(new Date(new Date().setDate(new Date().getDate() - n)));
  data.sessions = [
    { id: 'a', date: date(2), light: false, note: '', sets: [
      { exerciseId: 'e1', reps: 15 }, { exerciseId: 'e2', reps: 20, bandId: 'r' }
    ] },
    { id: 'b', date: date(1), light: false, note: '', sets: [
      { exerciseId: 'e1', reps: 14 }, { exerciseId: 'e2', reps: 20, bandId: 'r' }
    ] }
  ];
  const { page, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: ['e1', 'e2', 'e3'] }
  } });
  assert.equal(await page.locator('.ln[data-exercise-id=e1] .carry').count(), 1);
  assert.match(await page.locator('.ln[data-exercise-id=e1] small').textContent(), /前回 14/);
  assert.equal(await page.locator('.ln[data-exercise-id=e2] .word').textContent(), '黒へ');
  assert.equal(await page.locator('.ln[data-exercise-id=e3] .word').textContent(), '初回');
  await pill(page, '種目を変える').click();
  assert.equal(await sheet(page).locator('.check[data-exercise-id=e2] > small').textContent(), '黒へ');
  assert.equal(await sheet(page).locator('.check[data-exercise-id=e3] > small').textContent(), '初回');
  await closeSheet(page);
  await close();
});

test('horizontal swipes move between the four tabs and the exercises in training', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  const order = ['today', 'records', 'coach', 'settings'];
  const mode = () => page.getAttribute('.app', 'data-mode');
  await swipe(page, 100);
  assert.equal(await mode(), 'today');
  for (const next of order.slice(1)) {
    await swipe(page, -100);
    await page.waitForFunction(m => document.querySelector('.app').dataset.mode === m, next);
  }
  await swipe(page, -100);
  assert.equal(await mode(), 'settings');
  await swipe(page, -80, 50);
  assert.equal(await mode(), 'settings');
  for (const next of order.slice(0, -1).reverse()) {
    await swipe(page, 100);
    await page.waitForFunction(m => document.querySelector('.app').dataset.mode === m, next);
  }
  assert.equal(await page.evaluate(() => window.history.state?.depth ?? 0), 0);
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  await page.locator('.xc').first().click();
  const name = await page.textContent('.exname');
  for (const dx of [-100, 100]) {
    await swipe(page, dx);
    assert.equal(await page.textContent('.exname'), name);
    assert.equal(await page.getAttribute('.app', 'data-mode'), 'detail');
  }
  await home(page);
  await press(page, '始める').click();
  await swipe(page, -59);
  assert.equal(await page.textContent('.exname'), '腕立て伏せ');
  await swipe(page, -80, 50);
  assert.equal(await page.textContent('.exname'), '腕立て伏せ');
  await swipe(page, 100);
  assert.equal(await page.textContent('.exname'), '腕立て伏せ');
  await swipe(page, -60);
  assert.equal(await page.textContent('.exname'), 'バンドロウ');
  await swipe(page, 60, 0, '.press');
  assert.equal(await page.textContent('.exname'), '腕立て伏せ');
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});
test('training home preserves exercise, set, input and rest for resume', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  await page.clock.install();
  await press(page, '始める').click();
  await press(page, '次 ▶').click();
  await complete(page);
  await press(page, 'バンドロウ 1回増やす').click();
  const amount = await page.locator('.counter .num').textContent();
  await home(page);
  await press(page, '続きから').click();
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'train');
  assert.match(await page.textContent('.tr-top'), /2 \/ 3/);
  assert.equal(await page.locator('.counter .num').textContent(), amount);
  assert.equal(await page.locator('.counter .pm').last().getAttribute('aria-label'), 'バンドロウ 1回増やす');
  assert.equal(await page.locator('.restbar').count(), 1);
  await press(page, '休憩を終える').click();
  await home(page);
  await press(page, '続きから').click();
  assert.equal(await page.textContent('.exname'), 'バンドロウ');
  assert.equal(await page.locator('.sets .cur .no').textContent(), '2');
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('tabs use one history level and mark the current destination', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  const initial = await page.evaluate(() => window.history.length);
  assert.deepEqual(await page.locator('.tabs button').allTextContents(), ['今日', '進捗', 'コーチ', '設定']);
  assert.equal(await page.locator('.tabs svg[aria-hidden=true]').count(), 4);
  for (const [name, mode] of [['進捗', 'records'], ['コーチ', 'coach'], ['設定', 'settings'], ['設定', 'settings'], ['進捗', 'records']]) {
    await tab(page, name).click();
    assert.equal(await page.getAttribute('.app', 'data-mode'), mode);
    assert.equal(await page.locator('.tabs [aria-current=page]').textContent(), name);
    assert.equal(await page.evaluate(() => window.history.length), initial + 1);
  }
  await manage(page);
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'exercises');
  assert.equal(await tab(page, '設定').getAttribute('aria-current'), 'page');
  await backTo(page, 'settings');
  await backTo(page, 'today');
  assert.equal(await tab(page, '今日').getAttribute('aria-current'), 'page');
  await press(page, '始める').click();
  await press(page, 'メモ').click();
  await page.evaluate(() => window.history.back());
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 0);
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'train');
  await backTo(page, 'today');
  assert.equal(await press(page, '続きから').count(), 1);
  await press(page, '続きから').click();
  await finishTraining(page);
  await backTo(page, 'today');
  assert.equal(await press(page, '続きから').count(), 0);
  assert.equal(await press(page, '始める').count(), 1);
  assert.deepEqual(errors, []);
  await close();
});

test('back first closes a sheet on home, records and settings', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  await pill(page, '種目を変える').click();
  await page.evaluate(() => window.history.back());
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 0);
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'today');
  await tab(page, '進捗').click();
  await page.locator('.seg').getByRole('button', { name: '履歴', exact: true }).click();
  await pill(page, '＋ 過去の日').click();
  await page.evaluate(() => window.history.back());
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 0);
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'records');
  await backTo(page, 'today');
  await settings(page);
  await page.setInputFiles('input[type=file]', {
    name: 'data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture()))
  });
  await sheet(page).waitFor();
  await page.evaluate(() => window.history.back());
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 0);
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'settings');
  await backTo(page, 'today');
  assert.deepEqual(errors, []);
  await close();
});
test('home quick actions open their sheets and light start uses one set per exercise', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({ data });
  assert.equal(await page.locator('.press .sub').count(), 0);
  assert.equal(await page.getByRole('button', { name: '今日の調整', exact: true }).count(), 0);
  for (const name of ['今日は休む', '体重を記録']) {
    await pill(page, name).click();
    assert.equal(await sheet(page).getAttribute('aria-label'), name);
    assert.equal(await page.locator('dialog[open]').count(), 1);
    await principles(page);
    await closeSheet(page);
  }
  await startLight(page);
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'train');
  assert.equal((await stored(page)).sessions.length, data.sessions.length);
  for (let i = 0; i < 3; i++) {
    await complete(page);
    await press(page, '休憩を終える').click();
    assert.equal(await page.locator('.press .counter').count(), 0);
    if (i < 2) await page.locator('.jump-next').click();
  }
  await press(page, '◀ 前').click();
  assert.ok(await page.locator('.dots i').last().evaluate(dot => dot.classList.contains('done')));
  const session = (await stored(page)).sessions.at(-1);
  assert.equal(session.light, true);
  assert.equal(session.sets.length, 3);
  assert.deepEqual(errors, []);
  await close();
});

test('home shows seven week cells and today’s completed sets', async () => {
  const data = fixture();
  const today = localDate(new Date());
  data.sessions.push({ id: 'today', date: today, light: true, note: '', sets: [{ exerciseId: 'e1', reps: 10 }] });
  const { page, errors, close } = await open({ data });
  assert.deepEqual(await page.locator('.week span').allTextContents(), [...'月火水木金土日']);
  const [year, month, day] = weekStart(today).split('-').map(Number);
  const dates = Array.from({ length: 7 }, (_, i) => localDate(new Date(year, month - 1, day + i)));
  assert.deepEqual(await page.locator('.week i').evaluateAll(cells => cells.map(cell => ({
    done: cell.classList.contains('d'), today: cell.classList.contains('t')
  }))), dates.map(date => ({
    done: data.sessions.some(session => session.date === date && session.sets.length > 0),
    today: date === today
  })));
  assert.match(await page.locator('.day-score').innerText(), /腕立て伏せ[\s\S]*10/);
  assert.deepEqual(errors, []);
  await close();
});

test('home draws miniature lines from eight actual first sets at the current load', async () => {
  const data = fixture();
  const today = localDate(new Date());
  const { page, errors, close } = await openManual({ data });
  for (const id of menuExercises(data, { kind: 'same' }, today)) {
    const entries = setHistory(data, id);
    const points = entries.filter(point => point.load === entries.at(-1).load).slice(-8);
    const mini = page.locator('.ln[data-exercise-id="' + id + '"] .mini');
    assert.equal(await mini.getAttribute('viewBox'), '0 0 64 28');
    const min = Math.min(...points.map(point => point.value));
    const max = Math.max(...points.map(point => point.value));
    const y = point => min === max ? 14 : 24 - (point.value - min) / (max - min) * 20;
    const expected = 'M0 ' + y(points[0]) + points.slice(1).map((point, index) =>
      ' L' + (index + 1) / (points.length - 1) * 64 + ' ' + y(point)).join('');
    assert.equal(await mini.locator('path').getAttribute('d'), expected);
    assert.equal(await mini.locator('path').getAttribute('stroke'), 'var(--ai)');
  }
  assert.deepEqual(errors, []);
  await close();
});

test('first use adds an exercise without creating a session; an empty menu opens the picker', async () => {
  const { page, errors, close } = await openManual();
  assert.equal(await page.textContent('.welcome-art h1'), '3種目×1セット');
  await press(page, '＋ 新しい種目').click();
  await page.getByLabel('名前', { exact: true }).fill('腕立て伏せ');
  await press(page, '保存').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'today');
  assert.equal(await page.locator('.ln .name').textContent(), '腕立て伏せ');
  assert.equal((await stored(page)).sessions.length, 0);
  await page.evaluate(() => localStorage.setItem('kintore:menu',
    JSON.stringify({ kind: 'custom', exerciseIds: [] })));
  await page.reload();
  await press(page, '始める').click();
  assert.equal(await sheet(page).getAttribute('aria-label'), '今日の種目');
  assert.ok(await sheet(page).getByRole('button', { name: '決定' }).isDisabled());
  await sheet(page).locator('.check').click();
  await sheet(page).getByRole('button', { name: '決定' }).click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'train');
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'train');
  assert.equal((await stored(page)).sessions.length, 0);
  await leaveTraining(page);
  assert.equal(await page.locator('.ln .word').textContent(), '初回');
  assert.deepEqual(errors, []);
  await close();
});

test('rest day and body weight are recorded once per day', async () => {
  const { page, close } = await open({ data: fixture() });
  for (const reason of ['疲れ', '予定']) {
    await pill(page, '今日は休む').click();
    await sheet(page).getByRole('button', { name: reason, exact: true }).click();
    await page.waitForFunction(() => !window.history.state?.sheet);
  }
  assert.match(await page.textContent('#toast'), /休みを記録しました/);
  await pill(page, '体重を記録').click();
  await sheet(page).getByRole('button', { name: '体重を減らす', exact: true }).click();
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  await pill(page, '体重を記録').click();
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  const data = await stored(page);
  const today = localDate(new Date());
  assert.equal(data.skips.filter(s => s.date === today).length, 1);
  assert.equal(data.skips.find(s => s.date === today).reason, '予定');
  const todays = data.body.filter(b => b.date === today);
  assert.equal(todays.length, 1);
  assert.equal(todays[0].kg, Math.round(todays[0].kg * 10) / 10);
  await close();
});

test('first body entry accepts weight with no waist', async () => {
  const data = fixture();
  data.body = [];
  const { page, close } = await open({ data });
  await pill(page, '体重を記録').click();
  await sheet(page).getByLabel('体重 kg', { exact: true }).fill('68.4');
  assert.ok(await sheet(page).getByText('＋ ウエストも記録する').isVisible());
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  assert.deepEqual((await stored(page)).body, [{ date: localDate(new Date()), kg: 68.4, waist: null }]);
  await close();
});

test('settings: add a band; invalid or cancelled import leaves data untouched', async () => {
  const { page, close } = await open({ data: fixture() });
  await settings(page);
  await page.getByRole('button', { name: '＋ バンド', exact: true }).click();
  await page.getByLabel('名前', { exact: true }).fill('青');
  await press(page, '保存').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'settings');
  assert.deepEqual((await stored(page)).bands.map(b => b.name + b.order), ['黄1', '赤2', '黒3', '青4']);
  const before = await page.evaluate(() => localStorage.getItem('kintore:data'));
  await page.setInputFiles('input[type=file]', { name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('読み込めないファイルです'));
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:data')), before);
  await page.setInputFiles('input[type=file]', {
    name: 'data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture()))
  });
  await page.locator('#confirm-dialog button[value=cancel]').click();
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:data')), before);
  await close();
});

test('corrupt saved data is kept aside, not overwritten', async () => {
  const { page, close } = await open({ data: '{broken' });
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:data:broken')), '{broken');
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:data')), '{broken');
  await close();
});

test('GitHub: changes are pushed, failures retried, coach posts shown', async () => {
  const github = { owner: 'me', repo: 'data', token: 't', lastSyncAt: null, dirty: false };
  const { page, api, close } = await open({ data: fixture(), github });
  api.posts = [{ id: 'r1', at: '2099-01-01T07:30:00+09:00', kind: 'reply',
    quote: '肩が重い', text: '1セット目だけ狙えば十分。' }, { broken: true }];
  await page.reload();
  await page.waitForFunction(() => localStorage.getItem('kintore:posts')?.includes('1セット目だけ狙えば十分'));
  await tab(page, 'コーチ').click();
  await historySheet(page);
  assert.equal(await page.locator('.tw .t').textContent(), '1セット目だけ狙えば十分。');
  assert.equal(await page.locator('.tw .q').textContent(), '肩が重い');
  await home(page);
  await pill(page, '今日は休む').click();
  await sheet(page).getByRole('button', { name: '予定', exact: true }).click();
  await page.waitForTimeout(6000);
  assert.ok(api.puts.at(-1)?.skips.some(s => s.reason === '予定'));
  assert.equal(api.puts.at(-1).exercises[0].name, '腕立て伏せ');
  api.fail = true;
  await pill(page, '今日は休む').click();
  await sheet(page).getByRole('button', { name: '風邪', exact: true }).click();
  await page.waitForTimeout(6000);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:github')).dirty), true);
  api.fail = false;
  const count = api.puts.length;
  await page.reload();
  await page.waitForTimeout(1500);
  assert.ok(api.puts.length > count, 'retried on next start');
  await close();
});

test('GitHub restore requires confirmation and preserves the remote data', async () => {
  const github = { owner: 'me', repo: 'data', token: 't' };
  const { page, api, close } = await open({ data: fixture(), github });
  const remote = fixture();
  remote.exercises[0].name = '復元した種目';
  api.remote = Buffer.from(JSON.stringify(remote)).toString('base64');
  await settings(page);
  await page.getByRole('button', { name: 'GitHub から復元', exact: true }).click();
  await page.locator('#confirm-dialog button[value=cancel]').click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal((await stored(page)).exercises[0].name, '腕立て伏せ');
  await page.getByRole('button', { name: 'GitHub から復元', exact: true }).click();
  await page.locator('#confirm-dialog button[value=confirm]').click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('kintore:data')).exercises[0].name === '復元した種目');
  assert.equal((await stored(page)).sessions.length, remote.sessions.length);
  await close();
});

test('home leaves coach posts unread; the coach timeline labels the same post', async () => {
  const data = fixture();
  const last = data.sessions.at(-1);
  last.sets[0].reps = 19;
  const { page, close } = await open({ data, extra: {
    'kintore:posts': [{ id: 'reply', at: '2099-01-01', kind: 'reply', text: '肩を休める。' }]
  } });
  assert.equal(await page.locator('.feed .post').count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:seen')), null);
  await tab(page, '進捗').click();
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:seen')), null);
  await tab(page, 'コーチ').click();
  await historySheet(page);
  assert.equal(await page.locator('.tw .who').evaluate(node => node.firstChild.textContent), 'コーチ');
  assert.equal(await page.locator('.tw .tag').textContent(), '返信');
  assert.equal(await page.locator('.tw .t').textContent(), '肩を休める。');
  assert.equal(await page.locator('.tw.unread').count(), 1);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:seen'))), ['reply']);
  await close();
});

test('counter starts at the actual previous value, steps, clamps and waits for completion to judge', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({ data });
  await page.evaluate(() => {
    window.vibrations = [];
    navigator.vibrate = value => { window.vibrations.push(value); return true; };
  });
  await press(page, '始める').click();
  const today = localDate(new Date());
  const initial = prefill(data, 'e1', today)[0].reps;
  const target = line(data, 'e1', today).value;
  const number = page.locator('.counter .num');
  const minus = press(page, '腕立て伏せ 1回減らす');
  const plus = press(page, '腕立て伏せ 1回増やす');
  assert.equal(await number.textContent(), String(initial));
  assert.equal(await page.textContent('.slot.goal > .num'), String(target));
  assert.equal(await page.textContent('.slot.goal b'), '1セット目');
  assert.equal(await page.locator('.counter .num').getAttribute('aria-label'), '回数');
  assert.equal(await page.locator('.lineon, .counter .over, .sets .cur .over').count(), 0);
  await minus.click();
  assert.equal(await number.textContent(), String(initial - 1));
  await plus.click();
  assert.equal(await number.textContent(), String(initial));
  assert.deepEqual(await page.evaluate(() => window.vibrations), [5, 5]);
  await plus.evaluate(button => { for (let i = 0; i < 210; i++) button.click(); });
  assert.equal(await number.textContent(), '200');
  assert.equal(await page.locator('.lineon, .counter .over, .sets .cur .over, .verdict').count(), 0);
  assert.ok(!(await page.textContent('.see')).includes('突破'));
  await plus.click();
  assert.equal(await number.textContent(), '200');
  await minus.evaluate(button => { for (let i = 0; i < 210; i++) button.click(); });
  assert.equal(await number.textContent(), '0');
  const count = await page.evaluate(() => window.vibrations.length);
  await minus.click();
  assert.equal(await number.textContent(), '0');
  assert.equal(await page.evaluate(() => window.vibrations.length), count);
  await plus.evaluate(button => { for (let i = 0; i < 210; i++) button.click(); });
  await complete(page);
  assert.equal(await page.locator('.verdict b').textContent(), '自己ベスト');
  assert.equal(await page.locator('.sets .done .over').count(), 1);
  assert.equal(await page.locator('.lineon, .counter .over').count(), 0);
  assert.equal(await number.textContent(), String(prefill(data, 'e1', today)[1].reps));
  await press(page, '休憩を終える').click();
  assert.equal(await page.locator('.lineon').count(), 0);
  await swipe(page, -100, 0, '.counter');
  assert.equal(await page.textContent('.exname'), 'バンドロウ');
  await swipe(page, 100);
  assert.equal(await page.textContent('.exname'), '腕立て伏せ');
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('time counter starts at previous seconds, steps by five and clamps without an early verdict', async () => {
  const data = fixture();
  const { page, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: ['e3'] }
  } });
  await press(page, '始める').click();
  const number = page.locator('.counter .num');
  const minus = press(page, 'プランク 5秒減らす');
  const plus = press(page, 'プランク 5秒増やす');
  const initial = prefill(data, 'e3', localDate(new Date()))[0].sec;
  assert.equal(await number.textContent(), String(initial));
  assert.equal(await page.locator('.lineon, .counter .over, .sets .cur .over').count(), 0);
  await minus.click();
  assert.equal(await number.textContent(), String(initial - 5));
  await plus.click();
  assert.equal(await number.textContent(), String(initial));
  await plus.click();
  assert.equal(await number.textContent(), String(initial + 5));
  assert.equal(await page.locator('.lineon, .counter .over, .sets .cur .over').count(), 0);
  await minus.evaluate(button => { for (let i = 0; i < 140; i++) button.click(); });
  assert.equal(await number.textContent(), '0');
  await plus.evaluate(button => { for (let i = 0; i < 140; i++) button.click(); });
  assert.equal(await number.textContent(), '600');
  await plus.click();
  assert.equal(await number.textContent(), '600');
  await close();
});

test('counter long press repeats after 400ms and stops on release, exit and cancel', async () => {
  const { page, close } = await openManual({ data: fixture() });
  await page.clock.install();
  await press(page, '始める').click();
  const number = page.locator('.counter .num');
  const plus = press(page, '腕立て伏せ 1回増やす');
  const initial = Number(await number.textContent());
  const box = await plus.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000));
  await page.mouse.down();
  assert.equal(await number.textContent(), String(initial + 1));
  await page.clock.runFor(399);
  assert.equal(await number.textContent(), String(initial + 1));
  await page.clock.runFor(401);
  const held = Number(await number.textContent());
  assert.ok(held > initial + 1);
  await page.mouse.up();
  await page.clock.runFor(500);
  assert.equal(await number.textContent(), String(held));
  await page.mouse.down();
  await page.mouse.move(box.x - 10, box.y);
  const left = await number.textContent();
  await page.clock.runFor(800);
  assert.equal(await number.textContent(), left);
  await page.mouse.up();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await plus.dispatchEvent('pointercancel');
  const cancelled = await number.textContent();
  await page.clock.runFor(800);
  assert.equal(await number.textContent(), cancelled);
  await page.mouse.up();
  await plus.focus();
  await page.keyboard.press('Enter');
  assert.equal(await number.textContent(), String(Number(cancelled) + 1));
  await close();
});

test('a first set without a line keeps its previous prefill and has no line feedback', async () => {
  const data = fixture();
  data.sessions = [];
  const { page, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: ['e1'] }
  } });
  await press(page, '始める').click();
  assert.equal(await page.textContent('.counter .num'), String(prefill(data, 'e1', localDate(new Date()))[0].reps));
  assert.equal(await page.locator('.lineon, .counter .over').count(), 0);
  await close();
});

test('settings retains its sections and opens exercise management with no extra bottom controls', async () => {
  const { page, close } = await open({ data: fixture() });
  await page.setViewportSize({ width: 360, height: 640 });
  await settings(page);
  assert.deepEqual(await page.locator('.see > section > h2').allTextContents(),
    ['コーチ設定', '一般', 'バンド', 'バックアップ', 'GitHub 保存', 'AIに相談']);
  assert.equal(await page.locator('.press button').count(), 0);
  assert.equal(await page.locator('.nav').count(), 0);
  assert.equal(await page.getByRole('button', { name: '種目・テンプレート管理' }).count(), 1);
  assert.equal(await page.getByRole('button', { name: '＋ バンド', exact: true }).count(), 1);
  await principles(page);
  await close();
});

test('exercise rows open editors; saving and cancelling return to exercises', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({ data });
  await manage(page);
  assert.equal(await page.textContent('.h1'), '種目');
  assert.deepEqual(await page.locator('.group').allTextContents(), ['胸', '背中', '体幹']);
  assert.equal(await page.locator('.ex[data-exercise-id=e1] small').textContent(), '自重');
  await page.locator('.ex[data-exercise-id=e1]').click();
  assert.equal(await page.getByLabel('名前', { exact: true }).inputValue(), '腕立て伏せ');
  await page.getByLabel('名前', { exact: true }).fill('腕立て');
  await press(page, '保存').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'exercises');
  assert.match(await page.locator('.ex[data-exercise-id=e1]').textContent(), /腕立て/);
  assert.equal((await stored(page)).exercises[0].name, '腕立て');
  await press(page, '＋ 新しい種目').click();
  assert.equal(await page.getByLabel('名前', { exact: true }).inputValue(), '');
  await page.getByLabel('名前', { exact: true }).fill('スクワット');
  await page.getByRole('button', { name: '脚', exact: true }).click();
  await press(page, '保存').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'exercises');
  assert.ok((await stored(page)).exercises.some(ex => ex.name === 'スクワット' && ex.part === '脚'));
  await press(page, '＋ 新しい種目').click();
  await page.getByLabel('名前', { exact: true }).fill('保存しない');
  await backTo(page, 'exercises');
  assert.ok(!(await stored(page)).exercises.some(ex => ex.name === '保存しない'));
  await page.getByRole('button', { name: '＋ テンプレート', exact: true }).click();
  await page.getByLabel('名前', { exact: true }).fill('新しいメニュー');
  await page.getByLabel('種目を追加').selectOption('e1');
  await press(page, '保存').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'exercises');
  await page.locator('.ex').filter({ hasText: '新しいメニュー' }).click();
  assert.equal(await page.getByLabel('名前', { exact: true }).inputValue(), '新しいメニュー');
  await press(page, 'キャンセル').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'exercises');
  assert.deepEqual(errors, []);
  await close();
});

test('exercise ordering, confirmed deletion and restore preserve past records', async () => {
  const data = fixture();
  data.exercises[3].archived = true;
  const { page, errors, close } = await open({ data });
  await manage(page);
  assert.equal(await page.getByRole('button', { name: 'アーカイブ済みを表示', exact: true }).count(), 0);
  assert.equal(await page.locator('.restore[data-exercise-id=e4]').count(), 1);
  await page.locator('.restore[data-exercise-id=e4] .pill').click();
  assert.equal((await stored(page)).exercises.find(ex => ex.id === 'e4').archived, false);
  assert.equal(await page.locator('.ex[data-exercise-id=e4]').count(), 1);
  await page.locator('.ex[data-exercise-id=e1]').click();
  assert.equal(await press(page, 'アーカイブ').count(), 0);
  await page.getByRole('button', { name: '腕立て伏せを下へ', exact: true }).click();
  assert.deepEqual((await stored(page)).exercises.slice(0, 2).map(ex => ex.id), ['e2', 'e1']);
  await press(page, '削除').click();
  await page.locator('#confirm-dialog button[value=cancel]').click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal((await stored(page)).exercises.find(ex => ex.id === 'e1').archived, false);
  await press(page, '削除').click();
  await page.locator('#confirm-dialog button[value=confirm]').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'exercises');
  assert.equal((await stored(page)).exercises.find(ex => ex.id === 'e1').archived, true);
  assert.equal(await page.locator('.ex[data-exercise-id=e1]').count(), 0);
  assert.equal(await page.locator('.group').last().textContent(), '削除した種目');
  await principles(page);
  await page.locator('.restore[data-exercise-id=e1] .pill').click();
  assert.equal((await stored(page)).exercises.find(ex => ex.id === 'e1').archived, false);
  assert.equal(await page.locator('.ex[data-exercise-id=e1]').count(), 1);
  assert.deepEqual((await stored(page)).sessions, data.sessions);
  assert.deepEqual(errors, []);
  await close();
});

test('complete immediately saves, shows first-set verdict and rest bar, then summary', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({ data });
  await page.clock.install();
  await page.evaluate(() => {
    window.vibrations = [];
    navigator.vibrate = value => { window.vibrations.push(value); return true; };
  });
  await press(page, '始める').click();
  assert.equal((await stored(page)).sessions.length, data.sessions.length);
  const number = page.locator('.counter .num');
  const target = line(data, 'e1', localDate(new Date())).value;
  await press(page, '腕立て伏せ 1回増やす').click();
  const reps = Number(await number.textContent());
  await complete(page);
  const session = (await stored(page)).sessions.at(-1);
  assert.equal(session.sets[0].reps, reps);
  assert.equal(session.date, localDate(new Date()));
  assert.equal(await page.locator('.verdict b').textContent(), '自己ベスト');
  assert.equal(await page.locator('.verdict small').textContent(), 'これまで ' + (target - 1) + '回 ・ ライン突破');
  assert.equal(await page.locator('.verdict > .num').textContent(), String(reps));
  assert.equal(await page.locator('.restbar .num').textContent(), '1:30');
  assert.equal(await page.locator('.sets .r').count(), 3);
  assert.equal(await page.locator('.sets .done').count(), 1);
  const progress = () => page.locator('.track > div').evaluate(el => parseFloat(el.style.width));
  const initialProgress = await progress();
  await page.clock.runFor(3000);
  assert.equal(await page.locator('.verdict').count(), 0);
  assert.ok(await progress() < initialProgress);
  await press(page, '+15秒').click();
  assert.equal(await page.locator('.restbar .num').textContent(), '1:42');
  await press(page, '休憩を終える').click();
  assert.equal(await page.locator('.restbar').count(), 0);
  assert.equal(await page.locator('.sets .done .td').textContent(), String(reps));
  await complete(page);
  assert.equal(await page.locator('.verdict').count(), 0);
  await page.clock.runFor(90000);
  assert.equal(await page.locator('.restbar').count(), 0);
  assert.ok(await page.evaluate(() => window.vibrations.some(v => JSON.stringify(v) === '[300,100,300]')));
  await complete(page);
  await press(page, '休憩を終える').click();
  assert.equal((await stored(page)).sessions.at(-1).sets.length, 3);
  assert.equal(await page.locator('.press .counter').count(), 0);
  assert.equal(await page.locator('.jump-next').count(), 1);
  assert.deepEqual(await page.locator('.nav button').allTextContents(), ['ホーム', '◀ 前', 'メモ']);
  await press(page, '＋ もう1セット').click();
  assert.equal(await page.locator('.counter').count(), 1);
  assert.equal(await page.locator('.sets .r').count(), 4);
  assert.equal(await page.locator('.sets .cur .no').textContent(), '4');
  assert.equal(await number.textContent(), String((await stored(page)).sessions.at(-1).sets.at(-1).reps));
  assert.equal((await stored(page)).sessions.at(-1).sets.length, 3);
  await complete(page);
  await press(page, '休憩を終える').click();
  assert.equal((await stored(page)).sessions.at(-1).sets.length, 4);
  await page.locator('.jump-next').click();
  await press(page, '次 ▶').click();
  await complete(page);
  assert.match(await page.locator('.jump-next').textContent(), /バンドロウ/);
  await finishTraining(page);
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'summary');
  assert.match(await page.textContent('.see'), /今日の記録.*腕立て伏せ.*前回.*プランク.*前回/s);
  assert.doesNotMatch(await page.textContent('.see'), /合計回数|前回より|ライン突破/);
  await principles(page);
  await press(page, 'ホームへ').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'today');
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:training')), null);
  await press(page, '続きから').click();
  assert.equal(await page.locator('.exname').innerText(), 'バンドロウ');
  await press(page, '◀ 前').click();
  assert.equal(await page.locator('.press .counter').count(), 0);
  assert.equal(await page.locator('.jump-next').count(), 1);
  assert.equal((await stored(page)).sessions.at(-1).sets.length, 5);
  await press(page, '＋ もう1セット').click();
  assert.equal(await page.locator('.sets .cur .no').textContent(), '5');
  await complete(page);
  assert.equal((await stored(page)).sessions.length, data.sessions.length + 1);
  assert.equal((await stored(page)).sessions.at(-1).sets.length, 6);
  assert.equal(await page.locator('.verdict').count(), 0, 'same-day first set is not judged again');
  assert.deepEqual(errors, []);
  await close();
});

test('memo has only notes and coach opt-in; the exercise list adds and switches stages', async () => {
  const data = fixture();
  const { page, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: ['e1'] }
  } });
  await press(page, '始める').click();
  await press(page, 'メモ').click();
  await principles(page);
  await sheet(page).getByLabel('メモ', { exact: true }).fill('肩が重い');
  assert.equal(await sheet(page).getAttribute('aria-label'), 'メモ');
  assert.deepEqual(await sheet(page).locator('button').allTextContents(), ['連携時にコーチに送る', '閉じる']);
  const coach = sheet(page).getByRole('button', { name: '連携時にコーチに送る', exact: true });
  assert.equal(await coach.getAttribute('aria-pressed'), 'false');
  await coach.click();
  assert.equal(await coach.getAttribute('aria-pressed'), 'true');
  assert.equal(await coach.evaluate(button => button.classList.contains('on')), true);
  await closeSheet(page);
  assert.equal((await stored(page)).sessions.length, data.sessions.length);
  await complete(page);
  let session = (await stored(page)).sessions.at(-1);
  assert.equal(session.note, '肩が重い');
  assert.equal(session.toCoach, true);
  await press(page, '休憩を終える').click();
  await page.locator('.tr-top .prog').click();
  await sheet(page).getByRole('button', { name: 'この種目を次の段階へ', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal(await page.textContent('.exname'), '足上げ腕立て');
  await page.locator('.tr-top .prog').click();
  await sheet(page).getByRole('button', { name: '＋ 種目を足す', exact: true }).click();
  await sheet(page).getByRole('button', { name: 'バンドロウ', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal(await page.textContent('.exname'), 'バンドロウ');
  await press(page, '黒').click();
  await complete(page);
  session = (await stored(page)).sessions.at(-1);
  assert.equal(session.sets.at(-1).bandId, 'k');
  await principles(page);
  await leaveTraining(page);
  await close();
});

test('light mode and weight controls fit the small viewport, including rest and summary', async () => {
  const data = fixture();
  data.exercises.push({ id: 'weight', name: 'ダンベル', type: 'weight', part: '腕', nextId: null, archived: false });
  const { page, errors, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: ['weight'] }
  } });
  await page.setViewportSize({ width: 360, height: 640 });
  await startLight(page);
  await principles(page);
  await press(page, '重さを増やす').click();
  await complete(page);
  await principles(page);
  const session = (await stored(page)).sessions.at(-1);
  assert.equal(session.light, true);
  assert.equal(session.sets[0].kg, 5.5);
  assert.equal(await page.locator('.verdict b').textContent(), '基準');
  await press(page, 'メモ').click();
  await principles(page);
  await closeSheet(page);
  await press(page, 'トレーニングを終える').click();
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('records list, actual daily chart, stats, load colors and twelve-week heat follow stored sets', async () => {
  const data = fixture();
  data.sessions[2].light = true;
  const { page, errors, close } = await openManual({ data });
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  assert.equal(await page.textContent('.h1'), '進捗');
  const recorded = new Set(data.sessions.flatMap(session => session.sets.map(set => set.exerciseId)));
  assert.deepEqual(await page.locator('.xc').evaluateAll(rows => rows.map(row => row.dataset.exerciseId)),
    [...data.exercises.filter(ex => recorded.has(ex.id)).map(ex => ex.id), 'body']);
  const today = localDate(new Date());
  for (const ex of data.exercises.filter(ex => recorded.has(ex.id))) {
    const row = page.locator('.xc[data-exercise-id="' + ex.id + '"]');
    const latest = [...data.sessions].filter(session =>
      session.sets.some(set => set.exerciseId === ex.id))
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    const first = latest.sets.find(set => set.exerciseId === ex.id);
    const target = line(data, ex.id, today);
    assert.equal(await row.locator('.xs > div').nth(1).locator('.num').textContent(),
      String(value(ex, first)));
    assert.equal(await row.locator('.ln2 .num').textContent(), String(target.value ?? '—'));
    const text = await row.locator('.xp').textContent();
    const clears = clearCount(data, ex.id);
    assert.equal(text.includes('突破 ' + clears + '回'), clears > 0);
    assert.ok(!text.includes('累計'));
    const sets = data.sessions.at(-1).sets.filter(set => set.exerciseId === ex.id);
    const expected = ex.type === 'band'
      ? '黒 ' + sets.map(set => set.reps).join('・')
      : sets.map(set => ex.type === 'time' ? set.sec : set.reps).join(' ・ ') +
        (ex.type === 'time' ? '秒' : '');
    assert.ok(text.startsWith('前回 ' + expected + ' ・ '));
  }
  assert.deepEqual(await page.locator('.rhythm-bar').evaluateAll(bars =>
    bars.map(bar => Number(bar.querySelector('b')?.textContent ?? 0))), weekHeat(data, today));
  assert.equal(await page.locator('.press').evaluate(dock => dock.getBoundingClientRect().height), 0);

  for (const id of ['e1', 'e2', 'e3']) {
    await page.locator('.xc[data-exercise-id="' + id + '"]').click();
    const ex = data.exercises.find(ex => ex.id === id);
    const points = setHistory(data, id);
    const amounts = points.flatMap(point => [point.value, ...point.others]);
    const min = Math.min(...amounts);
    const max = Math.max(...amounts);
    const y = amount => min === max ? 87 : 136 - (amount - min) / (max - min) * 98;
    const first = new Date(points[0].date + 'T12:00:00').getTime();
    const last = new Date(points.at(-1).date + 'T12:00:00').getTime();
    const x = point => first === last ? 172 :
      32 + (new Date(point.date + 'T12:00:00').getTime() - first) / (last - first) * 280;
    assert.equal(await page.getAttribute('.app', 'data-mode'), 'detail');
    assert.equal(await page.textContent('.exname'), ex.name);
    assert.equal(await tab(page, '進捗').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('.chart').getAttribute('viewBox'), '0 0 316 175');
    assert.equal(await page.locator('.rhythm').count(), 0);
    const circles = await page.locator('.chart circle.first').evaluateAll(nodes =>
      nodes.map(node => ({
        x: Number(node.getAttribute('cx')), y: Number(node.getAttribute('cy')),
        r: Number(node.getAttribute('r')), fill: node.getAttribute('fill')
      })));
    assert.deepEqual(circles, points.map(point => ({
      x: x(point), y: y(point.value), r: 4,
      fill: point.load === points.at(-1).load ? 'var(--shu)' : 'var(--ai)'
    })));
    assert.deepEqual(await page.locator('.chart circle.other').evaluateAll(nodes =>
      nodes.map(node => ({
        x: Number(node.getAttribute('cx')), y: Number(node.getAttribute('cy')),
        r: Number(node.getAttribute('r')), fill: node.getAttribute('fill')
      }))), points.flatMap(point => point.others.map(amount => ({
      x: x(point), y: y(amount), r: 3, fill: '#B5BECC'
    }))));
    const expectedPaths = [];
    for (let start = 0; start < points.length;) {
      let end = start;
      while (end + 1 < points.length && points[end + 1].load === points[start].load) end++;
      if (end > start) {
        expectedPaths.push('M' + x(points[start]) + ' ' + y(points[start].value) +
          points.slice(start + 1, end + 1).map(point => ' L' + x(point) + ' ' + y(point.value)).join(''));
      }
      start = end + 1;
    }
    assert.deepEqual(await page.locator('.chart path').evaluateAll(nodes =>
      nodes.map(node => node.getAttribute('d'))), expectedPaths);
    const sameLoad = data.sessions.flatMap(session => session.sets)
      .filter(set => set.exerciseId === id && load(data, ex, set) === points.at(-1).load);
    assert.deepEqual(await page.locator('.stat .num').allTextContents(), [
      String(Math.max(...sameLoad.map(set => value(ex, set)))),
      String(points.at(-1).value), String(line(data, id, today).value ?? '—')
    ]);
    assert.deepEqual(await page.locator('.stat > div > p').allTextContents(),
      ['自己ベスト', '前回', 'ライン']);
    const sessions = [...data.sessions].reverse();
    assert.deepEqual(await page.locator('.hist .r').evaluateAll(rows => rows.map(row => row.dataset.date)),
      sessions.map(session => session.date));
    if (id === 'e1') {
      for (const session of sessions) {
        const sets = session.sets.filter(set => set.exerciseId === id);
        const row = page.locator('.hist .r[data-date="' + session.date + '"]');
        assert.equal(await row.locator('.v').textContent(),
          sets.map(set => set.reps).join(' ・ ') + sets.length + 'セット');
        assert.equal(await row.locator('.v b').count(),
          firstSetResult(data, id, session.date, sets[0]).kind === 'clear' ? 1 : 0);
      }
    }
    if (id === 'e2') {
      assert.ok(await page.locator('.chart path.old').count());
      assert.ok(await page.locator('.chart path.now').count());
      assert.match(await page.locator('.chart').textContent(), /黒へ/);
    }
    await principles(page);
    await page.getByRole('button', { name: '‹ 進捗', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'records');
  }
  await backTo(page, 'today');
  assert.deepEqual(errors, []);
  await close();
});
test('body item shows daily points, seven-day average and four-week difference', async () => {
  const data = fixture();
  const { page, errors, close } = await open({ data });
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  const today = localDate(new Date());
  const previous = new Date(today + 'T12:00:00');
  previous.setDate(previous.getDate() - 28);
  const average = bodyAvg7(data.body, today, 'kg');
  const delta = average - bodyAvg7(data.body, localDate(previous), 'kg');
  const row = page.locator('.xc[data-exercise-id=body]');
  assert.deepEqual(await row.locator('.xs .num').allTextContents(),
    [data.body.at(-1).kg.toFixed(1), average.toFixed(1)]);
  assert.deepEqual(await row.locator('.xs > div > small').allTextContents(), ['最新', '7日平均']);
  assert.equal(await row.locator('.pi').count(), 0);
  assert.equal((await row.locator('.spark polyline').getAttribute('points')).split(' ').length,
    Math.min(12, data.body.length));
  await row.click();
  assert.deepEqual(await page.locator('.stat .k').allTextContents(),
    ['最新', '7日平均', '4週間前との差']);
  assert.deepEqual(await page.locator('.stat .num').allTextContents(), [
    data.body.at(-1).kg.toFixed(1), average.toFixed(1),
    (delta > 0 ? '+' : '') + delta.toFixed(1)
  ]);
  assert.equal(await page.locator('.stairs circle').count(), data.body.length);
  assert.equal(await page.locator('.stairs polyline').count(), 1);
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    await principles(page);
  }
  assert.deepEqual(errors, []);
  await close();
});
test('one actual first set is drawn as a point and has no miniature line', async () => {
  const data = fixture();
  data.sessions = [data.sessions[0]];
  data.body = [];
  const { page, errors, close } = await openManual({ data });
  assert.equal(await page.locator('.ln[data-exercise-id=e1] .mini path').count(), 0);
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  const card = page.locator('.xc[data-exercise-id=e1]');
  assert.equal(await card.locator('.spark').count(), 0);
  assert.equal(await card.locator('.spark').count(), 0);
  await card.click();
  assert.equal(await page.locator('.chart circle.first').count(), 1);
  assert.equal(await page.locator('.chart circle.other').count(), 2);
  assert.equal(await page.locator('.chart path').count(), 0);
  assert.equal(await page.locator('.exdots').count(), 0);
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});
test('records empty state keeps its explanation while unread posts belong to the coach tab', async () => {
  const data = fixture();
  data.sessions = [];
  data.body = [];
  const { page, errors, close } = await open({ data });
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  assert.equal(await page.textContent('.h1'), '進捗');
  assert.equal(await page.textContent('.empty b'), 'まだ記録がありません');
  assert.equal(await page.locator('.empty p').count(), 0);
  assert.equal(await page.locator('.rec, .heat, .stat, .see .pill').count(), 0);
  await page.evaluate(() => localStorage.setItem('kintore:posts', JSON.stringify([
    { id: 'unread', at: '2099-01-01', kind: 'finding', text: '新しい発見' }
  ])));
  await manage(page);
  await tab(page, '進捗').click();
  assert.equal(await page.locator('.see .pill').count(), 0);
  assert.equal(await tab(page, 'コーチ').locator('.badge').textContent(), '1');
  await tab(page, 'コーチ').click();
  await historySheet(page);
  assert.equal(await page.locator('.tw .t').textContent(), '新しい発見');
  await closeSheet(page);
  await tab(page, '進捗').click();
  assert.equal(await page.locator('.see .pill').count(), 0);
  assert.equal(await tab(page, 'コーチ').locator('.badge').count(), 0);
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('day sheets edit sets and notes, delete and undo sets, and confirm session deletion', async () => {
  const data = fixture();
  const date = data.sessions.at(-1).date;
  const { page, errors, close } = await open({ data });
  await tab(page, '進捗').click();
  await page.locator('.seg').getByRole('button', { name: '履歴', exact: true }).click();
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    await page.locator('.dc[data-date="' + date + '"] .edit-date').click();
    const token = await page.evaluate(() => window.history.state.sheet);
    await principles(page);
    await sheet(page).locator('.row').first().click();
    assert.equal(await page.locator('dialog[open]').count(), 1);
    assert.equal(await page.evaluate(() => window.history.state.sheet), token);
    await sheet(page).getByRole('button', { name: '腕立て伏せ 1回増やす', exact: true }).click();
    await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
    data.sessions.at(-1).sets[0].reps++;
    assert.equal((await stored(page)).sessions.find(s => s.date === date).sets[0].reps,
      data.sessions.at(-1).sets[0].reps);
    await sheet(page).getByLabel('メモ', { exact: true }).fill('今日は軽い');
    await closeSheet(page);
  }
  await page.locator('.dc[data-date="' + date + '"] .edit-date').click();
  assert.equal(await sheet(page).getByLabel('メモ', { exact: true }).inputValue(), '今日は軽い');
  const before = (await stored(page)).sessions.find(s => s.date === date).sets;
  await sheet(page).locator('.row').first().click();
  await sheet(page).getByRole('button', { name: 'このセットを消す', exact: true }).click();
  assert.equal((await stored(page)).sessions.find(s => s.date === date).sets.length, before.length - 1);
  await sheet(page).getByRole('button', { name: '元に戻す', exact: true }).click();
  assert.deepEqual((await stored(page)).sessions.find(s => s.date === date).sets, before);
  await sheet(page).getByRole('button', { name: 'この日の筋トレを削除', exact: true }).click();
  await page.locator('#confirm-dialog button[value=cancel]').click();
  await page.waitForFunction(() => !document.querySelector('#confirm-dialog').open);
  assert.ok((await stored(page)).sessions.some(s => s.date === date));
  await sheet(page).getByRole('button', { name: 'この日の筋トレを削除', exact: true }).click();
  await page.locator('#confirm-dialog button[value=confirm]').click();
  await page.waitForFunction(d => !JSON.parse(localStorage.getItem('kintore:data')).sessions.some(s => s.date === d), date);
  assert.match(await sheet(page).textContent(), /記録なし/);
  await closeSheet(page);
  await page.reload();
  assert.ok(!(await stored(page)).sessions.some(s => s.date === date));
  assert.deepEqual(errors, []);
  await close();
});
test('coach timeline shows the same posts in time order and marks them read', async () => {
  const posts = [
    { id: 'older-reply', at: '2098-01-01', kind: 'reply', text: '返事', quote: 'メモ' },
    { id: 'newer', at: '2099-01-01', kind: 'reading', text: '読み物',
      source: { title: '資料', url: 'https://example.com' } },
    { id: 'third', at: '2097-01-01', kind: 'finding', text: '発見' }
  ];
  const data = fixture();
  const { page, errors, close } = await open({ data, extra: { 'kintore:posts': posts } });
  assert.equal(await tab(page, 'コーチ').locator('.badge').textContent(), '3');
  await tab(page, 'コーチ').click();
  await historySheet(page);
  assert.deepEqual(await page.locator('.tw .t').allTextContents(), ['読み物', '返事', '発見']);
  assert.equal(await page.locator('.tw .q').textContent(), 'メモ');
  const source = page.locator('.tw .src');
  assert.equal(await source.locator('b').textContent(), '資料');
  assert.equal(await source.textContent(), '資料example.com');
  assert.equal(await source.getAttribute('href'), 'https://example.com/');
  assert.equal(await source.getAttribute('target'), '_blank');
  assert.equal(await source.getAttribute('rel'), 'noopener noreferrer');
  const seen = await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:seen')));
  assert.ok(posts.every(post => seen.includes(post.id)));
  assert.equal(seen.length, posts.length);
  assert.equal(await page.locator('.tw.unread').count(), 3);
  assert.equal(await tab(page, 'コーチ').locator('.badge').count(), 0);
  await principles(page);
  await home(page);
  await tab(page, 'コーチ').click();
  await historySheet(page);
  assert.equal(await page.locator('.tw.unread').count(), 0);
  await home(page);
  assert.equal(await page.locator('.feed > .k').textContent(), '今週');
  assert.equal(await page.locator('.feed .post, .feed .card').count(), 0);
  assert.deepEqual(errors, []);
  await close();
});

test('time training table labels seconds and tracks the current value', async () => {
  const data = fixture();
  const { page, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: ['e3'] }
  } });
  await press(page, '始める').click();
  assert.deepEqual(await page.locator('.sets .hd span').allTextContents(),
    ['セット', '前回(秒)', '目安', '今回(秒)', '']);
  assert.equal(await page.locator('.sets .cur .td').textContent(),
    await page.locator('.counter .num').textContent());
  await press(page, 'プランク 5秒増やす').click();
  assert.equal(await page.locator('.sets .cur .td').textContent(),
    await page.locator('.counter .num').textContent());
  const bigGap = await page.locator('.big').evaluate(big =>
    big.querySelector('small').getBoundingClientRect().left -
    big.querySelector('.num').getBoundingClientRect().right);
  assert.ok(Math.abs(bigGap - 4) < 1);
  await close();
});

test('planned table uses the previous set number and only adds an explicit fourth set', async () => {
  const data = fixture();
  const previous = data.sessions.at(-1).sets.filter(set => set.exerciseId === 'e1');
  const { page, errors, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'template', templateId: 't1' }
  } });
  await page.clock.install();
  await press(page, '始める').click();
  assert.deepEqual(await page.locator('.sets .r .pv').allTextContents(),
    previous.map(set => String(set.reps)));
  assert.deepEqual(await page.locator('.sets .r:not(.cur) .td').allTextContents(), ['—', '—']);
  for (let n = 1; n <= 3; n++) {
    assert.equal(await page.locator('.sets .cur .no').textContent(), String(n));
    assert.equal(await press(page, n + 'セット目を完了').count(), 1);
    await complete(page);
    assert.equal(await page.locator('.sets .done').count(), n);
    await press(page, '休憩を終える').click();
  }
  const before = await stored(page);
  assert.equal(before.sessions.at(-1).sets.length, 3);
  assert.equal(await page.locator('.counter, .sets .cur').count(), 0);
  assert.equal(await page.locator('.jump-next').count(), 1);
  await page.clock.runFor(10000);
  assert.deepEqual((await stored(page)).sessions, before.sessions);
  await principles(page);
  await press(page, '＋ もう1セット').click();
  assert.equal(await page.locator('.sets .cur .no').textContent(), '4');
  assert.equal(await page.locator('.sets .cur .pv').textContent(), '—');
  assert.equal(await page.locator('.counter .num').textContent(),
    String(before.sessions.at(-1).sets.at(-1).reps));
  assert.equal((await stored(page)).sessions.at(-1).sets.length, 3);
  await complete(page);
  assert.equal((await stored(page)).sessions.at(-1).sets.length, 4);
  assert.equal(await page.locator('.jump-next').count(), 1);
  assert.deepEqual(errors, []);
  await close();
});

test('done rows edit during rest, delete without confirmation and undo in place for four seconds', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({ data });
  const time = new Date(localDate(new Date()) + 'T12:00:00');
  await page.clock.install({ time });
  // install() keeps time running; pause before the toast is scheduled.
  await page.clock.pauseAt(new Date(time.getTime() + 60000));
  await press(page, '始める').click();
  await complete(page);
  await page.locator('.sets .done').first().click();
  assert.equal(await sheet(page).getAttribute('aria-label'), '1セット目を直す');
  assert.equal(await page.locator('dialog[open]').count(), 1);
  const oldValue = (await stored(page)).sessions.at(-1).sets[0].reps;
  await sheet(page).getByRole('button', { name: '腕立て伏せ 1回減らす', exact: true }).click();
  assert.equal((await stored(page)).sessions.at(-1).sets[0].reps, oldValue);
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal((await stored(page)).sessions.at(-1).sets[0].reps, oldValue - 1);
  assert.equal(await page.locator('.sets .done .td').textContent(), String(oldValue - 1));
  assert.equal(await page.locator('.restbar').count(), 1);
  await press(page, '休憩を終える').click();
  await complete(page);
  await press(page, '休憩を終える').click();
  await complete(page);
  await press(page, '休憩を終える').click();
  const before = (await stored(page)).sessions.at(-1);
  await page.locator('.sets .done').nth(1).click();
  await sheet(page).getByRole('button', { name: 'このセットを消す', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal(await page.locator('#confirm-dialog[open]').count(), 0);
  assert.match(await page.textContent('#toast'), /2セット目を消しました/);
  assert.deepEqual((await stored(page)).sessions.at(-1).sets,
    before.sets.filter((_, index) => index !== 1));
  await principles(page);
  await page.locator('#toast').getByRole('button', { name: '元に戻す', exact: true }).click();
  assert.deepEqual((await stored(page)).sessions.at(-1).sets, before.sets);
  assert.equal(await page.locator('.press .counter').count(), 0);
  await page.locator('.sets .done').nth(1).click();
  await sheet(page).getByRole('button', { name: 'このセットを消す', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  await page.clock.runFor(3999);
  assert.equal(await page.locator('#toast').isVisible(), true);
  await page.clock.runFor(1);
  assert.equal(await page.locator('#toast').isVisible(), false);
  assert.equal((await stored(page)).sessions.at(-1).sets.length, 2);
  assert.deepEqual(errors, []);
  await close();
});

test('records day rows edit in the same sheet, restore positions and expire inline undo', async () => {
  const data = fixture();
  const date = data.sessions.at(-1).date;
  const { page, errors, close } = await open({ data });
  await page.clock.install();
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  await page.locator('.xc[data-exercise-id=e1]').click();
  await page.locator('.hist .r[data-date="' + date + '"]').click();
  const token = await page.evaluate(() => window.history.state.sheet);
  assert.equal(await sheet(page).locator('.row').count(), 3);
  assert.match(await sheet(page).locator('.row').first().textContent(), /1セット目.*›/);
  await sheet(page).locator('.row').first().click();
  assert.equal(await page.locator('dialog[open]').count(), 1);
  assert.equal(await page.evaluate(() => window.history.state.sheet), token);
  assert.equal(await sheet(page).getAttribute('aria-label'), '1セット目を直す');
  const first = data.sessions.at(-1).sets[0].reps;
  await sheet(page).getByRole('button', { name: '腕立て伏せ 1回増やす', exact: true }).click();
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  assert.equal(await sheet(page).locator('.row').count(), 3);
  assert.equal((await stored(page)).sessions.at(-1).sets[0].reps, first + 1);
  assert.equal(await page.locator('.hist .r').first().locator('.v b').textContent(), String(first + 1));
  const before = (await stored(page)).sessions.at(-1).sets;
  await sheet(page).locator('.row').nth(1).click();
  await sheet(page).getByRole('button', { name: 'このセットを消す', exact: true }).click();
  assert.equal(await sheet(page).locator('.row').count(), 2);
  assert.match(await sheet(page).locator('.restore').textContent(), /2セット目を消しました/);
  assert.equal(await page.locator('dialog[open]').count(), 1);
  assert.equal(await page.evaluate(() => window.history.state.sheet), token);
  await sheet(page).getByRole('button', { name: '元に戻す', exact: true }).click();
  assert.deepEqual((await stored(page)).sessions.at(-1).sets, before);
  await sheet(page).locator('.row').nth(1).click();
  await sheet(page).getByRole('button', { name: 'このセットを消す', exact: true }).click();
  await page.clock.runFor(4000);
  assert.equal(await sheet(page).getByRole('button', { name: '元に戻す', exact: true }).count(), 0);
  await sheet(page).locator('.row').first().click();
  await sheet(page).getByRole('button', { name: 'このセットを消す', exact: true }).click();
  assert.equal(await sheet(page).getByRole('button', { name: '元に戻す', exact: true }).count(), 1);
  await sheet(page).locator('.row').first().click();
  assert.equal(await sheet(page).getByRole('button', { name: '元に戻す', exact: true }).count(), 0);
  await closeSheet(page);
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'detail');
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});
test('deleting the only set removes the empty session and undo restores its position', async () => {
  const data = fixture();
  const date = data.sessions.at(-1).date;
  data.sessions.at(-1).sets = [data.sessions.at(-1).sets[0]];
  const original = structuredClone(data.sessions);
  const { page, errors, close } = await open({ data });
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  await page.locator('.xc[data-exercise-id=e1]').click();
  await page.locator('.hist .r[data-date="' + date + '"]').click();
  await sheet(page).locator('.row').click();
  await sheet(page).getByRole('button', { name: 'このセットを消す', exact: true }).click();
  assert.equal((await stored(page)).sessions.some(session => session.date === date), false);
  assert.equal(await sheet(page).locator('.row').count(), 0);
  await sheet(page).getByRole('button', { name: '元に戻す', exact: true }).click();
  assert.deepEqual((await stored(page)).sessions, original);
  assert.equal(await sheet(page).locator('.row').count(), 1);
  await closeSheet(page);
  assert.deepEqual(errors, []);
  await close();
});
test('band and weight edits save loads and history groups values by load', async () => {
  const data = fixture();
  const date = data.sessions.at(-1).date;
  const { page, errors, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: ['e2'] }
  } });
  await press(page, '始める').click();
  assert.equal(await page.locator('.sets .cur .td small').textContent(), '黒');
  assert.equal(await page.locator('.sets .r .pv small').first().textContent(), '黒');
  await complete(page);
  await page.locator('.sets .done').click();
  await sheet(page).getByRole('button', { name: '赤', exact: true }).click();
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal((await stored(page)).sessions.at(-1).sets[0].bandId, 'r');
  await leaveTraining(page);
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  await page.locator('.xc[data-exercise-id=e2]').click();
  await page.locator('.hist .r[data-date="' + date + '"]').click();
  await sheet(page).locator('.row').first().click();
  await sheet(page).getByRole('button', { name: '赤', exact: true }).click();
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  const changed = (await stored(page)).sessions.find(session => session.date === date)
    .sets.filter(set => set.exerciseId === 'e2');
  assert.equal(changed[0].bandId, 'r');
  assert.equal(changed[1].bandId, 'k');
  assert.equal(await page.locator('.hist .r[data-date="' + date + '"] .v').textContent(),
    '赤 15 ・ 黒 152セット');
  await closeSheet(page);
  assert.deepEqual(errors, []);
  await close();

  const weightData = fixture();
  weightData.exercises[0].type = 'weight';
  weightData.sessions.forEach(session => {
    session.sets.filter(set => set.exerciseId === 'e1').forEach(set => { set.kg = 5; });
  });
  const weight = await openManual({ data: weightData, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: ['e1'] }
  } });
  await press(weight.page, '始める').click();
  await complete(weight.page);
  await weight.page.locator('.sets .done').click();
  await sheet(weight.page).getByRole('button', { name: '重さを増やす', exact: true }).click();
  await sheet(weight.page).getByRole('button', { name: '保存', exact: true }).click();
  await weight.page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal((await stored(weight.page)).sessions.at(-1).sets[0].kg, 5.5);
  assert.equal(await weight.page.locator('.sets .done .td small').textContent(), '5.5kg');
  assert.deepEqual(weight.errors, []);
  await weight.close();
});
test('up suggests the next band without changing the load and compares completed values factually', async () => {
  for (const diff of [-1, 0, 1]) {
    const data = fixture();
    const latest = data.sessions.at(-1);
    latest.sets.filter(set => set.exerciseId === 'e2').forEach((set, index) => {
      set.bandId = 'r';
      set.reps = index === 0 ? 20 : 12;
    });
    const { page, errors, close } = await openManual({ data, extra: {
      'kintore:menu': { kind: 'custom', exerciseIds: ['e2'] }
    } });
    await page.clock.install();
    await press(page, '始める').click();
    assert.equal(await press(page, '赤').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.counter .num').textContent(), '20');
    assert.equal(await page.locator('.slot b').textContent(), '前回20回以上');
    assert.equal(await page.locator('.slot small').textContent(), '黒を検討');
    assert.equal(await page.locator('.lineon, .counter .over, .sets .cur .over, .verdict').count(), 0);
    if (diff) await press(page, 'バンドロウ 1回' + (diff > 0 ? '増やす' : '減らす')).click();
    const before = clearCount(data, 'e2');
    await complete(page);
    assert.equal((await stored(page)).sessions.at(-1).sets[0].bandId, 'r');
    assert.equal(await page.locator('.verdict > .num').textContent(), String(20 + diff));
    assert.equal(await page.locator('.verdict b').textContent(),
      diff > 0 ? '自己ベスト' : diff < 0 ? '前回より −1' : '前回と同じ');
    assert.equal(await page.locator('.verdict small').textContent(),
      diff > 0 ? 'これまで 20回 ・ 前回より +1' : '黒を検討');
    const saved = await stored(page);
    assert.equal(clearCount(saved, 'e2'), before);
    assert.equal(feed(saved, localDate(new Date())).some(item => item.kind === 'clear'), false);
    await press(page, '休憩を終える').click();
    assert.equal(await page.locator('.slot b').textContent(), '2セット目');
    assert.equal(await page.locator('.slot > .num').textContent(), '13');
    assert.equal(await page.locator('.slot small').textContent(), '合計突破まで ' + (13 - diff) + '回');
    await leaveTraining(page);
    assert.match(await page.textContent('.see'), /バンドロウ/);
    assert.deepEqual(errors, []);
    await close();
  }
});

test('changing the first-set load gives a new-load result and is excluded from breakthroughs', async () => {
  for (const up of [false, true]) {
    const data = fixture();
    data.sessions.forEach(session => {
      session.sets.filter(set => set.exerciseId === 'e2').forEach(set => { set.bandId = 'r'; });
    });
    data.sessions.at(-1).sets.filter(set => set.exerciseId === 'e2').forEach(set => {
      set.reps = up ? 20 : 15;
    });
    const previousCount = clearCount(data, 'e2');
    const { page, errors, close } = await openManual({ data, extra: {
      'kintore:menu': { kind: 'custom', exerciseIds: ['e2'] }
    } });
    await page.clock.install();
    await press(page, '始める').click();
    await press(page, '黒').click();
    await press(page, 'バンドロウ 1回増やす').evaluate(button => {
      for (let i = 0; i < 10; i++) button.click();
    });
    assert.equal(await page.locator('.verdict, .counter .over, .sets .cur .over').count(), 0);
    assert.ok(!(await page.textContent('.see')).includes('突破'));
    await complete(page);
    assert.equal(await page.locator('.verdict b').textContent(), '新しい負荷');
    assert.equal(await page.locator('.verdict small').textContent(), '黒の1本目');
    assert.equal(await page.locator('.sets .done .over').count(), 0);
    const saved = await stored(page);
    assert.equal(clearCount(saved, 'e2'), previousCount);
    assert.equal(feed(saved, localDate(new Date())).some(item => item.kind === 'clear'), false);
    await press(page, '休憩を終える').click();
    assert.equal(await page.locator('.slot b').textContent(), '新しい負荷');
    await finishTraining(page);
    assert.doesNotMatch(await page.textContent('.see'), /合計回数|前回より|ライン突破/);
    assert.equal(await page.locator('.sumrow').count(), 1);
    await press(page, 'ホームへ').click();
    await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'today');
    await tab(page, '進捗').click();
    await page.locator('.seg [data-view=analysis]').click();
    await page.locator('.xc[data-exercise-id=e2]').click();
    const today = localDate(new Date());
    assert.equal(await page.locator('.hist .r[data-date="' + today + '"] .v b').count(), 0);
    assert.deepEqual(errors, []);
    await close();
  }
});
test('a short first-set verdict shows the next-day line instead of a carry-forward message', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({ data });
  await page.clock.install();
  await press(page, '始める').click();
  await press(page, '腕立て伏せ 1回減らす').click();
  await complete(page);
  const saved = await stored(page);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const next = line(saved, 'e1', localDate(tomorrow));
  assert.match(await page.locator('.verdict b').textContent(), /^あと\d+$/);
  assert.equal(await page.locator('.verdict small').textContent(), '次回のライン ' + next.value);
  assert.ok(!(await page.textContent('.see')).includes('ラインは次回へ'));
  assert.deepEqual(errors, []);
  await close();
});

test('reload restores exercise, unfinished input, completed sets, notes and the remaining rest', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  await page.clock.install({ time: new Date(localDate(new Date()) + 'T12:00:00') });
  await press(page, '始める').click();
  await press(page, '次 ▶').click();
  await press(page, '赤').click();
  await press(page, 'バンドロウ 1回増やす').click();
  await press(page, 'メモ').click();
  await sheet(page).getByLabel('メモ', { exact: true }).fill('再開するメモ');
  await sheet(page).getByRole('button', { name: '連携時にコーチに送る', exact: true }).click();
  await closeSheet(page);
  const firstValue = await page.locator('.counter .num').textContent();
  const pending = await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:training')));
  assert.equal(pending.training.index, 1);
  assert.equal(pending.training.entries[1].sets[0].bandId, 'r');
  assert.equal(pending.training.note, '再開するメモ');
  assert.equal(pending.training.toCoach, true);
  await page.reload();
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'today');
  await press(page, '続きから').click();
  assert.equal(await page.textContent('.exname'), 'バンドロウ');
  assert.equal(await page.locator('.sets .cur .no').textContent(), '1');
  assert.equal(await page.locator('.counter .num').textContent(), firstValue);
  assert.equal(await press(page, '赤').getAttribute('aria-pressed'), 'true');
  await complete(page);
  await press(page, 'バンドロウ 1回増やす').click();
  const secondValue = await page.locator('.counter .num').textContent();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000));
  await page.clock.runFor(10000);
  const remaining = await page.locator('.restbar .num').textContent();
  const checkpoint = await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:training')));
  const before = await stored(page);
  await page.reload();
  await press(page, '続きから').click();
  assert.equal(await page.textContent('.exname'), 'バンドロウ');
  assert.equal(await page.locator('.sets .cur .no').textContent(), '2');
  assert.equal(await page.locator('.sets .done').count(), 1);
  assert.equal(await page.locator('.counter .num').textContent(), secondValue);
  assert.equal(await page.locator('.restbar .num').textContent(), remaining);
  const restored = await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:training')));
  assert.equal(restored.rest.end, checkpoint.rest.end);
  assert.equal(restored.rest.duration, checkpoint.rest.duration);
  assert.deepEqual((await stored(page)).sessions, before.sessions);
  await page.clock.runFor(80000);
  assert.equal(await page.locator('.restbar').count(), 0);
  await page.reload();
  await press(page, '続きから').click();
  assert.equal(await page.locator('.restbar').count(), 0);
  assert.equal(await page.locator('.sets .cur .no').textContent(), '2');
  await leaveTraining(page);
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:training')), null);
  await page.reload();
  assert.equal(await page.locator('.resume-card').count(), 0);
  assert.equal(await page.locator('.day-score').count(), 1);
  assert.deepEqual(errors, []);
  await close();
});

test('a training checkpoint from another day is discarded on startup', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  await press(page, '始める').click();
  await page.evaluate(() => {
    const checkpoint = JSON.parse(localStorage.getItem('kintore:training'));
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    checkpoint.training.date = [
      yesterday.getFullYear(), String(yesterday.getMonth() + 1).padStart(2, '0'),
      String(yesterday.getDate()).padStart(2, '0')
    ].join('-');
    localStorage.setItem('kintore:training', JSON.stringify(checkpoint));
  });
  await page.reload();
  assert.equal(await press(page, '続きから').count(), 0);
  assert.equal(await press(page, '始める').count(), 1);
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:training')), null);
  assert.deepEqual(errors, []);
  await close();
});

test('a failed complete keeps the set count, counter and rest unchanged and can be retried', async () => {
  for (const duringRest of [false, true]) {
    const { page, errors, close } = await openManual({ data: fixture() });
    await page.clock.install();
    await press(page, '始める').click();
    if (duringRest) await complete(page);
    const before = await stored(page);
    const checkpoint = await page.evaluate(() => localStorage.getItem('kintore:training'));
    const amount = await page.locator('.counter .num').textContent();
    const setNumber = await page.locator('.sets .cur .no').textContent();
    const restText = duringRest ? await page.locator('.restbar .num').textContent() : null;
    await page.evaluate(() => {
      window.originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'kintore:data') throw new DOMException('full', 'QuotaExceededError');
        return window.originalSetItem.call(this, key, value);
      };
    });
    await complete(page);
    assert.equal(await page.textContent('#toast'), '保存できませんでした。もう一度押してください');
    assert.deepEqual(await stored(page), before);
    assert.equal(await page.evaluate(() => localStorage.getItem('kintore:training')), checkpoint);
    assert.equal(await page.locator('.counter .num').textContent(), amount);
    assert.equal(await page.locator('.sets .cur .no').textContent(), setNumber);
    assert.equal(await page.locator('.sets .done').count(), duringRest ? 1 : 0);
    if (duringRest) assert.equal(await page.locator('.restbar .num').textContent(), restText);
    else assert.equal(await page.locator('.restbar, .verdict').count(), 0);
    await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
    await complete(page);
    const saved = await stored(page);
    const session = saved.sessions.find(session => session.date === localDate(new Date()));
    assert.equal(session.sets.length, duringRest ? 2 : 1);
    assert.equal(session.sets.at(-1).reps, Number(amount));
    assert.deepEqual(errors, []);
    await close();
  }
});

test('failed set edits and deletions keep the current sheet and saved record until retry', async () => {
  for (const context of ['training', 'records']) {
    const data = fixture();
    const { page, errors, close } = await openManual({ data });
    await page.clock.install();
    if (context === 'training') {
      await press(page, '始める').click();
      await complete(page);
      await page.locator('.sets .done').click();
    } else {
      await tab(page, '進捗').click();
      await page.locator('.seg [data-view=analysis]').click();
      await page.locator('.xc[data-exercise-id=e1]').click();
      await page.locator('.hist .r').first().click();
      await sheet(page).locator('.row').first().click();
    }
    const before = await stored(page);
    await sheet(page).getByRole('button', { name: '腕立て伏せ 1回増やす', exact: true }).click();
    const amount = await sheet(page).locator('.counter .num').textContent();
    await page.evaluate(() => {
      window.originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'kintore:data') throw new Error('full');
        return window.originalSetItem.call(this, key, value);
      };
    });
    await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
    assert.equal(await sheet(page).getAttribute('aria-label'), '1セット目を直す');
    assert.equal(await sheet(page).locator('.counter .num').textContent(), amount);
    assert.deepEqual(await stored(page), before);
    assert.equal(await page.textContent('#toast'), '保存できませんでした。もう一度押してください');
    await sheet(page).getByRole('button', { name: 'このセットを消す', exact: true }).click();
    assert.equal(await sheet(page).getAttribute('aria-label'), '1セット目を直す');
    assert.deepEqual(await stored(page), before);
    assert.equal(await page.textContent('#toast'), '保存できませんでした。もう一度押してください');
    await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
    await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
    if (context === 'training') {
      await page.waitForFunction(() => !window.history.state?.sheet);
      assert.equal(await page.locator('.sets .done .td').textContent(), amount);
    } else {
      assert.equal(await sheet(page).locator('.row').count(), 3);
      assert.match(await sheet(page).locator('.row').first().textContent(), new RegExp(amount));
    }
    assert.deepEqual(errors, []);
    await close();
  }
});
test('direct counters select all, clamp on Enter, commit on blur and cancel on Escape', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  await press(page, '始める').click();
  const original = await page.locator('.counter .num').textContent();
  await page.locator('.counter .num').click();
  const input = page.locator('.counter input');
  assert.equal(await input.getAttribute('inputmode'), 'numeric');
  assert.deepEqual(await input.evaluate(node => [node.selectionStart, node.selectionEnd]),
    [0, original.length]);
  await input.fill('999');
  await input.press('Enter');
  assert.equal(await page.locator('.counter .num').textContent(), '200');
  await page.locator('.counter .num').click();
  await input.fill('37');
  await input.press('Escape');
  assert.equal(await page.locator('.counter .num').textContent(), '200');
  await page.locator('.counter .num').click();
  await input.fill('not a number');
  await input.press('Enter');
  assert.equal(await page.locator('.counter .num').textContent(), '200');
  await page.locator('.counter .num').click();
  await input.fill('-8');
  await input.press('Enter');
  assert.equal(await page.locator('.counter .num').textContent(), '0');
  await page.locator('.counter .num').click();
  await input.fill('12.7');
  await complete(page);
  assert.equal((await stored(page)).sessions.at(-1).sets[0].reps, 13);
  await page.locator('.sets .done').click();
  await sheet(page).locator('.counter .num').click();
  await sheet(page).locator('.counter input').fill('19');
  await sheet(page).locator('.counter input').press('Escape');
  assert.equal(await sheet(page).isVisible(), true);
  assert.equal(await sheet(page).locator('.counter .num').textContent(), '13');
  await sheet(page).locator('.counter .num').click();
  await sheet(page).locator('.counter input').fill('18');
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  assert.equal((await stored(page)).sessions.at(-1).sets[0].reps, 18);
  await page.waitForFunction(() => !window.history.state?.sheet);
  await press(page, '休憩を終える').click();
  await press(page, '次 ▶').click();
  await press(page, '次 ▶').click();
  await page.locator('.counter .num').click();
  await input.fill('47');
  await input.press('Enter');
  assert.equal(await page.locator('.counter .num').textContent(), '47');
  await page.locator('.counter .num').click();
  await input.fill('601');
  await input.press('Enter');
  assert.equal(await page.locator('.counter .num').textContent(), '600');
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('weight direct input accepts decimals, rounds and clamps without losing the complete click', async () => {
  const data = fixture();
  data.exercises.push({ id: 'ew', name: 'ダンベル', type: 'weight', part: '腕', nextId: null, archived: false });
  const { page, errors, close } = await openManual({ data,
    extra: { 'kintore:menu': { kind: 'custom', exerciseIds: ['ew'] } } });
  await press(page, '始める').click();
  await page.locator('.stepper .num').click();
  const input = page.locator('.stepper input');
  assert.equal(await input.getAttribute('inputmode'), 'decimal');
  await input.fill('900');
  await input.press('Enter');
  assert.match(await page.locator('.stepper .num').textContent(), /^500/);
  await page.locator('.stepper .num').click();
  await input.fill('12.54');
  await input.press('Enter');
  assert.match(await page.locator('.stepper .num').textContent(), /^12.5/);
  await page.locator('.stepper .num').click();
  await input.fill('12.5');
  await complete(page);
  assert.equal((await stored(page)).sessions.at(-1).sets[0].kg, 12.5);
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('by-day records include training, light, rest and body-only dates and remember the view', async () => {
  const data = fixture();
  data.sessions.at(-1).light = true;
  const bodyOnly = data.body.find(entry => !data.sessions.some(s => s.date === entry.date) &&
    !data.skips.some(s => s.date === entry.date));
  bodyOnly.kg = 67.83;
  const { page, errors, close } = await open({ data });
  await page.setViewportSize({ width: 360, height: 760 });
  await tab(page, '進捗').click();
  assert.equal(await pill(page, '日付から探す').count(), 0);
  await page.locator('.seg').getByRole('button', { name: '履歴', exact: true }).click();
  const expected = [...new Set([...data.sessions.map(s => s.date),
    ...data.skips.map(s => s.date), ...data.body.map(b => b.date)])].sort().reverse();
  assert.deepEqual(await page.locator('.dc, .rest').evaluateAll(rows => rows.map(row => row.dataset.date)), expected);
  const latest = page.locator('.dc[data-date="' + data.sessions.at(-1).date + '"]');
  assert.equal(await latest.locator('.top').textContent(), '3種目 ・ 6セット ・ 軽め');
  assert.deepEqual(await latest.locator('summary > span:first-child').allTextContents(),
    ['腕立て伏せ', 'バンドロウ', 'プランク']);
  assert.equal(await latest.locator('summary small').nth(2).textContent(), '黒');
  assert.match(await latest.locator('summary').last().textContent(), /秒/);
  const restRow = page.locator('.dc[data-date="' + data.skips[0].date + '"]');
  assert.equal(await restRow.locator('.top').textContent(), '3種目 ・ 6セット ・ 休み');
  await restRow.locator('.edit-date').click();
  assert.ok((await sheet(page).textContent()).includes('休み（風邪）'));
  await closeSheet(page);
  const bodyRow = page.locator('.rest[data-date="' + bodyOnly.date + '"]');
  assert.ok((await bodyRow.textContent()).endsWith('体重 67.8kg'));
  assert.equal((await stored(page)).body.find(entry => entry.date === bodyOnly.date).kg, 67.83);
  await bodyRow.click();
  assert.ok((await sheet(page).textContent()).includes('体重 67.8kg'));
  assert.ok(!(await sheet(page).textContent()).includes('67.83'));
  await closeSheet(page);
  await principles(page);
  await page.reload();
  await tab(page, '進捗').click();
  assert.equal(await page.locator('.seg .on').textContent(), '履歴');
  assert.equal(await page.locator('.dc, .rest').count(), expected.length);
  await page.locator('.seg').getByRole('button', { name: '分析', exact: true }).click();
  assert.equal(await page.locator('.rhythm-bar').count(), 12);
  assert.ok(await page.locator('.xc').count());
  assert.deepEqual(errors, []);
  await close();
});
test('past-day entry creates no empty session and adds, edits and repeats sets on that date', async () => {
  const data = fixture();
  data.sessions = [];
  const { page, errors, close } = await open({ data });
  await tab(page, '進捗').click();
  await page.locator('.seg').getByRole('button', { name: '履歴', exact: true }).click();
  await pill(page, '＋ 過去の日').click();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const date = localDate(yesterday);
  assert.equal(await sheet(page).locator('input[type=date]').inputValue(), date);
  assert.equal(await sheet(page).locator('input[type=date]').getAttribute('max'), date);
  await sheet(page).locator('input[type=date]').fill(localDate(new Date()));
  assert.equal(await sheet(page).getByRole('button', { name: '決定', exact: true }).isDisabled(), true);
  await sheet(page).locator('input[type=date]').fill(date);
  await sheet(page).getByRole('button', { name: '決定', exact: true }).click();
  assert.equal((await stored(page)).sessions.length, 0);
  const token = await page.evaluate(() => window.history.state.sheet);
  await sheet(page).getByRole('button', { name: '＋ 種目を足す', exact: true }).click();
  await sheet(page).locator('.row').filter({ hasText: '腕立て伏せ' }).click();
  assert.equal((await stored(page)).sessions[0].date, date);
  assert.equal((await stored(page)).sessions[0].light, false);
  await sheet(page).locator('.counter .num').click();
  await sheet(page).locator('.counter input').fill('23');
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  assert.equal(await page.evaluate(() => window.history.state.sheet), token);
  assert.equal(await page.locator('dialog[open]').count(), 1);
  assert.equal((await stored(page)).sessions[0].sets[0].reps, 23);
  await sheet(page).getByRole('button', { name: '＋ セット', exact: true }).click();
  assert.equal(await sheet(page).locator('.counter .num').textContent(), '23');
  assert.equal((await stored(page)).sessions[0].sets.length, 2);
  await sheet(page).locator('.counter .num').click();
  await sheet(page).locator('.counter input').fill('17');
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  assert.deepEqual((await stored(page)).sessions[0].sets.map(set => set.reps), [23, 17]);
  await closeSheet(page);
  assert.equal(await page.locator('.dc[data-date="' + date + '"] summary > span:not(:first-child)').allTextContents().then(v => v.slice(0,2).join('・')), '23・17');
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});
test('failed past-day additions keep the picker open and create no session', async () => {
  const data = fixture();
  data.sessions = [];
  const { page, errors, close } = await open({ data });
  await tab(page, '進捗').click();
  await page.locator('.seg').getByRole('button', { name: '履歴', exact: true }).click();
  await pill(page, '＋ 過去の日').click();
  await sheet(page).getByRole('button', { name: '決定', exact: true }).click();
  await sheet(page).getByRole('button', { name: '＋ 種目を足す', exact: true }).click();
  await page.evaluate(() => {
    window.originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'kintore:data') throw new Error('full');
      return window.originalSetItem.call(this, key, value);
    };
  });
  await sheet(page).locator('.row').filter({ hasText: '腕立て伏せ' }).click();
  assert.equal((await stored(page)).sessions.length, 0);
  assert.equal(await sheet(page).getAttribute('aria-label'), '種目を足す');
  assert.equal(await page.textContent('#toast'), '保存できませんでした。もう一度押してください');
  await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
  await sheet(page).locator('.row').filter({ hasText: '腕立て伏せ' }).click();
  assert.equal((await stored(page)).sessions.length, 1);
  assert.equal(await sheet(page).getAttribute('aria-label'), '1セット目を直す');
  assert.deepEqual(errors, []);
  await close();
});
test('body rows fill the paper, edit kg while retaining waist, delete without confirmation and undo', async () => {
  const data = fixture();
  const original = structuredClone(data.body);
  const latest = data.body.at(-1);
  const { page, errors, close } = await open({ data });
  await page.setViewportSize({ width: 360, height: 760 });
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  await page.locator('.xc[data-exercise-id=body]').click();
  assert.deepEqual(await page.locator('.bl').evaluateAll(rows => rows.map(row => row.dataset.date)),
    data.body.map(entry => entry.date).sort().reverse());
  const bounds = await page.locator('.hist').evaluate(list => {
    const paper = list.closest('.see');
    const rect = paper.getBoundingClientRect();
    const style = getComputedStyle(paper);
    return {
      left: rect.left + parseFloat(style.paddingLeft),
      right: rect.right - parseFloat(style.paddingRight),
      rows: [...list.querySelectorAll('.bl')].map(row => {
        const box = row.getBoundingClientRect();
        return { left: box.left, right: box.right };
      })
    };
  });
  for (const row of bounds.rows) {
    assert.ok(Math.abs(row.left - bounds.left) <= 1, 'body row must start at the paper content edge');
    assert.ok(Math.abs(row.right - bounds.right) <= 1, 'body row must reach the paper content edge');
  }
  await page.locator('.bl').first().click();
  await sheet(page).locator('.big .num').click();
  await sheet(page).locator('.big input').fill('67.8');
  await sheet(page).getByRole('button', { name: '保存', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  const updated = (await stored(page)).body.find(entry => entry.date === latest.date);
  assert.equal(updated.kg, 67.8);
  assert.equal(updated.waist, latest.waist);
  await page.locator('.bl').first().click();
  await sheet(page).getByRole('button', { name: 'この日の体重を消す', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal((await stored(page)).body.length, original.length - 1);
  assert.equal(await page.locator('#confirm-dialog[open]').count(), 0);
  await page.locator('#toast').getByRole('button', { name: '元に戻す', exact: true }).click();
  const restored = (await stored(page)).body;
  assert.deepEqual(restored, original.map(entry => entry.date === latest.date ? { ...entry, kg: 67.8 } : entry));
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});
test('summary shows each exercise and its actual previous sets, PR badges and first-time copy', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({ data,
    extra: { 'kintore:menu': { kind: 'custom', exerciseIds: ['e1', 'e4'] } } });
  await press(page, '始める').click();
  await page.locator('.counter .num').click();
  await page.locator('.counter input').fill('200');
  await complete(page);
  await press(page, '休憩を終える').click();
  await press(page, '次 ▶').click();
  await complete(page);
  await press(page, '休憩を終える').click();
  await finishTraining(page);
  const rows = page.locator('.sumrow');
  assert.equal(await rows.count(), 2);
  assert.equal(await rows.nth(0).locator('.n').textContent(), '腕立て伏せ自己ベスト突破');
  assert.equal(await rows.nth(0).locator('tr').nth(1).locator('td').last().textContent(), '200');
  assert.equal(await rows.nth(0).locator('.next-target').count(), 1);
  assert.equal(await rows.nth(0).locator('td').first().textContent(), '200');
  const previous = data.sessions.at(-1).sets.filter(set => set.exerciseId === 'e1').map(set => set.reps).join(' ・ ');
  assert.equal(await rows.nth(0).locator('tr').last().locator('td').allTextContents().then(v => v.slice(0,-1).join(' ・ ')), previous);
  assert.equal(await rows.nth(1).locator('.compare-head strong').textContent(), '初回');
  assert.equal(await rows.nth(1).locator('em').count(), 0);
  assert.doesNotMatch(await page.textContent('.see'), /合計回数|前回より|ライン突破/);
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('summary compares totals only when the set count and the load match the previous session', async () => {
  for (const count of [3, 1]) {
    const data = fixture();
    data.sessions = [{ id: 'old', date: '2026-01-05', light: false, note: '',
      sets: [10, 8, 6].map(reps => ({ exerciseId: 'e1', reps })) }];
    const { page, errors, close } = await openManual({ data,
      extra: { 'kintore:menu': { kind: 'custom', exerciseIds: ['e1'] } } });
    await press(page, '始める').click();
    await page.locator('.counter .num').click();
    await page.locator('.counter input').fill('11');
    for (let index = 0; index < count; index++) {
      await complete(page);
      await press(page, '休憩を終える').click();
    }
    await finishTraining(page);
    const row = page.locator('.sumrow');
    assert.equal(await row.locator('tr').nth(1).locator('td').allTextContents().then(v => v.slice(0,count).join(' ・ ')), count === 3 ? '11 ・ 8 ・ 6' : '11');
    assert.equal(await row.locator('.compare-head strong').textContent(), count === 3 ? '＋1回' : 'セット数変更');
    assert.match(await row.locator('.next-target').textContent(), /^次回 [0-9]+回$/);
    assert.equal(await row.locator('.stamp').textContent(), '突破');
    assert.deepEqual(errors, []);
    await close();
  }
});

test('top finish counts remaining work from every exercise and saves only completed sets', async () => {
  for (const index of [0, 1, 2]) {
    const { page, errors, close } = await openManual({ data: fixture() });
    await page.clock.install();
    await press(page, '始める').click();
    await page.locator('.tr-top .end').click();
    assert.equal(await sheet(page).getAttribute('aria-label'), '残り6セット');
    assert.equal(await sheet(page).locator('.jl').count(), 3);
    await sheet(page).getByRole('button', { name: '続ける', exact: true }).click();
    await page.waitForFunction(() => !window.history.state?.sheet);
    await complete(page);
    await page.locator('.tr-top .prog').click();
    assert.equal(await sheet(page).getAttribute('aria-label'), '今日の種目');
    assert.deepEqual(await sheet(page).locator('.jl .c').allTextContents(), ['1 / 3', '0 / 2', '0 / 1']);
    await sheet(page).locator('.jl').nth(index).click();
    await page.waitForFunction(() => !window.history.state?.sheet);
    const before = await stored(page);
    await page.locator('.tr-top .end').click();
    assert.equal(await sheet(page).getAttribute('aria-label'), '残り5セット');
    assert.equal(await sheet(page).locator('.jl').count(), 3);
    await principles(page);
    await page.evaluate(() => window.history.back());
    await page.waitForFunction(() => !window.history.state?.sheet);
    assert.equal(await page.getAttribute('.app', 'data-mode'), 'train');
    await finishTraining(page);
    assert.equal(await page.locator('dialog[open], .restbar').count(), 0);
    assert.deepEqual((await stored(page)).sessions, before.sessions);
    assert.equal((await stored(page)).sessions.at(-1).sets.length, 1);
    await backTo(page, 'today');
    assert.equal(await page.evaluate(() => localStorage.getItem('kintore:training')), null);
    assert.equal(await page.locator('.day-score').count(), 1);
    assert.deepEqual(errors, []);
    await close();
  }
});

test('finishing before any set creates no session', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({ data });
  await press(page, '始める').click();
  await finishTraining(page);
  assert.deepEqual((await stored(page)).sessions, data.sessions);
  assert.equal(await page.locator('.sumrow').count(), 0);
  await press(page, 'ホームへ').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'today');
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:training')), null);
  assert.deepEqual(errors, []);
  await close();
});

test('exercise list jumps, shows completion and adds at the end; all planned work finishes directly', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  await startLight(page);
  await complete(page);
  await press(page, '休憩を終える').click();
  await page.locator('.tr-top .prog').click();
  assert.equal(await sheet(page).locator('.jl.done').count(), 1);
  assert.deepEqual(await sheet(page).locator('.jl .c').allTextContents(), ['1 / 1', '0 / 1', '0 / 1']);
  await sheet(page).locator('.jl[data-exercise-id=e3]').click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal(await page.textContent('.exname'), 'プランク');
  assert.equal(await press(page, '終了').count(), 0);
  await complete(page);
  await press(page, '休憩を終える').click();
  await page.locator('.tr-top .prog').click();
  await sheet(page).locator('.jl[data-exercise-id=e2]').click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  await page.locator('.tr-top .prog').click();
  assert.equal(await sheet(page).locator('.jl[aria-current] .c').textContent(), '0 / 1');
  await sheet(page).getByRole('button', { name: '＋ 種目を足す', exact: true }).click();
  await sheet(page).getByRole('button', { name: '足上げ腕立て', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal(await page.textContent('.exname'), '足上げ腕立て');
  await complete(page);
  await press(page, '休憩を終える').click();
  await page.locator('.tr-top .prog').click();
  assert.deepEqual(await sheet(page).locator('.jl').evaluateAll(rows => rows.map(row => row.dataset.exerciseId)),
    ['e1', 'e2', 'e3', 'e4']);
  await sheet(page).locator('.jl[data-exercise-id=e2]').click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  await complete(page);
  const before = await stored(page);
  await page.locator('.tr-top .end').click();
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'summary');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.deepEqual((await stored(page)).sessions, before.sessions);
  assert.equal(before.sessions.at(-1).sets.length, 4);
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('instant PR requires more than the same-load maximum and shares the BREAK animation with the line result', async () => {
  for (const [bandId, reps, best] of [['r', 18, false], ['r', 19, true], ['k', 19, false]]) {
    const data = fixture();
    data.sessions = [{ ...data.sessions.at(-1), sets: [
      { exerciseId: 'e2', reps: 12, bandId: 'r' },
      { exerciseId: 'e2', reps: 18, bandId: 'r' }
    ] }];
    const { page, errors, close } = await openManual({ data,
      extra: { 'kintore:menu': { kind: 'custom', exerciseIds: ['e2'] } } });
    await page.clock.install();
    await page.evaluate(() => {
      window.vibrations = [];
      navigator.vibrate = value => { window.vibrations.push(value); return true; };
    });
    await press(page, '始める').click();
    await press(page, bandId === 'r' ? '赤' : '黒').click();
    await page.locator('.counter .num').click();
    await page.locator('.counter input').fill(String(reps));
    await page.locator('.counter input').press('Enter');
    assert.equal(await page.locator('.verdict').count(), 0);
    await complete(page);
    assert.equal(await page.locator('.verdict.pr').count(), best ? 1 : 0);
    assert.equal(await page.locator('.verdict b').textContent(),
      best ? '自己ベスト' : bandId === 'k' ? '新しい負荷' : '突破');
    assert.equal(await page.locator('.shoutfx').count(), bandId === 'k' ? 0 : 1);
    if (best) {
      assert.equal(await page.locator('.verdict > .num').textContent(), '19');
      assert.equal(await page.locator('.verdict small').textContent(), 'これまで 18回 ・ ライン突破');
      assert.deepEqual(await page.evaluate(() => window.vibrations), [[80, 60, 160]]);
    }
    if (bandId === 'r') {
      assert.equal(await page.locator('.shoutfx svg').getAttribute('aria-label'), 'BREAK!');
      assert.equal((await page.locator('.shoutfx b').textContent()).includes('自己ベスト'), best);
      await page.clock.runFor(2200);
      assert.equal(await page.locator('.shoutfx').count(), 0);
    }
    assert.equal((await stored(page)).sessions.at(-1).sets[0].reps, reps);
    assert.deepEqual(errors, []);
    await close();
  }
});

test('later sets can set a PR and must also beat completed sets from today', async () => {
  const data = fixture();
  data.sessions = [{ ...data.sessions.at(-1), sets: [
    { exerciseId: 'e2', reps: 12, bandId: 'r' },
    { exerciseId: 'e2', reps: 18, bandId: 'r' }
  ] }];
  const { page, errors, close } = await openManual({ data,
    extra: { 'kintore:menu': { kind: 'custom', exerciseIds: ['e2'] } } });
  await page.clock.install();
  await press(page, '始める').click();
  await complete(page);
  assert.equal(await page.locator('.verdict.pr').count(), 0);
  await press(page, '休憩を終える').click();
  await page.locator('.counter .num').click();
  await page.locator('.counter input').fill('19');
  await page.locator('.counter input').press('Enter');
  await complete(page);
  assert.equal(await page.locator('.verdict.pr b').textContent(), '自己ベスト');
  assert.equal(await page.locator('.verdict small').textContent(), 'これまで 18回');
  await press(page, '休憩を終える').click();
  await press(page, '＋ もう1セット').click();
  await complete(page);
  assert.equal(await page.locator('.verdict').count(), 0);
  await press(page, '休憩を終える').click();
  await press(page, '＋ もう1セット').click();
  await press(page, 'バンドロウ 1回増やす').click();
  await complete(page);
  assert.equal(await page.locator('.verdict.pr > .num').textContent(), '20');
  assert.equal(await page.locator('.verdict small').textContent(), 'これまで 19回');
  assert.deepEqual((await stored(page)).sessions.at(-1).sets.map(set => set.reps), [12, 19, 19, 20]);
  assert.deepEqual(errors, []);
  await close();
});

test('coach timeline merges posts, own writing and sent training memos as actual instants', async () => {
  const data = fixture(new Date('2026-10-21T12:00:00'));
  data.messages = [{ id: 'm1', at: '2026-10-21T08:00:00Z', text: '自分の相談' }];
  data.sessions.at(-1).date = '2026-10-21';
  data.sessions.at(-1).note = '送ったメモ';
  data.sessions.at(-1).toCoach = true;
  data.sessions.at(-2).note = '送らないメモ';
  data.sessions.at(-2).toCoach = false;
  data.sessions.at(-3).note = '   ';
  data.sessions.at(-3).toCoach = true;
  const posts = [
    { id: 'reading', at: '2026-10-21T07:23:00+09:00', kind: 'reading', text: '読む記事' },
    { id: 'reply', at: '2026-10-20T23:00:00Z', kind: 'reply', ref: [data.sessions.at(-1).id], text: '相談への返信', quote: '引用した相談' },
    { id: 'weekly', at: '2026-10-19', kind: 'weekly', text: '今週のまとめ' },
    { id: 'finding', at: '2026-10-18', kind: 'finding', text: '気付いたこと' }
  ];
  const { page, errors, close } = await open({ timezoneId: 'UTC', github: { owner: 'me', repo: 'data', token: 't' }, data, extra: { 'kintore:posts': posts } });
  await page.clock.install({ time: new Date('2026-10-21T12:00:00Z') });
  await tab(page, 'コーチ').click();
  assert.equal(await page.locator('.see.list .h1').textContent(), 'コーチ');
  await historySheet(page);
  assert.deepEqual(await page.locator('.tw .t').allTextContents(),
    ['自分の相談', '送ったメモ', '相談への返信', '読む記事', '今週のまとめ', '気付いたこと']);
  assert.deepEqual(await page.locator('.tw .av').allTextContents(), ['自分', '自分', '', '', '', '']);
  assert.equal(await page.locator('.tw .av.me').count(), 2);
  assert.equal(await page.locator('.tw .av.mark svg').count(), 4);
  assert.deepEqual(await page.locator('.tw .who').evaluateAll(nodes =>
    nodes.map(node => node.firstChild.textContent)), ['自分', '自分', 'コーチ', 'コーチ', 'コーチ', 'コーチ']);
  assert.deepEqual(await page.locator('.tw .tag').allTextContents(), ['返信', '読み物', '週のまとめ', '発見']);
  assert.equal(await page.locator('.tw .q').textContent(), '引用した相談');
  assert.equal(await page.locator('.tw').nth(1).locator('.who small').textContent(), '今日 ・ トレーニングのメモ');
  assert.equal(await page.locator('.tl .note').count(), 1);
  assert.equal(await page.locator('.tl > .tw + .note').textContent(), '返事は明日の朝 7:22 ごろ届きます');
  assert.equal(await page.locator('.tl > :nth-child(2)').getAttribute('class'), 'note');
  assert.deepEqual((await stored(page)).sessions, data.sessions);
  assert.deepEqual(errors, []);
  await close();
});
test('coach writing trims, prepends and persists messages without sending whitespace or vibrating', async () => {
  const data = fixture();
  data.messages = [{ id: 'old', at: '2026-10-19T12:00:00Z', text: '前の相談' }];
  const { page, errors, close } = await open({ github: { owner: 'me', repo: 'data', token: 't' }, data });
  const now = new Date('2026-10-21T12:00:00Z');
  await page.clock.install({ time: now });
  await page.clock.setFixedTime(now);
  await page.evaluate(() => {
    window.vibrations = [];
    navigator.vibrate = value => { window.vibrations.push(value); return true; };
  });
  await tab(page, 'コーチ').click();
  const input = page.locator('.press.compose textarea');
  const send = press(page, '送る');
  assert.equal(await input.getAttribute('placeholder'), 'コーチに書く…');
  assert.equal(await input.getAttribute('maxlength'), '1000');
  assert.ok(await send.isDisabled());
  await input.fill('   　  ');
  assert.ok(await send.isDisabled());
  assert.deepEqual((await stored(page)).messages, data.messages);
  await input.fill('  次の種目を相談したい  ');
  assert.equal(await input.evaluate(node => getComputedStyle(node).color), 'rgb(255, 255, 255)');
  assert.equal(await input.evaluate(node => getComputedStyle(node, '::placeholder').color), 'rgb(143, 160, 191)');
  assert.equal(await send.isDisabled(), false);
  await send.click();
  const messages = (await stored(page)).messages;
  assert.equal(messages.length, 2);
  assert.match(messages[0].id, /^m_[a-z0-9]{8}$/);
  assert.equal(messages[0].at, now.toISOString());
  assert.equal(messages[0].text, '次の種目を相談したい');
  assert.deepEqual(messages[1], data.messages[0]);
  await historySheet(page);
  assert.equal(await page.locator('.tw .t').first().textContent(), messages[0].text);
  assert.equal(await page.locator('.tw .who small').first().textContent(), 'いま');
  assert.equal(await input.inputValue(), '');
  assert.ok(await send.isDisabled());
  assert.deepEqual(await page.evaluate(() => window.vibrations), []);
  await page.reload();
  await tab(page, 'コーチ').click();
  assert.deepEqual((await stored(page)).messages, messages);
  await historySheet(page);
  assert.equal(await page.locator('.tw .t').first().textContent(), messages[0].text);
  assert.deepEqual(errors, []);
  await close();
});

test('home card previews the newest unread coach post and opens the coach tab', async () => {
  const posts = [
    { id: 'old', at: '2026-10-19', kind: 'reply', text: '前の返信' },
    { id: 'newest', at: '2026-10-21T07:23:00Z', kind: 'reading', text: '新しい読み物' },
    { id: 'seen', at: '2026-10-21T09:00:00Z', kind: 'finding', text: '読んだ発見' }
  ];
  const { page, errors, close } = await open({ timezoneId: 'UTC', data: fixture(), extra: {
    'kintore:posts': posts, 'kintore:seen': ['seen']
  } });
  await page.clock.install({ time: new Date('2026-10-21T12:00:00Z') });
  await page.reload();
  await home(page);
  assert.equal(await tab(page, 'コーチ').locator('.badge').textContent(), '2');
  assert.equal(await page.locator('.feed .card').count(), 1);
  assert.equal(await page.locator('.week + .card + .quick').count(), 1);
  assert.equal(await page.locator('.card .av.mark svg').count(), 1);
  assert.equal(await page.locator('.card .who').evaluate(node => node.firstChild.textContent), 'コーチ');
  assert.equal(await page.locator('.card .who small').textContent(), '今日 7:23 ・ 読み物');
  assert.equal(await page.locator('.card .preview').textContent(), '新しい読み物');
  assert.equal(await page.locator('.card .preview').evaluate(node =>
    getComputedStyle(node).webkitLineClamp), '2');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:seen'))), ['seen']);
  await page.locator('.card').click();
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'coach');
  assert.equal(await tab(page, 'コーチ').getAttribute('aria-current'), 'page');
  await historySheet(page);
  assert.equal(await page.locator('.tw.unread').count(), 2);
  assert.equal(await tab(page, 'コーチ').locator('.badge').count(), 0);
  await home(page);
  assert.equal(await page.locator('.card').count(), 0);
  await tab(page, 'コーチ').click();
  await historySheet(page);
  assert.equal(await page.locator('.tw.unread').count(), 0);
  await page.reload();
  assert.equal(await page.locator('.card, .tabs .badge').count(), 0);
  assert.deepEqual(errors, []);
  await close();
});
test('coming back to the app fetches new coach posts without reopening it', async () => {
  const { page, api, errors, close } = await open({ data: fixture(),
    github: { owner: 'me', repo: 'data', token: 't' } });
  const now = new Date();
  await page.clock.install({ time: now });
  await page.reload();
  await tab(page, 'コーチ').click();
  api.posts = [{ id: 'later', at: now.toISOString(), kind: 'reply', text: 'あとで届いた返信', quote: 'q' }];
  await page.clock.setFixedTime(new Date(now.getTime() + 120000));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.querySelector('.coach-link b'));
  await historySheet(page);
  await page.waitForFunction(() => document.querySelector('.tw .t')?.textContent === 'あとで届いた返信');
  assert.deepEqual(errors, []);
  await close();
});

test('coach waiting note uses the next morning and disappears when a fetched reply references the message', async () => {
  const data = fixture();
  const now = new Date();
  now.setHours(6, 0, 0, 0);
  data.messages = [{ id: 'm1', at: new Date(now.getTime() - 3600000).toISOString(), text: '朝の相談' }];
  const { page, api, errors, close } = await open({ data,
    github: { owner: 'me', repo: 'data', token: 't' } });
  await page.clock.install({ time: now });
  await page.reload();
  await tab(page, 'コーチ').click();
  await historySheet(page);
  assert.equal(await page.locator('.tl .note').textContent(), '返事は今日の朝 7:22 ごろ届きます');
  await closeSheet(page);
  now.setHours(12);
  await page.clock.setFixedTime(now);
  await tab(page, '進捗').click();
  await Promise.all([
    page.waitForResponse(response => response.url().endsWith('posts.json')),
    tab(page, 'コーチ').click()
  ]);
  await historySheet(page);
  assert.equal(await page.locator('.tl .note').textContent(), '返事は明日の朝 7:22 ごろ届きます');
  api.posts = [{ id: 'answer', at: new Date(now.getTime() - 60000).toISOString(),
    kind: 'reply', ref: ['m1'], text: '届いた返信', quote: '朝の相談' }];
  await closeSheet(page);
  await page.clock.setFixedTime(new Date(now.getTime() + 600001));
  await tab(page, '進捗').click();
  await tab(page, 'コーチ').click();
  await page.waitForFunction(() => document.querySelector('.coach-link b'));
  await historySheet(page);
  await page.waitForFunction(() => document.querySelector('.tw .t')?.textContent === '届いた返信');
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'coach');
  assert.equal(await page.locator('.tl .note').count(), 0);
  assert.equal(await page.locator('.tw .q').textContent(), '朝の相談');
  assert.deepEqual(errors, []);
  await close();
});

test('old data without messages renders every tab and the empty coach compose bar', async () => {
  const data = fixture();
  assert.equal(Object.hasOwn(data, 'messages'), false);
  const { page, errors, close } = await open({ data });
  for (const [name, mode] of [['今日', 'today'], ['進捗', 'records'], ['コーチ', 'coach'],
    ['設定', 'settings']]) {
    await tab(page, name).click();
    assert.equal(await page.getAttribute('.app', 'data-mode'), mode);
    if (mode === 'coach') {
      assert.equal(await page.locator('.insight').count(), 1);
      assert.doesNotMatch(await page.locator('.see').textContent(), /返事/);
      assert.equal(await page.locator('.press.compose textarea').count(), 1);
      assert.ok(await press(page, '保存').isDisabled());
      assert.equal(await page.locator('.tl, .note, .tabs .badge').count(), 0);
    }
    await principles(page);
  }
  assert.deepEqual(await stored(page), data);
  assert.deepEqual(errors, []);
  await close();
});

test('coach compose keeps Enter as a newline, sends multiline text and grows only to five lines', async () => {
  const data = fixture();
  data.messages = [];
  const { page, errors, close } = await open({ github: { owner: 'me', repo: 'data', token: 't' }, data });
  await tab(page, 'コーチ').click();
  const input = page.locator('.press.compose textarea');
  const send = press(page, '送る');
  const height = () => input.evaluate(node => node.getBoundingClientRect().height);
  assert.equal(await input.getAttribute('rows'), '1');
  assert.equal(await input.getAttribute('maxlength'), '1000');
  assert.equal(await input.getAttribute('placeholder'), 'コーチに書く…');
  const oneLine = await height();
  assert.equal(oneLine, 44);
  assert.ok(await send.isDisabled());

  await input.fill('  一行目');
  await page.keyboard.press('Enter');
  assert.equal(await input.inputValue(), '  一行目\n');
  assert.deepEqual((await stored(page)).messages, []);
  assert.equal(await page.locator('.tw').count(), 0);
  await page.keyboard.insertText('二行目  ');
  assert.ok(await height() > oneLine);
  assert.equal(await send.isDisabled(), false);
  await send.click();

  const messages = (await stored(page)).messages;
  assert.equal(messages.length, 1);
  assert.equal(messages[0].text, '一行目\n二行目');
  await historySheet(page);
  const text = page.locator('.tw .t').first();
  assert.equal(await text.textContent(), messages[0].text);
  assert.equal(await text.evaluate(node => getComputedStyle(node).whiteSpace), 'pre-wrap');
  assert.ok(await text.evaluate(node =>
    Math.abs(node.getBoundingClientRect().height -
      2 * parseFloat(getComputedStyle(node).lineHeight)) < 1));
  await closeSheet(page);
  assert.equal(await input.inputValue(), '');
  assert.equal(await height(), oneLine);
  assert.ok(await send.isDisabled());

  await input.fill('一\n二\n三');
  const threeLines = await height();
  assert.ok(threeLines > oneLine);
  await input.fill('一\n二\n三\n四\n五');
  const fiveLines = await height();
  assert.ok(fiveLines > threeLines);
  assert.ok(await input.evaluate(node =>
    Math.abs(node.getBoundingClientRect().height -
      (44 + 4 * parseFloat(getComputedStyle(node).lineHeight))) <= 1));
  await input.fill('一\n二\n三\n四\n五\n六\n七');
  assert.ok(Math.abs(await height() - fiveLines) <= 1);
  assert.equal(await input.evaluate(node => getComputedStyle(node).overflowY), 'auto');
  assert.ok(await input.evaluate(node => node.scrollHeight > node.clientHeight));
  assert.ok(await page.locator('.press.compose').evaluate(node =>
    Math.abs(node.querySelector('textarea').getBoundingClientRect().bottom -
      node.querySelector('.send').getBoundingClientRect().bottom) < 1));

  await send.click();
  assert.equal((await stored(page)).messages[0].text, '一\n二\n三\n四\n五\n六\n七');
  assert.equal(await input.inputValue(), '');
  assert.equal(await height(), oneLine);
  assert.ok(await send.isDisabled());
  await input.fill(' \n　');
  assert.ok(await send.isDisabled());
  assert.equal((await stored(page)).messages.length, 2);
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('coach post newlines stay visible in the timeline and the home card stays clamped to two lines', async () => {
  const text = '一行目\n二行目\n三行目';
  const posts = [{ id: 'multiline', at: '2026-10-21', kind: 'reply', text }];
  const { page, errors, close } = await open({
    data: fixture(), extra: { 'kintore:posts': posts }
  });
  const preview = page.locator('.card .preview');
  assert.equal(await preview.textContent(), text);
  assert.equal(await preview.evaluate(node => getComputedStyle(node).whiteSpace), 'pre-wrap');
  assert.equal(await preview.evaluate(node => getComputedStyle(node).webkitLineClamp), '2');
  assert.ok(await preview.evaluate(node =>
    Math.abs(node.getBoundingClientRect().height -
      2 * parseFloat(getComputedStyle(node).lineHeight)) < 1));
  await page.locator('.card').click();
  await historySheet(page);
  const body = page.locator('.tw .t');
  assert.equal(await body.textContent(), text);
  assert.equal(await body.evaluate(node => getComputedStyle(node).whiteSpace), 'pre-wrap');
  assert.ok(await body.evaluate(node =>
    Math.abs(node.getBoundingClientRect().height -
      3 * parseFloat(getComputedStyle(node).lineHeight)) < 1));
  assert.deepEqual(errors, []);
  await close();
});

test('part badges and training figures highlight each part with the matching front or back view', async () => {
  const data = fixture();
  const parts = ['胸', '背中', '脚', '肩', '腕', '体幹', '全身'];
  data.exercises = parts.map((part, index) => ({
    id: 'part' + index, name: part + 'の種目', type: 'reps', part, archived: false
  }));
  data.sessions = [{ ...data.sessions.at(-1), sets: data.exercises.map(ex => ({
    exerciseId: ex.id, reps: 10
  })) }];
  data.body = [];
  const { page, errors, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: data.exercises.map(ex => ex.id) }
  } });
  async function checkFigure(figure, part) {
    assert.equal(await figure.getAttribute('aria-hidden'), 'true');
    assert.equal(await figure.getAttribute('data-view'), part === '背中' ? 'back' : 'front');
    assert.equal(await figure.locator('circle').getAttribute('fill'), '#DDE2EA');
    const regions = await figure.locator('[data-part]').evaluateAll(nodes =>
      nodes.map(node => ({ part: node.dataset.part, fill: node.getAttribute('fill') })));
    assert.ok(regions.length > 0);
    assert.ok(regions.some(region => region.fill === '#D03C22'));
    for (const region of regions) {
      assert.equal(region.fill, part === '全身' || region.part === part ? '#D03C22' : '#B4BDCC');
    }
    assert.equal(await figure.locator('[data-part="背中"]').count(), part === '背中' ? 1 : 0);
  }
  for (const ex of data.exercises) {
    const badge = page.locator('.ln[data-exercise-id="' + ex.id + '"] > .pi');
    assert.equal(await badge.getAttribute('aria-hidden'), 'true');
    assert.deepEqual(await badge.evaluate(node => [node.offsetWidth, node.offsetHeight]), [34, 34]);
    await checkFigure(badge.locator('svg'), ex.part);
  }
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  for (const ex of data.exercises) {
    await checkFigure(page.locator('.xc[data-exercise-id="' + ex.id + '"] .xh > .pi svg'), ex.part);
  }
  await principles(page);
  await home(page);
  await press(page, '始める').click();
  for (const [index, ex] of data.exercises.entries()) {
    assert.equal(await page.locator('.tag2').textContent(), ex.part);
    await checkFigure(page.locator('.tag2 .pi svg'), ex.part);
    assert.equal(await page.locator('.exhead svg').count(), 1);
    await principles(page);
    if (index < data.exercises.length - 1) await press(page, '次 ▶').click();
  }
  assert.deepEqual((await stored(page)).sessions, data.sessions);
  assert.deepEqual(errors, []);
  await close();
});
test('weekly part legend counts recorded sets, sorts ties and keeps whole body last only when positive', async () => {
  const now = new Date('2026-10-23T12:00:00Z');
  const parts = ['胸', '背中', '脚', '肩', '腕', '体幹', '全身'];
  for (const whole of [12, 0]) {
    const data = fixture(now);
    data.exercises = parts.map((part, index) => ({
      id: 'part' + index, name: part + 'の種目', type: 'reps', part, archived: index === 2
    }));
    data.exercises.push({ id: 'chest2', name: '別の胸', type: 'reps', part: '胸', archived: false });
    const counts = [5, 10, 6, 1, 0, 0, whole];
    data.sessions = [
      { id: 'monday', date: '2026-10-19', light: true, sets: counts.flatMap((count, index) =>
        Array.from({ length: count }, () => ({ exerciseId: 'part' + index, reps: 10 }))) },
      { id: 'friday', date: '2026-10-23', light: false, sets: [{ exerciseId: 'chest2', reps: 0 }] },
      { id: 'outside', date: '2026-10-18', light: false,
        sets: Array.from({ length: 20 }, () => ({ exerciseId: 'part4', reps: 10 })) }
    ];
    data.body = [];
    const { page, errors, close } = await open({ data });
    await page.clock.install({ time: now });
    await page.clock.setFixedTime(now);
    await page.reload();
    await tab(page, '進捗').click();
    await page.locator('.seg [data-view=analysis]').click();
    assert.equal(await page.locator('.seg + .gauges + .bm2 > .k').textContent(), '今週の部位（セット数）');
    const expected = Object.fromEntries(parts.map(part => [part, 0]));
    for (const session of data.sessions.filter(session =>
      session.date >= '2026-10-19' && session.date <= '2026-10-25')) {
      for (const set of session.sets) expected[data.exercises.find(ex => ex.id === set.exerciseId).part]++;
    }
    const legend = await page.locator('.bm2 .lg > button').evaluateAll(nodes => nodes.map(node => ({
      part: node.firstChild.textContent, count: Number(node.querySelector('b').textContent),
      low: node.classList.contains('z'), color: getComputedStyle(node).color
    })));
    assert.deepEqual(legend.map(row => [row.part, row.count]),
      [['背中', 10], ['胸', 6], ['脚', 6], ['肩', 1], ['腕', 0], ['体幹', 0],
        ...(whole ? [['全身', whole]] : [])]);
    for (const row of legend) {
      assert.equal(row.low, expected[row.part] === 0);
      if (row.low) assert.equal(row.color, 'rgb(143, 160, 191)');
    }
    for (const region of await page.locator('.bm2 .figs [data-part]').evaluateAll(nodes =>
      nodes.map(node => ({ part: node.dataset.part, fill: node.getAttribute('fill') })))) {
      const count = expected[region.part];
      assert.equal(region.fill, count >= 10 ? '#1C2B4B' : count >= 6 ? '#4A5C82' :
        count >= 1 ? '#8FA0BF' : '#DDE2EA');
    }
    assert.deepEqual(await page.locator('.bm2 .figs svg').evaluateAll(nodes =>
      nodes.map(node => [node.dataset.view, node.getAttribute('aria-hidden')])),
      [['front', 'true'], ['back', 'true']]);
    assert.ok(await page.locator('.bm2 .figs svg').evaluateAll(nodes =>
      nodes.every(node => node.getBoundingClientRect().width >= 60)));
    await principles(page);
    await page.locator('.seg').getByRole('button', { name: '履歴', exact: true }).click();
    assert.equal(await page.locator('.bm2').count(), 0);
    assert.deepEqual((await stored(page)).sessions, data.sessions);
    assert.deepEqual(errors, []);
    await close();
  }
});
test('summary stamps only cleared first sets and maps only parts recorded today', async () => {
  const data = fixture();
  data.exercises.push({ id: 'legs', name: '脚の種目', type: 'reps', part: '脚', archived: false });
  const { page, errors, close } = await openManual({ data, extra: {
    'kintore:menu': { kind: 'custom', exerciseIds: ['e1', 'e2', 'e3', 'e4', 'legs'] }
  } });
  await startLight(page);
  const inputs = [['e1', 200], ['e2', 19], ['e3', 0], ['e4', 10]];
  for (const [index, [id, amount]] of inputs.entries()) {
    if (index) {
      await page.locator('.tr-top .prog').click();
      await sheet(page).locator('.jl[data-exercise-id="' + id + '"]').click();
      await page.waitForFunction(() => !window.history.state?.sheet);
    }
    if (id === 'e2') await press(page, '赤').click();
    await page.locator('.counter .num').click();
    await page.locator('.counter input').fill(String(amount));
    await page.locator('.counter input').press('Enter');
    await complete(page);
    await press(page, '休憩を終える').click();
    if (id === 'e3') {
      await press(page, '＋ もう1セット').click();
      await page.locator('.counter .num').click();
      await page.locator('.counter input').fill('600');
      await page.locator('.counter input').press('Enter');
      await complete(page);
      await press(page, '休憩を終える').click();
    }
  }
  const before = await stored(page);
  await finishTraining(page);
  assert.equal(await page.locator('.exname').textContent(), '今日の記録');
  assert.equal(await page.locator('.sumrow').count(), 4);
  assert.equal(await page.locator('.sumrow[data-exercise-id=e1] .stamp').textContent(), '突破');
  assert.equal(await page.locator('.sumrow .stamp').count(), 1);
  const today = before.sessions.at(-1);
  for (const id of ['e2', 'e3', 'e4']) {
    const first = today.sets.find(set => set.exerciseId === id);
    assert.notEqual(firstSetResult(before, id, today.date, first).kind, 'clear');
    assert.equal(await page.locator('.sumrow[data-exercise-id="' + id + '"] .stamp').count(), 0);
  }
  assert.equal(await page.locator('.sumrow[data-exercise-id=legs]').count(), 0);
  assert.equal(await page.locator('.bm-card.today .k').textContent(), '今日きたえた部位');
  for (const region of await page.locator('.bm-card.today [data-part]').evaluateAll(nodes =>
    nodes.map(node => ({ part: node.dataset.part, fill: node.getAttribute('fill') })))) {
    assert.equal(region.fill, ['胸', '背中', '体幹'].includes(region.part) ? '#D03C22' : '#B4BDCC');
  }
  assert.deepEqual(await page.locator('.bm-card.today svg').evaluateAll(nodes =>
    nodes.map(node => [node.dataset.view, node.getAttribute('aria-hidden')])),
    [['front', 'true'], ['back', 'true']]);
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    await principles(page);
  }
  assert.deepEqual((await stored(page)).sessions, before.sessions);
  assert.deepEqual(errors, []);
  await close();
});

test('coach avatars use the app icon while own messages keep the original avatar', async () => {
  const data = fixture();
  data.messages = [{ id: 'mine', at: '2026-10-23', text: '自分の相談' }];
  const { page, errors, close } = await open({ data, extra: {
    'kintore:posts': [{ id: 'coach', at: '2026-10-23', kind: 'reply', text: 'コーチの返事' }]
  } });
  const avatar = page.locator('.card .av.mark');
  assert.equal(await avatar.textContent(), '');
  assert.equal(await avatar.getAttribute('aria-hidden'), 'true');
  assert.equal(await avatar.locator('svg').getAttribute('viewBox'), '0 0 192 192');
  assert.equal(await avatar.locator('rect').first().getAttribute('fill'), '#2F4C8F');
  assert.equal(await avatar.locator('path').getAttribute('stroke'), '#fff');
  assert.equal(await avatar.locator('rect[fill="#FF6A4D"]').count(), 4);
  const icon = await avatar.innerHTML();
  await tab(page, 'コーチ').click();
  await historySheet(page);
  assert.equal(await page.locator('.tw .av.mark').innerHTML(), icon);
  assert.equal(await page.locator('.tw .av.me').textContent(), '自分');
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    await principles(page);
  }
  assert.deepEqual(errors, []);
  await close();
});

test('empty coach gives a first workout tip and empty records show line art without a weekly map', async () => {
  const data = fixture();
  data.sessions = [];
  data.body = [];
  data.skips = [];
  const { page, errors, close } = await open({ data });
  for (const name of ['進捗', 'コーチ']) {
    await tab(page, name).click();
    if (name === 'コーチ') {
      assert.match(await page.locator('.insight').innerText(), /同じフォーム/);
      assert.equal(await page.locator('.adopt-goal').count(), 0);
    } else {
      const illustration = page.locator('.empty > .illo');
      assert.equal(await illustration.getAttribute('aria-hidden'), 'true');
      assert.equal(await illustration.locator('svg').getAttribute('viewBox'), '0 0 150 110');
      assert.equal(await illustration.locator('path').count(), 4);
      assert.equal(await illustration.locator('path[stroke="#D03C22"]').count(), 2);
      assert.equal(await illustration.locator('svg').evaluate(node => getComputedStyle(node).stroke),
        'rgb(28, 43, 75)');
    }
    assert.equal(await page.locator('.bm-card').count(), 0);
    for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
      await page.setViewportSize(size);
      await principles(page);
    }
  }
  assert.deepEqual(await stored(page), data);
  assert.deepEqual(errors, []);
  await close();
});

test('recordDelta compares the latest first set with the nearest earlier day at the same load', async () => {
  const { recordDelta } = await import('../logic.js');
  const entries = [
    { date: '2026-10-20', value: 10, load: 5 },
    { date: '2026-10-21', value: 15, load: 5 },
    { date: '2026-10-22', value: 100, load: 6 },
    { date: '2026-10-23', value: 14, load: 5 }
  ];
  const before = structuredClone(entries);
  assert.equal(recordDelta(entries), -1);
  assert.equal(recordDelta([...entries, { date: '2026-10-24', value: 16, load: 5 }]), 2);
  assert.equal(recordDelta([...entries, { date: '2026-10-24', value: 14, load: 5 }]), 0);
  assert.equal(recordDelta([]), null);
  assert.equal(recordDelta(entries.slice(0, 1)), null);
  assert.equal(recordDelta(entries.slice(1, 3)), null);
  assert.equal(recordDelta([{ value: 0, load: 0 }, { value: 5, load: 0 }]), 5);
  assert.deepEqual(entries, before);
});

test('loadUpPoints compares adjacent recorded days including light and mixed-load days', async () => {
  const { loadUpPoints } = await import('../logic.js');
  for (const type of ['weight', 'band', 'reps', 'time']) {
    const data = fixture();
    data.exercises = [{ ...data.exercises[0], type, nextId: null }];
    data.bands = [{ id: 'a', name: 'Light', order: 1 }, { id: 'b', name: 'Heavy', order: 2 }];
    const loads = [1, 1, 2, 1, 2];
    data.sessions = loads.map((amount, index) => ({
      id: 's' + index, date: '2026-10-' + (20 + index), light: index === 2, note: '',
      sets: [
        { exerciseId: 'e1', reps: 10 + index, sec: 30 + index,
          kg: amount / 10, bandId: amount === 1 ? 'a' : 'b' },
        { exerciseId: 'e1', reps: 99, sec: 99, kg: 500, bandId: 'b' }
      ]
    }));
    const before = structuredClone(data);
    assert.deepEqual(loadUpPoints(data, 'e1'), type === 'weight' || type === 'band' ? [
      { date: '2026-10-22', label: type === 'weight' ? '+0.1kg' : 'Heavy' },
      { date: '2026-10-24', label: type === 'weight' ? '+0.1kg' : 'Heavy' }
    ] : []);
    assert.deepEqual(data, before);
    data.sessions = [];
    assert.deepEqual(loadUpPoints(data, 'e1'), []);
  }
});

test('monthCalendar counts distinct set days and rest-only days with Monday alignment', async () => {
  const { monthCalendar } = await import('../logic.js');
  const data = fixture();
  const set = { exerciseId: 'e1', reps: 0 };
  data.sessions = [
    { date: '2026-10-01', light: false, sets: [set] },
    { date: '2026-10-01', light: true, sets: [set] },
    { date: '2026-10-26', light: true, sets: [set] },
    { date: '2026-10-27', light: false, sets: [] },
    { date: '2026-09-30', light: false, sets: [set] },
    { date: '2026-11-01', light: false, sets: [set] }
  ];
  data.skips = [
    { date: '2026-10-01', reason: '疲れ' },
    { date: '2026-10-22', reason: '予定' },
    { date: '2026-10-22', reason: '予定' },
    { date: '2026-10-27', reason: 'その他' },
    { date: '2026-09-30', reason: '予定' }
  ];
  data.body = [{ date: '2026-10-23', kg: 68, waist: null }];
  const before = structuredClone(data);
  const month = monthCalendar(data, '2026-10-26');
  assert.deepEqual([month.year, month.month, month.offset, month.done, month.rest],
    [2026, 10, 3, 2, 2]);
  assert.equal(month.days.length, 31);
  assert.deepEqual(month.days.filter(day => day.mark), [
    { date: '2026-10-01', mark: 'd' },
    { date: '2026-10-22', mark: 'r' },
    { date: '2026-10-26', mark: 'd' },
    { date: '2026-10-27', mark: 'r' }
  ]);
  assert.deepEqual(data, before);
  assert.equal(monthCalendar(data, '2028-02-29').days.length, 29);
  const january = monthCalendar(data, '2027-01-01');
  assert.deepEqual([january.offset, january.done, january.rest], [4, 0, 0]);
  assert.equal(january.days[0].date, '2027-01-01');
  assert.equal(january.days.at(-1).date, '2027-01-31');
  assert.equal(monthCalendar(data, '2026-06-01').offset, 0);
});

test('exercise cards show actual loads, first sets, lines, deltas and load-up markers for all types', async () => {
  const now = new Date('2026-10-26T12:00:00Z');
  const data = fixture(now);
  data.exercises = [
    { id: 'w', name: '重りの種目', type: 'weight', part: '胸', archived: false },
    { id: 'b', name: 'バンドの種目', type: 'band', part: '背中', archived: false },
    { id: 'r', name: '自重の種目', type: 'reps', part: '脚', archived: false },
    { id: 't', name: '時間の種目', type: 'time', part: '体幹', archived: false }
  ];
  data.bands = [{ id: 'light', name: 'Light', order: 1 }, { id: 'heavy', name: 'Heavy', order: 2 }];
  data.body = [];
  data.skips = [];
  data.sessions = Array.from({ length: 14 }, (_, index) => ({
    id: 's' + index, date: '2026-10-' + (13 + index), light: index === 13, note: '',
    sets: data.exercises.flatMap(ex => [
      { exerciseId: ex.id, reps: index === 13 ? 13 : index === 12 ? 11 : 10,
        sec: index === 13 ? 29 : 30, kg: index >= 2 ? 15 : 10,
        bandId: index >= 2 ? 'heavy' : 'light' },
      { exerciseId: ex.id, reps: 99, sec: 99, kg: 100, bandId: 'heavy' }
    ])
  }));
  const { page, errors, close } = await openManual({ data });
  await page.clock.install({ time: now });
  await page.clock.setFixedTime(now);
  await page.reload();
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  for (const ex of data.exercises) {
    const card = page.locator('.xc[data-exercise-id="' + ex.id + '"]');
    assert.equal(await card.locator('.xh b').textContent(), ex.name);
    assert.deepEqual(await card.locator('.xs > div > small').allTextContents(),
      ['負荷', '1セット目', '次のライン']);
    assert.equal(await card.locator('.xs > div').first().locator('p').textContent(),
      ex.type === 'weight' ? '15kg' : ex.type === 'band' ? 'Heavy' : '自重');
    assert.equal(await card.locator('.xs > div').nth(1).locator('p').textContent(),
      ex.type === 'time' ? '29秒' : '13回');
    assert.equal(await card.locator('.ln2 .num').textContent(),
      String(line(data, ex.id, '2026-10-26').value ?? '—'));
    assert.equal(await card.locator('.xp em').textContent(), ex.type === 'time' ? '−1秒' : '+2回');
    assert.ok((await card.locator('.xp').textContent()).includes(' ・ 今日'));
    const values = setHistory(data, ex.id).slice(-12).map(entry => entry.value);
    const points = (await card.locator('.spark polyline').getAttribute('points'))
      .split(' ').map(point => point.split(',').map(Number));
    assert.equal(points.length, 12);
    assert.ok(points[0][1] > points.at(-1)[1] || ex.type === 'time');
    for (let i = 1; i < points.length; i++) {
      if (values[i] === values[i - 1]) assert.equal(points[i][1], points[i - 1][1]);
      if (values[i] > values[i - 1]) assert.ok(points[i][1] < points[i - 1][1]);
      if (values[i] < values[i - 1]) assert.ok(points[i][1] > points[i - 1][1]);
    }
    assert.deepEqual(await card.locator('.spark .pt').evaluate(node =>
      [Number(node.getAttribute('cx')), Number(node.getAttribute('cy'))]), points.at(-1));
    assert.deepEqual(await card.locator('.spark text').allTextContents(),
      ex.type === 'weight' ? ['+5kg'] : ex.type === 'band' ? ['Heavy'] : []);
    assert.equal(await card.locator('.spark line.up').count(),
      ex.type === 'weight' || ex.type === 'band' ? 1 : 0);
  }
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    await principles(page);
    assert.equal(await page.locator('.see').evaluate(node => node.scrollWidth > node.clientWidth), false);
  }
  assert.deepEqual(await stored(page), data);
  assert.deepEqual(errors, []);
  await close();
});

test('exercise and body cards draw lines from two points and omit absent deltas', async () => {
  const now = new Date('2026-10-26T12:00:00Z');
  for (const count of [1, 2, 3]) {
    const data = fixture(now);
    data.sessions = Array.from({ length: count }, (_, index) => ({
      id: 's' + index, date: '2026-10-' + (24 + index), light: false, note: '',
      sets: [{ exerciseId: 'e1', reps: 0 }]
    }));
    data.body = data.sessions.map(session => ({ date: session.date, kg: 68, waist: null }));
    data.skips = [];
    const { page, errors, close } = await open({ data });
    await page.clock.install({ time: now });
    await page.clock.setFixedTime(now);
    await page.reload();
    await tab(page, '進捗').click();
    await page.locator('.seg [data-view=analysis]').click();
    assert.equal(await page.locator('.xc .spark').count(), count >= 2 ? 2 : 0);
    assert.equal(await page.locator('.xc .xp em').count(), 0);
    const body = page.locator('.xc[data-exercise-id=body]');
    assert.equal(await body.locator('.xh .pi').count(), 0);
    assert.deepEqual(await body.locator('.xs > div').evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().width)).then(widths =>
        widths.map(width => Math.round(width))), [158, 158]);
    await principles(page);
    assert.deepEqual(errors, []);
    await close();
  }
});

test('day calendar and cards preserve counts, values, month groups, memos and sheet navigation', async () => {
  const now = new Date('2026-10-26T12:00:00Z');
  const data = fixture(now);
  data.exercises[0].type = 'weight';
  data.sessions = [
    { id: 'old', date: '2026-09-30', light: false, note: '',
      sets: [{ exerciseId: 'e1', reps: 8, kg: 10 }] },
    { id: 'today', date: '2026-10-26', light: true, note: '最初の行\n次の行', sets: [
      { exerciseId: 'e1', reps: 13, kg: 15 }, { exerciseId: 'e1', reps: 10, kg: 15 },
      { exerciseId: 'e1', reps: 7, kg: 10 }, { exerciseId: 'e2', reps: 12, bandId: 'k' },
      { exerciseId: 'e3', sec: 30 }
    ] }
  ];
  data.skips = [{ date: '2026-10-26', reason: '疲れ' }, { date: '2026-10-22', reason: '予定' }];
  data.body = [{ date: '2026-10-23', kg: 68.2, waist: null }];
  const { page, errors, close } = await open({ data });
  await page.clock.install({ time: now });
  await page.clock.setFixedTime(now);
  await page.reload();
  await tab(page, '進捗').click();
  await page.locator('.seg').getByRole('button', { name: '履歴', exact: true }).click();
  assert.equal(await page.locator('.rhead .pill.add').textContent(), '＋ 過去の日');
  assert.equal(await page.locator('.see > .quick').count(), 0);
  await page.locator('.seg [data-view=analysis]').click();
  assert.equal(await page.locator('.cal .mh b').textContent(), '2026年10月');
  assert.equal(await page.locator('.cal .mh span').textContent(), 'やった日 1 ・ 休み 1');
  assert.deepEqual(await page.locator('.cal .w').allTextContents(), [...'月火水木金土日']);
  assert.equal(await page.locator('.cal .g button:enabled').count(), 26);
  assert.equal(await page.getByRole('button', { name: '次の月' }).isDisabled(), true);
  await page.getByRole('button', { name: '前の月' }).click();
  assert.equal(await page.locator('.cal .mh b').textContent(), '2026年9月');
  assert.equal(await page.locator('.cal .mh span').textContent(), 'やった日 1 ・ 休み 0');
  assert.equal(await page.locator('.cal [data-date="2026-09-30"]').getAttribute('class'), 'd');
  assert.equal(await page.getByRole('button', { name: '前の月' }).isDisabled(), true);
  await page.getByRole('button', { name: '次の月' }).click();
  assert.equal(await page.locator('.cal .mh b').textContent(), '2026年10月');
  assert.equal(await page.locator('.cal [data-date]').count(), 31);
  assert.equal(await page.locator('.cal .g > *').nth(10).getAttribute('data-date'), '2026-10-01');
  assert.equal(await page.locator('.cal [data-date="2026-10-26"]').getAttribute('class'), 'd t');
  assert.equal(await page.locator('.cal [data-date="2026-10-22"]').getAttribute('class'), 'r');
  assert.equal(await page.locator('.cal [data-date="2026-10-23"]').getAttribute('class'), '');
  await page.locator('.seg [data-view=day]').click();
  assert.deepEqual(await page.locator('.mo').allTextContents(), ['2026年10月', '2026年9月']);
  const today = page.locator('.dc[data-date="2026-10-26"]');
  assert.equal(await today.locator('.dd .num').textContent(), '26');
  assert.equal(await today.locator('.dd small').textContent(), '月');
  assert.equal(await today.locator('.top').textContent(), '3種目 ・ 5セット ・ 軽め ・ 休み');
  assert.deepEqual(await today.locator('summary small:first-of-type').allTextContents(), ['複数', '黒', '秒']);
  await today.locator('summary').first().click();
  await today.locator('.comparison').waitFor();
  assert.deepEqual(await today.locator('.comparison td small').allTextContents().then(a => a.slice(0,3)),
    ['15kg','15kg','10kg']);
  assert.equal(await today.locator('.memo').textContent(), '最初の行');
  await today.locator('.edit-date').click();
  assert.equal(await sheet(page).getByLabel('メモ', { exact: true }).inputValue(), '最初の行\n次の行');
  await closeSheet(page);
  const rest = page.locator('.rest[data-date="2026-10-22"]');
  assert.equal(await rest.textContent(), '22木 ・ 休み（予定）');
  await rest.click();
  assert.ok((await sheet(page).textContent()).includes('休み（予定）'));
  await closeSheet(page);
  const body = page.locator('.rest[data-date="2026-10-23"]');
  assert.equal(await body.textContent(), '23金 ・ 体重 68.2kg');
  await body.click();
  assert.ok((await sheet(page).textContent()).includes('体重 68.2kg'));
  await closeSheet(page);
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    await principles(page);
    assert.equal(await page.locator('.see').evaluate(node => node.scrollWidth > node.clientWidth), false);
  }
  assert.deepEqual(await stored(page), data);
  assert.deepEqual(errors, []);
  await close();
});

test('BREAK celebrates the line alongside a personal best, then set and total gains', async () => {
  const data = fixture();
  data.sessions = [{ id: 'old', date: '2026-01-05', light: false, note: '',
    sets: [11, 9, 8].map(reps => ({ exerciseId: 'e1', reps })) }];
  const { page, errors, close } = await openManual({ data,
    extra: { 'kintore:menu': { kind: 'custom', exerciseIds: ['e1'] } } });
  await press(page, '始める').click();
  for (const [i, reps] of [12, 10, 8].entries()) {
    await page.locator('.counter .num').click();
    await page.locator('.counter input').fill(String(reps));
    await complete(page);
    const fx = page.locator('.shoutfx');
    assert.equal(await fx.locator('svg').getAttribute('aria-label'), 'BREAK!');
    assert.equal(await fx.getAttribute('data-level'), String(i + 1));
    assert.match(await fx.textContent(), [/ライン突破.*自己ベスト/, /SET 02.*＋1回/s, /合計 30回（＋2回）/][i]);
    await press(page, '休憩を終える').click();
    assert.equal(await fx.count(), 0);
  }
  await finishTraining(page);
  assert.equal(await page.locator('.comparison strong').textContent(), '＋2回');
  assert.deepEqual(errors, []);
  await close();
});

test('history expands in place, filters, and opens daily totals without changing saved sets', async () => {
  const data = fixture();
  const { page, errors, close } = await open({ data });
  await tab(page, '進捗').click();
  assert.equal(await page.locator('.seg .on').textContent(), '履歴');
  await page.getByLabel('種目で絞り込む').selectOption('e1');
  await page.locator('summary').first().click();
  await page.waitForSelector('.dc .comparison');
  assert.equal(await page.locator('.dc .comparison tr').count(), 3);
  await page.locator('.trend-link').click();
  assert.equal(await page.locator('.seg .on').textContent(), '種目別');
  await page.getByLabel('期間').selectOption('4');
  assert.equal(await page.locator('.trend-list tr').count(), 5);
  assert.equal(await page.locator('.trend-list tr').nth(1).locator('td').last().textContent(), '48');
  await page.locator('[data-view=analysis]').click();
  if (!await page.locator('.monthly').count()) await page.getByRole('button', {name: '前の月'}).click();
  await page.waitForSelector('.monthly');
  assert.deepEqual((await stored(page)).sessions, data.sessions);
  assert.deepEqual(errors, []);
  await close();
});

test('first run starts a three exercise preset without creating a record', async () => {
  const { page, close } = await openManual();
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:data')), null);
  await page.getByRole('button', {name:'各3セット'}).click();
  await press(page, '3種目で始める').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'train');
  assert.equal(await page.locator('.sets .r').count(), 3);
  const data = await stored(page);
  assert.deepEqual(data.exercises.map(ex => ex.name), ['スクワット', '腕立て伏せ', 'プランク']);
  assert.equal(data.sessions.length, 0);
  assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:menu')))).exerciseIds.length, 3);
  await close();
});

test('library cancel discards choices and kana search finds katakana names', async () => {
  const { page, close } = await openManual();
  await press(page, '一覧から選ぶ').click();
  const librarySheet = sheet(page);
  const query = librarySheet.getByRole('searchbox', { name: '種目名・部位で検索' });
  await query.fill('すくわっと');
  assert.deepEqual(await librarySheet.locator('.library-list .row span').allTextContents(), ['スクワット', 'ブルガリアンスクワット', 'バーベルスクワット']);
  await librarySheet.locator('.library-list .row').first().click();
  await closeSheet(page);
  assert.equal(await stored(page), null);
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:menu')), null);
  await press(page, '一覧から選ぶ').click();
  await sheet(page).getByRole('searchbox').fill('ぷらんく');
  await sheet(page).locator('.library-list .row').first().click();
  await sheet(page).getByText('1種目で始める').click();
  await page.waitForSelector('.counter');
  assert.equal(await page.textContent('.exname'), 'プランク');
  assert.equal((await stored(page)).exercises[0].type, 'time');
  await close();
});

test('library keeps existing exercises and adds only new selections', async () => {
  const { page, close } = await open({ data: fixture() });
  await manage(page);
  await pill(page, '一覧から追加').click();
  assert.ok(await sheet(page).locator('.row').filter({hasText: '腕立て伏せ'}).first().isDisabled());
  await sheet(page).getByText('スクワット', {exact: true}).click();
  await sheet(page).getByText('1種目を追加').click();
  const saved = await stored(page);
  assert.equal(saved.exercises.filter(ex => ex.name === '腕立て伏せ').length, 1);
  assert.equal(saved.exercises.at(-1).name, 'スクワット');
  await close();
});

test('timed sets allow a countdown, pause, resume, discard and entry before saving', async () => {
  const data = fixture();
  const { page, errors, close } = await openManual({data, extra:{
    'kintore:menu': {kind:'custom', exerciseIds:['e3']}
  }});
  await page.setViewportSize({width:320,height:640});
  await page.clock.install();
  await press(page, '始める').click();
  const initial = await page.locator('.counter .num').textContent();
  await press(page, '時間を計る').click();
  assert.equal(await sheet(page).locator('.watch-status').textContent(), '開始まで');
  await page.clock.runFor(5500);
  await closeSheet(page);
  assert.equal(await page.locator('.counter .num').textContent(), initial);
  await press(page, '時間を計る').click();
  await page.clock.runFor(7200);
  await sheet(page).getByText('一時停止', {exact:true}).click();
  await page.clock.runFor(5000);
  assert.equal(await sheet(page).locator('.watch-face .num').textContent(), '0:04');
  await sheet(page).getByText('再開', {exact:true}).click();
  await page.clock.runFor(3000);
  await sheet(page).getByText('調整', {exact:true}).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal(await page.locator('.counter .num').textContent(), '7');
  assert.equal((await stored(page)).sessions.length, data.sessions.length);
  await complete(page);
  assert.equal((await stored(page)).sessions.at(-1).sets[0].sec, 7);
  assert.deepEqual(errors, []);
  await close();
});

test('training memo shows the previous workout without copying it into the new session', async () => {
  const data = fixture();
  data.sessions.at(-1).note = '前回のメモ';
  const { page, close } = await openManual({data});
  await press(page, '始める').click();
  await press(page, 'メモ').click();
  assert.equal(await sheet(page).locator('.last-note p').textContent(), '前回のメモ');
  assert.equal(await sheet(page).getByLabel('メモ', {exact:true}).inputValue(), '');
  await close();
});

test('history filters mixed days and loads older entries only on demand', async () => {
  const data = fixture();
  const day = data.sessions.at(-1).date;
  data.skips.push({ date: day, reason: '風邪' });
  for (let i = 1; i <= 30; i++) data.body.push({ date: '2020-04-' + String(i).padStart(2, '0'), kg: 70, waist: null });
  const { page, errors, close } = await open({ data });
  await page.setViewportSize({ width: 320, height: 640 });
  await tab(page, '進捗').click();
  const filter = label => page.getByLabel('記録の種類').selectOption({ label });
  assert.equal(await page.locator('.dc, .rest').count(), 60);
  await page.locator('.more-days').click();
  assert.ok(await page.locator('.rest[data-date="2020-04-01"]').count());
  await filter('筋トレ');
  assert.equal(await page.locator('.rest').count(), 0);
  assert.equal(await page.locator('.dc').count(), data.sessions.length);
  await filter('休み');
  assert.match(await page.locator('.rest[data-date="' + day + '"]').textContent(), /風邪/);
  await filter('体重');
  assert.match(await page.locator('.rest[data-date="' + day + '"]').textContent(), /体重 .*kg/);
  await page.getByLabel('月', { exact: true }).selectOption('2020-04');
  assert.equal(await page.locator('.rest').count(), 30);
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('summary card saves an aggregate PNG locally and closing it keeps the summary', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  await press(page, '始める').click();
  await complete(page);
  await finishTraining(page);
  await page.getByText('記録カード', { exact: true }).click();
  const modal = sheet(page);
  assert.match(await modal.locator('canvas').getAttribute('aria-label'), /1種目 1セット/);
  const [download] = await Promise.all([page.waitForEvent('download'), modal.getByText('画像を保存').click()]);
  const bytes = fs.readFileSync(await download.path());
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1080, 1350]);
  await closeSheet(page);
  assert.equal(await page.locator('.sumrow').count(), 1);
  await page.getByText('記録カード', { exact: true }).click();
  await page.goBack();
  await press(page, 'ホームへ').click();
  await page.waitForSelector('[data-mode=today]');
  assert.deepEqual(errors, []);
  await close();
});

test('a later set breakthrough survives in the summary and the share card', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  await press(page, '始める').click();
  await complete(page);
  await press(page, '休憩を終える').click();
  await press(page, '腕立て伏せ 1回増やす').click();
  await complete(page);
  await finishTraining(page);
  assert.equal(await page.locator('.set-break').textContent(), 'セット突破');
  await page.locator('.card-open').click();
  assert.match(await sheet(page).locator('canvas').getAttribute('aria-label'), /突破1種目/);
  assert.deepEqual(errors, []);
  await close();
});

test('install guide uses a single native prompt on request with manual fallback and hides after install', async () => {
  const { page, errors, close } = await open();
  await tab(page, '設定').click();
  const entry = page.locator('.install-entry');
  await entry.click();
  assert.ok(await sheet(page).locator('ol').isVisible());
  await closeSheet(page);
  await page.evaluate(() => {
    window.promptCount = 0;
    const event = new Event('beforeinstallprompt', { cancelable: true });
    event.prompt = () => { window.promptCount++; };
    event.userChoice = Promise.resolve({ outcome: 'dismissed' });
    window.dispatchEvent(event);
  });
  await entry.click();
  assert.equal(await page.evaluate(() => window.promptCount), 0);
  await sheet(page).getByText('インストール', { exact: true }).click();
  assert.equal(await page.evaluate(() => window.promptCount), 1);
  assert.ok(await sheet(page).locator('ol').isVisible());
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  assert.equal(await entry.count(), 0);
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.deepEqual(errors, []);
  await close();
});

test('offline coach celebrates a later set gain and keeps reflections out of the coach inbox', async () => {
  const data = fixture();
  data.sessions.at(-1).sets[1].reps = 22;
  const { page, errors, close } = await open({ data });
  await tab(page, 'コーチ').click();
  assert.match(await page.locator('.insight').textContent(), /腕立て伏せ2セット目.*＋6回/);
  await page.locator('.insight .trend-link').click();
  await page.getByText('‹ コーチ', { exact: true }).click();
  await page.getByLabel('振り返りを書く').fill('次もこのフォームで');
  await press(page, '保存').click();
  assert.equal((await stored(page)).reflections[0].text, '次もこのフォームで');
  assert.equal((await stored(page)).messages, undefined);
  await page.reload();
  await tab(page, 'コーチ').click();
  await historySheet(page);
  assert.equal(await page.locator('.tw .t').textContent(), '次もこのフォームで');
  assert.doesNotMatch(await page.locator('.see').textContent(), /返事/);
  assert.deepEqual(errors, []);
  await close();
});

test('completed sets retain their total breakthrough after the rest verdict expires', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  await page.setViewportSize({ width: 320, height: 640 });
  await press(page, '始める').click();
  for (let i = 0; i < 3; i++) {
    if (i === 1) await press(page, '腕立て伏せ 1回増やす').click();
    await complete(page);
    await press(page, '休憩を終える').click();
  }
  assert.match(await page.locator('.slot.recap').textContent(), /49合計突破前回より ＋1回/);
  await press(page, '＋ もう1セット').click();
  assert.equal(await page.locator('.slot.recap').count(), 0);
  await complete(page);
  await press(page, '休憩を終える').click();
  assert.match(await page.locator('.slot.recap').textContent(), /合計回数2セット目 ＋1回/);
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('trend points and arrows navigate by date, avoid comparisons for changed loads and remember selection', async () => {
  const data = fixture();
  data.sessions.at(-1).sets[4].bandId = 'r';
  const { page, errors, close } = await open({ data });
  await page.setViewportSize({ width: 320, height: 640 });
  await tab(page, '進捗').click();
  await page.locator('[data-view=exercise]').click();
  await page.locator('.record-tools select').first().selectOption('e2');
  await page.getByLabel('期間').selectOption('4');
  assert.match(await page.locator('.trend-change').textContent(), /複数負荷.*負荷変更/);
  assert.ok(await page.getByLabel('次の記録', { exact: true }).isDisabled());
  await page.locator('.trend circle.first').first().click();
  assert.ok(await page.getByLabel('前の記録', { exact: true }).isDisabled());
  assert.ok((await page.locator('.trend-reading').textContent()).includes(data.sessions.at(-4).date.replaceAll('-', '/')));
  await page.getByLabel('次の記録', { exact: true }).click();
  assert.match(await page.locator('.trend-change').textContent(), /±0回/);
  await page.reload();
  await tab(page, '進捗').click();
  assert.equal(await page.locator('.record-tools select').first().inputValue(), 'e2');
  assert.equal(await page.getByLabel('期間').inputValue(), '4');
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('library respects initial set count and adds exercises during a workout without losing input', async () => {
  const { page, errors, close } = await openManual();
  await page.getByRole('button', { name: '各3セット' }).click();
  await press(page, '一覧から選ぶ').click();
  await sheet(page).getByText('腕立て伏せ', {exact: true}).click();
  await sheet(page).getByText('1種目で始める').click();
  await page.waitForSelector('.counter');
  assert.equal(await page.locator('.sets .r').count(), 3);
  await press(page, '腕立て伏せ 1回増やす').click();
  await page.locator('.tr-top .prog').click();
  await sheet(page).getByText('＋ 種目を足す').click();
  await sheet(page).getByText('一覧から新しい種目を追加').click();
  await page.waitForSelector('.library-list');
  await sheet(page).getByText('スクワット', {exact: true}).click();
  await sheet(page).getByText('プランク', {exact: true}).click();
  await sheet(page).getByText('2種目を追加').click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal(await page.textContent('.exname'), 'スクワット');
  await press(page, '◀ 前').click();
  assert.equal(await page.textContent('.counter .num'), '11');
  assert.equal((await stored(page)).sessions.length, 0);
  assert.deepEqual(errors, []);
  await close();
});

test('calendar dates edit weight and rest independently and do not create a workout', async () => {
  const data = fixture();
  const date = data.body.at(-1).date;
  const { page, errors, close } = await open({ data });
  await tab(page, '進捗').click();
  await page.locator('[data-view=analysis]').click();
  const cell = page.locator('.cal [data-date="' + date + '"]');
  if (!await cell.count()) await page.getByRole('button', { name: '前の月' }).click();
  await cell.click();
  assert.equal(await sheet(page).locator('.danger').count(), 0);
  await sheet(page).getByText(/^体重 /).click();
  await sheet(page).getByLabel('体重を増やす').click();
  await sheet(page).getByText('保存', { exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  const expected = Math.round((data.body.at(-1).kg + 0.1) * 10) / 10;
  assert.equal((await stored(page)).body.at(-1).kg, expected);
  await cell.click();
  await sheet(page).getByText('＋ 休みを記録').click();
  await sheet(page).getByText('疲れ', { exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal((await stored(page)).skips.at(-1).date, date);
  await cell.click();
  await sheet(page).getByText(/休み（疲れ）/).click();
  await sheet(page).getByText('この日の休みを消す').click();
  const saved = await stored(page);
  assert.deepEqual(saved.skips, data.skips);
  assert.deepEqual(saved.sessions, data.sessions);
  assert.equal(saved.body.at(-1).kg, expected);
  assert.deepEqual(errors, []);
  await close();
});

test('failed rest and weight saves keep forms open and never report success', async () => {
  const data = fixture();
  const { page, errors, close } = await open({ data });
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'kintore:data') throw new Error('full');
      return write.call(this, key, value);
    };
  });
  for (const [title, label] of [['今日は休む', '風邪'], ['体重を記録', '保存']]) {
    await pill(page, title).click();
    await sheet(page).getByText(label, {exact: true}).click();
    assert.equal(await sheet(page).getAttribute('aria-label'), title);
    assert.match(await page.locator('#toast').textContent(), /保存できません/);
    await closeSheet(page);
  }
  assert.deepEqual(await stored(page), data);
  assert.deepEqual(errors, []);
  await close();
});

test('reuse a past session keeps its set counts, uses current prefill, and protects a workout in progress', async () => {
  const data = fixture();
  const day = data.sessions.at(-2);
  day.sets = [day.sets[5], { ...day.sets[0], reps: 3 }, day.sets[1]];
  const { page, errors, close } = await openManual({ data });
  const row = page.locator('.dc[data-date="' + day.date + '"] .edit-date');
  await tab(page, '進捗').click();
  await row.click();
  await sheet(page).getByText('今日のメニューに使う').click();
  await page.waitForSelector('[data-mode=today]');
  assert.deepEqual(await page.locator('.ln').evaluateAll(nodes => nodes.map(node => node.dataset.exerciseId)), ['e3','e1']);
  assert.match(await page.locator('.menu-caption').textContent(), /2種目 ・ 3セット/);
  await press(page, '始める').click();
  await press(page, '次 ▶').click();
  assert.equal(await page.locator('.sets .r').count(), 2);
  assert.equal(await page.textContent('.counter .num'), '17');
  await home(page);
  await tab(page, '進捗').click();
  await row.click();
  assert.equal(await sheet(page).locator('.reuse-plan').count(), 0);
  assert.deepEqual((await stored(page)).sessions, data.sessions);
  assert.deepEqual(errors, []);
  await close();
});

test('BREAK preview is optional, supports reduced motion and never writes a sample record', async () => {
  const { page, errors, close } = await open();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', {name:'その他', exact:true}).click();
  await page.locator('.preview-break').click();
  const fx = page.locator('.shoutfx');
  assert.equal(await fx.getAttribute('data-level'), '3');
  assert.equal(await fx.locator('canvas').isVisible(), false);
  assert.match(await fx.textContent(), /サンプル/);
  await fx.getByRole('button', { name: '閉じる', exact: true }).click();
  assert.equal(await fx.count(), 0);
  assert.equal(await stored(page), null);
  await settings(page);
  await page.locator('.preview-break').click();
  await fx.click();
  assert.equal(await stored(page), null);
  assert.deepEqual(errors, []);
  await close();
});

test('tapping through a BREAK effect dismisses it without logging another set', async () => {
  const { page, errors, close } = await openManual({ data: fixture() });
  await press(page, '始める').click();
  await press(page, '腕立て伏せ 1回増やす').click();
  await complete(page);
  const button = await page.locator('.press .go').boundingBox();
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  assert.equal(await page.locator('.shoutfx').count(), 0);
  assert.equal((await stored(page)).sessions.at(-1).sets.length, 1);
  assert.deepEqual(errors, []);
  await close();
});

function coachPlan(now = new Date()) {
  const day = n => localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
  return {
    version: 1, id: 'week-2', generatedAt: now.toISOString(), reviewOn: day(6),
    phase: { start: day(-7), end: day(34), goal: '背中と肩を鍛える',
      stages: ['フォーム', '回数', '負荷'], weeklySets: { 背中: 8, 肩: 6, 胸: 8 } },
    priority: ['背中', '肩'],
    exercises: [
      { exerciseId: 'e2', bandId: 'r', sets: 3, target: 13, cue: '肘を引きます。' },
      { newExercise: { name: 'サイドレイズ', part: '肩', type: 'weight' }, kg: 4,
        sets: 3, target: 11, cue: '肩をすくめずに上げます。' },
      { exerciseId: 'e1', sets: 3, target: 18 }
    ],
    review: { decision: '背中のセットを増やします。', reason: '前週の実績を確認しました。' }
  };
}

function focusPlan(now) {
  const plan = coachPlan(now);
  plan.onePerPart = true;
  plan.priority = ['胸', '肩'];
  plan.phase.goal = '胸と肩を別の日に鍛える';
  plan.phase.weeklySets = { 胸: 6, 肩: 3 };
  plan.exercises = [
    { ...plan.exercises[2], focus: '大胸筋の中央', cue: '胸を広げて下ろします。' },
    { exerciseId: 'e4', sets: 3, focus: '大胸筋の上部' },
    { ...plan.exercises[1], focus: '三角筋の横' }
  ];
  return plan;
}

async function checkPhoneLayout(page, { emptyPress = false } = {}) {
  const dock = page.locator('.press');
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(size);
    await principles(page);
    assert.deepEqual(await page.locator('.see, .press, .focus-row, .prescription, .efforts button, dialog[open] .stack')
      .evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1)
        .map(node => node.className)), []);
    if (emptyPress) {
      assert.ok(await dock.evaluate(node => node.matches(':empty') && node.getClientRects().length === 0),
        'empty press should take up no space');
    } else {
      assert.ok(await dock.isVisible(), 'press is hidden');
      assert.ok(await dock.evaluate(node => {
        const paper = document.querySelector('.see');
        return node.getBoundingClientRect().top >= paper.getBoundingClientRect().bottom;
      }), 'press overlaps the paper');
    }
  }
}

test('single-part focus follows the prescription through details, form, resume and live feedback', async t => {
  const now = new Date('2026-10-20T12:00:00');
  const data = fixture(now), plan = focusPlan(now);
  data.sessions = [];
  const { page, errors, close } = await open({ data, now, extra: { 'kintore:plan': plan } });
  t.after(close);
  page.setDefaultTimeout(5000);
  assert.equal(await page.textContent('.hello'), '胸に集中');
  assert.match(await page.textContent('.why'), /胸と肩は負担が重なる/);
  assert.deepEqual(await page.locator('.prescription .move-focus').allTextContents(), ['大胸筋の中央']);
  await checkPhoneLayout(page);
  await page.locator('.variants').getByText('別部位').click();
  assert.equal(await page.textContent('.prescription .move-focus'), '三角筋の横');
  await page.locator('.prescription').click();
  assert.match(await sheet(page).textContent(), /三角筋の横.*肩をすくめずに上げます/);
  await closeSheet(page);
  await page.locator('.variants').getByText('標準').click();
  await page.locator('.prescription').click();
  assert.match(await page.textContent('.move-tips'), /大胸筋の中央.*胸を広げて下ろします/);
  await page.locator('.form-button').click();
  assert.equal(await sheet(page).locator('.move-focus').textContent(), plan.exercises[0].focus);
  assert.equal(await sheet(page).locator('.form-tip').textContent(), plan.exercises[0].cue);
  await checkPhoneLayout(page, { emptyPress: true });
  await closeSheet(page);
  await page.locator('.back').click();
  await press(page, '始める').click();
  await complete(page);
  await press(page, '休憩を終える').click();
  await page.reload();
  assert.match(await page.textContent('.resume-card'), /1 \/ 3セット/);
  assert.equal(await page.textContent('.prescription .move-focus'), '大胸筋の中央');
  await press(page, '続きから').click();
  await finishTraining(page);
  const saved = await stored(page);
  const session = saved.sessions[0];
  assert.equal(session.sets[0].reps, 18);
  assert.equal(await page.textContent('.session-coaching h2'), '腕立て伏せの初回記録ができました。');
  assert.equal(await page.textContent('.session-coaching h2 + p'), '腕立て伏せは1セット、1セット目は自重で18回でした。');
  const result = sessionCoaching(saved, session, plan, session.date);
  assert.deepEqual(await page.locator('.session-coaching :is(h2,p)').allTextContents(),
    [result.headline, result.detail, result.weekSummary, result.nextPreview]);
  assert.deepEqual(await page.locator('.efforts small').allTextContents(),
    ['あと数回できる', 'あと2〜3回', 'フォーム限界']);
  await checkPhoneLayout(page);
  await page.getByRole('button', { name: '余裕あり', exact: true }).click();
  assert.deepEqual((await stored(page)).sessions[0].feedback, { effort: 'easy' });
  assert.match(await page.textContent('.coach-next'), /サイドレイズ/);
  await page.locator('.part-options').getByText('肩').click();
  assert.doesNotMatch(await page.textContent('.coach-next'), /サイドレイズ/);
  await page.reload();
  await page.getByLabel('今日の記録を見る').click();
  await page.waitForSelector('.sumrow');
  assert.equal(await page.locator('.session-coaching').count(), 0);
  assert.deepEqual(errors, []);
});

test('regenerating a menu after chest work excludes shoulders and saves split-day answers to the last session', async t => {
  const now = new Date('2026-10-20T12:00:00');
  const data = fixture(now), plan = focusPlan(now);
  plan.exercises = [plan.exercises[0], plan.exercises[2]];
  const [chest, , , row] = data.sessions[0].sets;
  const day = { date: localDate(now), light: false, note: '' };
  data.sessions = [
    { ...day, id: 'a', sets: [chest], feedback: { effort: 'easy', discomfort: ['肩'], jointExercises: ['e1'] } },
    { ...day, id: 'b', sets: [row], feedback: { effort: 'hard', discomfort: [], jointExercises: [] } }
  ];
  const { page, errors, close } = await open({ data, now, extra: { 'kintore:plan': plan } });
  t.after(close);
  page.setDefaultTimeout(5000);
  assert.deepEqual(await page.locator('.pending-row .name').allTextContents(), ['腕立て伏せ']);
  await press(page, '続きから').click();
  await finishTraining(page);
  const preview = () => page.textContent('.coach-next');
  const shoulder = page.locator('.part-options').getByText('肩', { exact: true });
  const joint = page.locator('.joint-options').getByText('腕立て伏せ', { exact: true });
  const check = async (discomfort, jointExercises, expected) => {
    const [a, b] = (await stored(page)).sessions;
    assert.deepEqual(a.feedback, data.sessions[0].feedback);
    assert.deepEqual(b.feedback, { effort: 'just', discomfort, jointExercises });
    assert.equal(await shoulder.getAttribute('aria-pressed'), String(discomfort.length > 0));
    assert.equal(await joint.getAttribute('aria-pressed'), String(jointExercises.length > 0));
    assert.equal(await preview(), expected);
  };
  assert.equal(await page.getByRole('button', { name: 'きつい', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'ちょうどいい', exact: true }).click();
  await check([], [], '次回の候補は肩のサイドレイズです。');
  await shoulder.click();
  await check(['肩'], [], '次回の候補は胸の腕立て伏せです。');
  await joint.click();
  await check(['肩'], ['e1'], '次回の候補は胸の足上げ腕立てです。');
  await joint.click();
  await check(['肩'], [], '次回の候補は胸の腕立て伏せです。');
  await shoulder.click();
  await check([], [], '次回の候補は肩のサイドレイズです。');
  await page.clock.setFixedTime(new Date('2026-10-21T12:00:00'));
  await page.reload();
  assert.equal(await page.locator('.prescription').count(), 1);
  assert.match(await page.textContent('.prescription .name'), /^サイドレイズ/);
  assert.deepEqual(errors, []);
});

test('a zero-rep attempt at 7kg after 5kg for 10 reps is recorded without a weight record', async t => {
  const now = new Date('2026-10-20T12:00:00');
  const data = fixture(now), plan = coachPlan(now);
  Object.assign(data.exercises[0], { name: 'プレス', type: 'weight', nextId: null });
  data.sessions = [{ id: 'prior', date: '2026-10-19', light: false, note: '',
    sets: [{ exerciseId: 'e1', reps: 10, kg: 5, sec: null, bandId: null }] }];
  plan.exercises = [{ exerciseId: 'e1', sets: 3, kg: 7, target: 1 }];
  const { page, errors, close } = await open({ data, now, extra: { 'kintore:plan': plan } });
  t.after(close);
  page.setDefaultTimeout(5000);
  await press(page, '始める').click();
  await press(page, 'プレス 1回減らす').click();
  await complete(page);
  await finishTraining(page);
  const { reps, kg } = (await stored(page)).sessions.at(-1).sets[0];
  assert.deepEqual({ reps, kg }, { reps: 0, kg: 7 });
  assert.equal(await page.textContent('.session-coaching h2'), 'プレスを1セット実施しました。');
  assert.equal(await page.textContent('.session-coaching h2 + p'), 'プレスは1セット、1セット目は7kgで0回でした。');
  assert.doesNotMatch(await page.textContent('.see'), /最高重量|負荷を上げ/);
  assert.deepEqual(errors, []);
});

test('a long unbroken reply URL wraps within the home card and identifies the latest post', async t => {
  const now = new Date('2026-10-20T12:00:00');
  const text = 'https://example.org/' + 'abc123'.repeat(80);
  const posts = [{ id: 'url', kind: 'reply', text, at: now.toISOString() }];
  const plan = focusPlan(now);
  plan.generatedAt = '2026-10-18T12:00:00Z';
  const { page, errors, close } = await open({ data: fixture(now), now, extra: {
    'kintore:posts': posts, 'kintore:plan': plan
  } });
  t.after(close);
  page.setDefaultTimeout(5000);
  await checkPhoneLayout(page);
  assert.equal(await page.textContent('.card .preview'), text);
  assert.deepEqual(await page.locator('.feed .card, .card .preview').evaluateAll(nodes =>
    nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.className)), []);
  await tab(page, 'コーチ').click();
  assert.equal(await page.textContent('.coach-heading small'), '最終投稿　いま');
  await checkPhoneLayout(page);
  assert.deepEqual(errors, []);
});

test('coach surfaces one unread reply at a time and shows the active plan by part', async t => {
  const now = new Date('2026-10-20T12:00:00');
  const plan = focusPlan(now);
  const posts = [
    { id: 'news', at: '2026-10-20T09:00:00+09:00', kind: 'weekly', text: '今週のまとめ' },
    { id: 'old', at: '2026-10-20T07:00:00+09:00', kind: 'reply', text: '前の返信' },
    { id: 'new', at: '2026-10-19T23:00:00Z', kind: 'reply', quote: '胸と肩は同じ日？', text: '別の日に分けます。\n肩は次回です。' }
  ];
  const { page, errors, close } = await open({ data: fixture(now), now, extra: {
    'kintore:plan': plan, 'kintore:posts': posts
  } });
  t.after(close);
  page.setDefaultTimeout(5000);
  await tab(page, 'コーチ').click();
  assert.match(await page.textContent('.coach-heading small'), /計画更新.*いま/);
  assert.equal(await page.textContent('.see > section:first-of-type h2'), '最新の返信');
  assert.equal(await page.textContent('.latest-reply blockquote'), posts[2].quote);
  assert.equal(await page.textContent('.latest-reply p'), posts[2].text);
  assert.deepEqual(await page.locator('.plan-focus h3').allTextContents(), ['胸', '肩']);
  assert.deepEqual(await page.locator('.focus-row .num').allTextContents(), ['A', 'B']);
  assert.deepEqual(await page.locator('.focus-row strong').allTextContents(), ['腕立て伏せ', '足上げ腕立て', 'サイドレイズ']);
  assert.deepEqual(await page.locator('.focus-row p').allTextContents(), plan.exercises.map(ex => ex.focus));
  assert.equal(await page.textContent('.tabs .badge'), '3');
  await checkPhoneLayout(page);
  assert.equal(await page.locator('.see .latest-reply button').count(), 0);
  const read = press(page, '返信を既読にする');
  assert.ok(await read.isVisible());
  await read.click();
  assert.equal(await page.textContent('.tabs .badge'), '2');
  assert.equal(await page.textContent('.latest-reply p'), posts[1].text);
  await read.click();
  assert.equal(await page.locator('.latest-reply').count(), 0);
  assert.equal(await read.count(), 0);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:seen'))), ['new', 'old']);
  assert.equal(await page.textContent('.tabs .badge'), '1');
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00'));
  await page.reload();
  await tab(page, 'コーチ').click();
  assert.equal(await page.locator('.latest-reply, .plan-focus').count(), 0);
  assert.deepEqual(errors, []);
});

test('onePerPart starts the displayed pair and rotates to an unregistered move the next day', async t => {
  const now = new Date('2026-10-20T12:00:00');
  const data = fixture(now), plan = coachPlan(now);
  data.sessions = [];
  plan.onePerPart = true;
  plan.exercises = [plan.exercises[0], {
    newExercise: { id: 'pull', name: 'プルアパート', part: '背中', type: 'band' },
    bandId: 'y', sets: 3, target: 12
  }, plan.exercises[2]];
  const { page, errors, close } = await open({ data, now, extra: { 'kintore:plan': plan } });
  t.after(close);
  const start = async ids => {
    assert.deepEqual(await page.locator('.prescription').evaluateAll(rows => rows.map(row => row.dataset.exerciseId)), ids);
    assert.match(await page.locator('.menu-caption').textContent(), /6セット/);
    assert.equal((await stored(page)).exercises.some(ex => ex.id === 'pull'), false);
    await press(page, '始める').click();
    const daily = await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:training')).training.daily);
    assert.deepEqual(daily.exercises.map(ex => ex.exerciseId), ids);
  };
  await start(['e2', 'e1']);
  await complete(page);
  await finishTraining(page);
  assert.equal((await stored(page)).sessions[0].sets[0].exerciseId, 'e2');
  await page.clock.setFixedTime(new Date('2026-10-21T12:00:00'));
  await page.reload();
  await start(['e1', 'pull']);
  assert.equal((await stored(page)).exercises.filter(ex => ex.id === 'pull').length, 1);
  assert.deepEqual(errors, []);
});

for (const planned of [true, false]) {
  test(`${planned ? 'planned' : 'provisional'} menu rotates by recovery and progress, then priority`, async t => {
    const now = new Date('2026-10-20T12:00:00');
    const data = fixture(now), plan = coachPlan(now);
    const [push, row] = data.exercises;
    data.exercises = [push, row, { ...push, id: 'legs', name: 'スクワット', part: '脚', nextId: null },
      { ...push, id: 'raise', name: 'サイドレイズ', part: '肩', type: 'weight', nextId: null }];
    data.settings.coach = { daysPerWeek: 2, priorityParts: ['背中', '肩'] };
    plan.phase.weeklySets = { 背中: 6, 肩: 6, 胸: 3, 脚: 3 };
    plan.exercises = data.exercises.map(ex => ({ exerciseId: ex.id, sets: 3 }));
    const sets = [{ exerciseId: 'e2', reps: 10, bandId: 'r' }, { exerciseId: 'raise', reps: 10, kg: 4 }];
    data.sessions = [
      { id: 'mon', date: '2026-10-19', light: false, note: '', sets: [...sets, ...sets, ...sets] },
      { id: 'sun', date: '2026-10-25', light: true, note: '', sets }
    ];
    const { page, close, errors } = await open({ data, now, extra: planned ? { 'kintore:plan': plan } : {} });
    t.after(close);
    const ids = async () => {
      const badges = page.locator('.see .k').filter({ hasText: '暫定メニュー' });
      assert.deepEqual(await badges.allTextContents(), planned ? [] : ['計画未着 ・ 暫定メニュー']);
      return page.locator('.prescription').evaluateAll(rows => rows.map(row => row.dataset.exerciseId));
    };
    assert.equal(await page.locator('.variants .on').textContent(), '標準');
    assert.deepEqual(await ids(), ['e1', 'legs']);
    const onDay = async date => {
      await page.clock.setFixedTime(new Date(date + 'T12:00:00'));
      await page.reload();
      return ids();
    };
    assert.deepEqual(await onDay('2026-10-21'), ['e1', 'legs']); // 一日休んでも今週は 0% と 50%
    assert.deepEqual(await onDay('2026-10-26'), ['e1', 'legs']); // 全部位 0% でも前日の軽めを考慮
    await page.locator('.variants').getByText('別部位').click();
    assert.deepEqual(await ids(), ['e2', 'raise']);
    assert.deepEqual(await onDay('2026-10-27'), ['e2', 'raise']);
    assert.equal(await page.locator('.variants .on').textContent(), '標準');
    assert.deepEqual(errors, []);
  });
}

// Keep the previous loads and comparisons while starting the week with all parts tied.
function previousWeekFixture() {
  const date = new Date();
  date.setDate(date.getDate() - 7);
  return fixture(date);
}

test('daily variants register a new exercise once, freeze the short prescription and apply optional reports', async () => {
  const data = previousWeekFixture();
  const plan = coachPlan();
  const { page, api, errors, close } = await open({ data, extra: { 'kintore:plan': plan },
    github: { owner: 'me', repo: 'data', token: 't' } });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.clock.install({ time: new Date() });
  await principles(page);
  const variant = name => page.locator('.variants').getByRole('button', { name }).click();
  assert.deepEqual(await page.locator('.variants button').allTextContents(), ['標準', '短縮 10分', '別部位']);
  assert.deepEqual(await page.locator('.prescription .aim b').allTextContents(), ['13', '11']);
  await variant('別部位');
  assert.deepEqual(await page.locator('.prescription .aim b').allTextContents(), ['18']);
  await variant('標準');
  await page.locator('.new').click();
  assert.match(await sheet(page).textContent(), /肩をすくめずに上げます/);
  assert.equal((await stored(page)).exercises.length, data.exercises.length);
  await closeSheet(page);
  await variant('短縮');
  assert.match(await page.locator('.menu-caption').textContent(), /4セット/);
  const id = await page.locator('.prescription').last().getAttribute('data-exercise-id');
  await press(page, '始める').click();
  await principles(page);
  const checkpoint = () => page.evaluate(() => JSON.parse(localStorage.getItem('kintore:training')).training);
  const frozen = (await checkpoint()).daily;
  assert.equal(frozen.variant, 'short');
  assert.equal(frozen.light, false);
  assert.equal(await page.locator('.cue').textContent(), plan.exercises[0].cue);
  assert.deepEqual(await page.locator('.sets .target').allTextContents(), ['13', '13']);
  assert.equal(await page.locator('.sets .cur .td').textContent(), '13 赤');
  assert.ok(await page.locator('.sets .cur').evaluate(row =>
    row.getBoundingClientRect().bottom <= document.querySelector('.press').getBoundingClientRect().top));
  assert.equal(await page.locator('.counter .num').textContent(), '13');
  api.plan = { ...plan, id: 'week-3', exercises: [{ ...plan.exercises[0], target: 30 }] };
  await page.clock.setFixedTime(new Date(Date.now() + 120000));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('kintore:plan')).id === 'week-3');
  assert.deepEqual((await checkpoint()).daily, frozen);
  assert.equal(await page.locator('.counter .num').textContent(), '13');
  await complete(page);
  assert.match(await page.locator('.verdict').textContent(), /突破/);
  assert.equal(await page.locator('.verdict small').textContent(), '目安 13回');
  assert.ok(await page.locator('.restbar').evaluate(bar =>
    bar.getBoundingClientRect().bottom <= document.querySelector('.press').getBoundingClientRect().top));
  await press(page, '休憩を終える').click();
  await page.reload();
  await press(page, '続きから').click();
  assert.deepEqual((await checkpoint()).daily, frozen);
  await press(page, '次 ▶').click();
  assert.equal(await page.locator('.sets .cur .td').textContent(), '11 4kg');
  await complete(page);
  await finishTraining(page);
  await principles(page);
  assert.match(await page.locator('.first-comparison').first().textContent(), /負荷が違います/);
  assert.equal(await page.locator('.gauges .added').count(), 2);
  const session = async () => (await stored(page)).sessions.at(-1);
  assert.equal(await page.evaluate(() => localStorage.getItem('kintore:training')), null);
  assert.equal((await session()).feedback, undefined);
  assert.equal((await session()).light, false);
  assert.equal((await session()).variant, 'short');
  assert.equal((await session()).planId, plan.id);
  assert.equal((await session()).sets[1].exerciseId, id);
  assert.equal((await stored(page)).exercises.filter(e => e.id === id).length, 1);
  await page.getByRole('button', { name: 'ちょうどいい' }).click();
  assert.deepEqual((await session()).feedback, { effort: 'just' });
  await page.locator('.part-options').getByText('背中').click();
  assert.deepEqual((await session()).feedback.discomfort, ['背中']);
  assert.match(await page.locator('.report').textContent(), /背中の種目をこの端末の次回メニューから外しました/);
  await press(page, 'ホームへ').click();
  await page.waitForFunction(() => document.querySelector('.app').dataset.mode === 'today');
  assert.equal(await page.locator('.prescription, .pending-row').count(), 0);
  await press(page, '種目を変える').click();
  assert.equal(await sheet(page).locator('.check[data-exercise-id=e2]').count(), 0);
  await closeSheet(page);
  assert.match(await page.locator('.why').textContent(), /背中を除外/);
  await settings(page);
  await page.getByRole('button', { name: '除外を解除' }).click();
  assert.deepEqual((await session()).feedback.discomfort, []);
  await page.getByRole('button', { name: '週の日数を増やす' }).click();
  await page.getByRole('button', { name: '1回の分数を減らす' }).click();
  await page.locator('.part-options').getByText('脚').click();
  assert.deepEqual((await stored(page)).settings.coach, { daysPerWeek: 4, minutes: 25, priorityParts: ['脚'] });
  await home(page);
  assert.match(await page.locator('.pending-row').textContent(), /バンドロウ/);
  await press(page, '続きから').click();
  assert.equal(await page.locator('.sets .cur .target').textContent(), '30');
  assert.deepEqual(errors, []);
  await close();
});

test('coach strategy, review, separate replies, evidence and progress use actual records', async () => {
  const data = fixture();
  data.messages = ['a', 'b'].map(id => ({ id, at: new Date().toISOString(), text: '相談' + id }));
  const plan = coachPlan();
  const { page, errors, close } = await open({ data, extra: { 'kintore:plan': plan,
    'kintore:posts': [{ id: 'answer', kind: 'reply', text: '返信です。', ref: ['a'], at: new Date().toISOString() },
      { id: 'other', kind: 'weekly', text: 'まとめです。', at: new Date().toISOString() }] } });
  await tab(page, 'コーチ').click();
  assert.equal(await page.locator('.strategy h2').textContent(), plan.phase.goal);
  assert.match(await page.locator('.strategy').textContent(), /背中は\d+ \/ 8セット/);
  assert.match(await page.locator('.review').textContent(), /背中のセットを増やします。前週の実績を確認しました。/);
  assert.match(await page.locator('.review .next').textContent(), /次の見直し/);
  assert.equal(await page.locator('.tl').count(), 0);
  await page.getByRole('button', { name: /コーチからの返信.*未読 1件/ }).click();
  assert.deepEqual(await sheet(page).locator('.tw .t').allTextContents(), ['返信です。']);
  await closeSheet(page);
  assert.equal(await page.locator('.tabs .badge').textContent(), '1');
  await historySheet(page);
  assert.equal(await sheet(page).locator('.note').count(), 1);
  assert.equal(await sheet(page).locator('.tw:has(+ .note) .t').textContent(), '相談b');
  await closeSheet(page);
  await page.getByRole('button', { name: /指導の根拠/ }).click();
  assert.deepEqual(await sheet(page).locator('h3').allTextContents(),
    ['休む日と運動の中止基準', 'このアプリの決め方', '研究で確認されたこと']);
  assert.deepEqual(await sheet(page).locator('li').allTextContents(), COACH_PRINCIPLES.rules);
  assert.equal(await sheet(page).locator('a[href^="https://pubmed.ncbi.nlm.nih.gov/"]').count(), 7);
  const sources = [COACH_PRINCIPLES.safety, ...COACH_PRINCIPLES.research];
  assert.deepEqual(await sheet(page).locator('section').evaluateAll(items => items.map(item => ({
    text: item.querySelector('p').textContent, title: item.querySelector('a').textContent, url: item.querySelector('a').href
  }))), sources.map(({ text, title, url }) => ({ text, title, url })));
  await principles(page);
  await closeSheet(page);
  await tab(page, '進捗').click();
  await page.locator('.seg [data-view=analysis]').click();
  assert.equal(await page.locator('.rail i').count(), 6);
  assert.equal(await page.locator('.rail i.now').count(), 1);
  assert.match(await page.locator('.phase-plan').textContent(), /2 \/ 6 週/);
  assert.match(await page.locator('.xc[data-exercise-id=e1] .period-comparison').textContent(), /約1か月/);
  assert.match(await page.locator('.xc[data-exercise-id=e2] .transfer').textContent(), /赤.*→.*黒/);
  assert.ok(await page.locator('.gauges .tally').count() >= 3);
  await principles(page);
  assert.deepEqual(errors, []);
  await close();
});

test('invalid plan shows one move per part, prioritizes longer gaps and starts the displayed six sets', async t => {
  const data = fixture();
  const [push, row, plank, advanced] = data.exercises;
  data.exercises = [row, advanced, { ...push, id: 'extra', name: '別の腕立て', nextId: null }, push,
    plank, { ...plank, id: 'side', name: 'サイドプランク' }];
  const previous = data.sessions.at(-1);
  data.sessions = [
    { ...previous, id: 'chest', date: '2020-01-01', sets: [previous.sets[0]] },
    { ...previous, id: 'back', date: '2020-01-10', sets: [previous.sets[3]] }
  ];
  const { page, errors, close } = await open({ data, extra: { 'kintore:plan': { exercises: [] } } });
  t.after(close);
  const ids = () => page.locator('.prescription').evaluateAll(rows => rows.map(row => row.dataset.exerciseId));
  assert.match(await page.locator('.see').textContent(), /計画未着 ・ 暫定メニュー/);
  assert.deepEqual(await ids(), ['e3', 'e1']);
  assert.match(await page.locator('.menu-caption').textContent(), /6セット/);
  await page.locator('.variants').getByRole('button', { name: '別部位' }).click();
  assert.deepEqual(await ids(), ['e2']);
  await page.locator('.variants').getByRole('button', { name: '標準' }).click();
  await press(page, '始める').click();
  const entries = await page.evaluate(() => JSON.parse(localStorage.getItem('kintore:training')).training.entries);
  assert.deepEqual(entries.map(e => [e.id, e.sets.length]), [['e3', 3], ['e1', 3]]);
  assert.deepEqual(errors, []);
});

test('provisional plans and manual adjustment work before arrival and outside the phase', async () => {
  const plan = coachPlan();
  plan.phase.end = plan.phase.start;
  const { page, errors, close } = await open({ data: fixture() });
  assert.match(await page.locator('.see').textContent(), /計画未着 ・ 暫定メニュー/);
  await pill(page, '種目を変える').click();
  await sheet(page).getByRole('button', { name: '前回と同じ' }).click();
  await sheet(page).getByRole('button', { name: '決定' }).click();
  await page.waitForFunction(() => !history.state.sheet);
  await page.getByRole('button', { name: '計画に戻す' }).click();
  assert.equal(await page.locator('.variants .on').textContent(), '標準');
  await page.evaluate(plan => localStorage.setItem('kintore:plan', JSON.stringify(plan)), plan);
  await page.reload();
  assert.match(await page.locator('.see').textContent(), /計画期間終了 ・ 暫定メニュー/);
  const shown = await page.locator('.prescription .num').first().textContent();
  await press(page, '始める').click();
  assert.equal(await page.locator('.counter .num').textContent(), shown);
  assert.deepEqual(errors, []);
  await close();
});


test('registration is transactional and the same new candidate is reused across starts', async () => {
  const plan = coachPlan();
  plan.exercises = [plan.exercises[1], plan.exercises[1]];
  const { page, errors, close } = await open({ extra: { 'kintore:plan': plan } });
  assert.equal(await page.locator('.new').count(), 1);
  const id = await page.locator('.prescription').getAttribute('data-exercise-id');
  await page.evaluate(() => {
    window.originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'kintore:data') throw new Error('quota');
      return window.originalSetItem.call(this, key, value);
    };
  });
  await press(page, '始める').click();
  assert.equal(await page.getAttribute('.app', 'data-mode'), 'today');
  assert.equal(await stored(page), null);
  await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
  await press(page, '始める').click();
  await leaveTraining(page);
  await page.reload();
  assert.equal(await page.locator('.new').count(), 0);
  assert.equal(await page.locator('.prescription').getAttribute('data-exercise-id'), id);
  await press(page, '始める').click();
  assert.deepEqual((await stored(page)).exercises.map(ex => ex.id), [id]);
  assert.deepEqual((await stored(page)).sessions, []);
  assert.deepEqual(errors, []);
  await close();
});

test('circuit and full-screen timers keep prescribed seconds and compare unchanged and lower first sets', async () => {
  const plan = coachPlan();
  plan.priority = ['体幹', '胸'];
  plan.phase.weeklySets.体幹 = 8;
  plan.exercises = [
    { exerciseId: 'e3', sets: 1, target: 55, cue: '姿勢を保ちます。' },
    { exerciseId: 'e1', sets: 1, target: 18 }
  ];
  const { page, errors, close } = await open({ data: fixture(), extra: { 'kintore:plan': plan } });
  await press(page, '始める').click();
  await page.locator('.tr-top .prog').click();
  await sheet(page).getByText('サーキット', { exact: true }).click();
  await closeSheet(page);
  await press(page, '時間を計る').click();
  assert.equal(await sheet(page).locator('.watch-face small').textContent(), '目標 55秒');
  await closeSheet(page);
  await complete(page);
  assert.equal(await page.locator('.exname').textContent(), '腕立て伏せ');
  assert.equal(await page.locator('.circuit-mark').count(), 1);
  await page.getByLabel('休憩タイマーを拡大').click();
  assert.equal(await page.locator('.slot.large .restbar').count(), 1);
  assert.ok(await page.locator('.press .go').isHidden());
  assert.ok(await press(page, '休憩を終える').isVisible());
  await page.getByLabel('休憩タイマーを戻す').click();
  await principles(page);
  await press(page, '休憩を終える').click();
  assert.equal(await page.locator('.sets .cur .target').textContent(), '18');
  for (let i = 0; i < 2; i++) await press(page, '腕立て伏せ 1回減らす').click();
  await complete(page);
  assert.match(await page.locator('.verdict').textContent(), /あと2.*目安 18回/);
  await finishTraining(page);
  assert.deepEqual(await page.locator('.first-comparison').allTextContents(),
    ['同負荷の1セット目　前回と同じです。', '同負荷の1セット目　−1回']);
  assert.equal((await stored(page)).sessions.at(-1).feedback, undefined);
  assert.deepEqual(errors, []);
  await close();
});

test('home and gym suggestions respect discomfort and return to the coach plan', async () => {
  const data = fixture();
  data.sessions.at(-1).feedback = { discomfort: ['胸', '脚'] };
  const { page, errors, close } = await open({ data, extra: { 'kintore:plan': coachPlan() } });
  await page.locator('.press').getByText('おまかせ', { exact: true }).click();
  for (const place of ['自宅・器具なし', 'ジム']) {
    await sheet(page).getByText(place, { exact: true }).click();
    assert.ok(await sheet(page).locator('.plan-ex').count());
    assert.doesNotMatch((await sheet(page).locator('.plan-ex small').allTextContents()).join(''), /胸|脚/);
  }
  await sheet(page).locator('.go').click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.equal(await page.locator('.hello').textContent(), 'ジムメニュー');
  await page.getByText('計画に戻す', { exact: true }).click();
  assert.equal(await page.locator('.variants .on').textContent(), '標準');
  assert.equal(await page.locator('.prescription .new').count(), 1);
  assert.deepEqual(errors, []);
  await close();
});

function singleMovePlan(exerciseId = 'e1', target = 18) {
  return { 'kintore:plan': { ...coachPlan(), exercises: [{ exerciseId, sets: 3, target }] } };
}

test('swap and preference work on home, in training and in the exercise editor', async t => {
  const { page, errors, close } = await open({ data: fixture(), extra: singleMovePlan() });
  t.after(close);
  page.setDefaultTimeout(5000);
  const choose = async name => {
    await sheet(page).getByRole('button', { name, exact: true }).click();
    await page.waitForFunction(() => !window.history.state?.sheet);
  };
  const swap = () => page.locator('.swap').click();
  await swap();
  await choose('控えめ');
  assert.equal((await stored(page)).exercises[0].preference, 'less');
  await swap();
  await choose('足上げ腕立て');
  await page.reload();
  assert.equal(await page.locator('.prescription').getAttribute('data-exercise-id'), 'e4');
  assert.equal(await page.locator('.prescription .aim b').textContent(), '10');
  await press(page, '始める').click();
  await swap();
  await choose('優先');
  assert.equal((await stored(page)).exercises[3].preference, 'prefer');
  await complete(page);
  await press(page, '休憩を終える').click();
  await swap();
  await choose('腕立て伏せ');
  assert.equal(await page.textContent('.exname'), '腕立て伏せ');
  assert.deepEqual(await page.locator('.sets .target').allTextContents(), ['18', '16']);
  await complete(page);
  await leaveTraining(page);
  assert.deepEqual((await stored(page)).sessions.at(-1).sets.map(s => s.exerciseId), ['e4', 'e1']);
  await manage(page);
  await page.locator('.ex[data-exercise-id=e1]').click();
  await page.getByRole('button', { name: '標準', exact: true }).click();
  assert.ok(!('preference' in (await stored(page)).exercises[0]));
  assert.deepEqual(errors, []);
});

test('live adjustment keeps the start target, persists on resume and allows manual changes', async t => {
  const { page, errors, close } = await open({ data: fixture(), extra: singleMovePlan() });
  t.after(close);
  page.setDefaultTimeout(5000);
  await press(page, '始める').click();
  const targets = () => page.locator('.sets .target').allTextContents();
  assert.deepEqual(await targets(), ['18', '16', '15']);
  for (let i = 0; i < 4; i++) await press(page, '腕立て伏せ 1回減らす').click();
  await complete(page);
  assert.match(await page.locator('.verdict').textContent(), /あと4.*目安 18回/);
  assert.deepEqual(await targets(), ['18', '14', '13']);
  assert.match(await page.textContent('.adjustment'), /1セット目/);
  assert.equal((await stored(page)).sessions.at(-1).sets[0].reps, 14);
  await press(page, '休憩を終える').click();
  await page.reload();
  await press(page, '続きから').click();
  assert.equal(await page.textContent('.counter .num'), '14');
  assert.deepEqual(await targets(), ['18', '14', '13']);
  await press(page, '腕立て伏せ 1回増やす').click();
  await complete(page);
  assert.equal((await stored(page)).sessions.at(-1).sets[1].reps, 15);
  assert.equal(await page.textContent('.counter .num'), '13');
  assert.deepEqual(errors, []);
});

test('live adjustment skips a changed band and rounds timed targets by five seconds', async t => {
  const extra = singleMovePlan('e2', 13);
  extra['kintore:plan'].exercises[0].bandId = 'r';
  extra['kintore:plan'].exercises.push({ exerciseId: 'e3', sets: 2, target: 30 });
  const { page, errors, close } = await open({ data: fixture(), extra });
  t.after(close);
  page.setDefaultTimeout(5000);
  await press(page, '始める').click();
  await press(page, '黒').click();
  for (let i = 0; i < 2; i++) await press(page, 'バンドロウ 1回増やす').click();
  await complete(page);
  assert.equal(await page.locator('.adjustment').count(), 0);
  assert.equal(await page.textContent('.counter .num'), '13');
  await press(page, '休憩を終える').click();
  await press(page, '次 ▶').click();
  for (let i = 0; i < 2; i++) await press(page, 'プランク 5秒増やす').click();
  await complete(page);
  assert.deepEqual(await page.locator('.sets .target').allTextContents(), ['30', '35']);
  assert.equal(await page.textContent('.counter .num'), '35');
  assert.deepEqual(errors, []);
});

test('joint feedback replaces only the affected move and settings clears it independently', async t => {
  const { page, errors, close } = await open({ data: fixture(), extra: singleMovePlan() });
  t.after(close);
  page.setDefaultTimeout(5000);
  await press(page, '始める').click();
  await complete(page);
  await finishTraining(page);
  await page.getByRole('button', { name: 'きつい', exact: true }).click();
  assert.deepEqual(await page.locator('.joint-options button').allTextContents(), ['腕立て伏せ']);
  await page.locator('.joint-options button').click();
  const report = async () => (await stored(page)).sessions.at(-1).feedback;
  assert.deepEqual(await report(), { effort: 'hard', jointExercises: ['e1'] });
  assert.match(await page.textContent('.report'), /腕立て伏せ.*同じ部位/);
  assert.doesNotMatch(await page.textContent('.report'), /翌朝/);
  await press(page, 'ホームへ').click();
  assert.match(await page.textContent('.pending-row'), /足上げ腕立て/);
  await page.reload();
  await page.getByRole('button', { name: '種目を変える' }).click();
  assert.equal(await sheet(page).locator('.check[data-exercise-id=e1]').count(), 0);
  await closeSheet(page);
  await settings(page);
  await page.getByRole('button', { name: '腕立て伏せ（関節の違和感）を解除' }).click();
  assert.deepEqual(await report(), { effort: 'hard', jointExercises: [] });
  await home(page);
  assert.match(await page.textContent('.pending-row'), /腕立て伏せ/);
  assert.deepEqual(errors, []);
});

test('H1: short partial finish and reload keep the original goals, then show no extra work', async t => {
  const data = fixture();
  data.sessions = [];
  const plan = coachPlan();
  plan.phase.weeklySets = { 背中: 2, 肩: 2, 胸: 2 };
  const { page, errors, close } = await open({ data, extra: { 'kintore:plan': plan } });
  t.after(close);
  page.setDefaultTimeout(5000);
  await page.locator('.variants').getByText('短縮', { exact: false }).click();
  await press(page, '始める').click();
  await complete(page);
  await leaveTraining(page);
  await page.reload();
  assert.deepEqual(await page.locator('.pending-row b').allTextContents(), ['1 / 2', '0 / 2']);
  await press(page, '続きから').click();
  await complete(page);
  await page.locator('.jump-next').click();
  await complete(page);
  await complete(page);
  await leaveTraining(page);
  await page.reload();
  assert.equal(await page.locator('.pending-row').count(), 0);
  assert.equal(await press(page, '続きから').count(), 0);
  assert.equal((await stored(page)).exercises.filter(e => e.name === 'サイドレイズ').length, 1);
  assert.deepEqual(errors, []);
});

test('H2: the plan breakthrough survives reopening history and its PNG card', async t => {
  const extra = singleMovePlan('e2', 13);
  extra['kintore:plan'].exercises[0].bandId = 'r';
  const { page, close, errors } = await open({ data: fixture(), extra });
  t.after(close);
  page.setDefaultTimeout(5000);
  await press(page, '始める').click();
  await complete(page);
  await finishTraining(page);
  assert.equal(await page.locator('.sumrow .stamp').count(), 1);
  await page.reload();
  await page.getByLabel('今日の記録を見る').click();
  await page.waitForSelector('.sumrow');
  assert.equal(await page.locator('.sumrow .stamp').count(), 1);
  await page.locator('.card-open').click();
  assert.match(await sheet(page).locator('canvas').getAttribute('aria-label'), /突破1種目/);
  assert.deepEqual(errors, []);
});

test('H3: second-set band and weight changes restore pending inputs and hide adjustment', async t => {
  const { page, close, errors } = await open({ data: previousWeekFixture(), extra: { 'kintore:plan': coachPlan() } });
  t.after(close);
  page.setDefaultTimeout(5000);
  await page.setViewportSize({ width: 360, height: 640 });
  await press(page, '始める').click();
  for (const [name, target, change] of [['バンドロウ', 13, '黒'], ['サイドレイズ', 11, '重さを2.5kg増やす']]) {
    for (let i = 0; i < 2; i++) await press(page, name + ' 1回減らす').click();
    await complete(page);
    assert.equal(await page.textContent('.counter .num'), String(target - 1));
    await press(page, change).click();
    assert.equal(await page.textContent('.counter .num'), String(target));
    assert.equal(await page.locator('.adjustment').count(), 0);
    assert.equal(await page.locator('.cue').count(), 0);
    assert.ok(await page.locator('.sets .cur').evaluate(row =>
      row.getBoundingClientRect().bottom <= document.querySelector('.press').getBoundingClientRect().top));
    await press(page, '休憩を終える').click();
    assert.equal(await page.locator('.cue').count(), 1);
    if (name === 'バンドロウ') await press(page, '次 ▶').click();
  }
  assert.deepEqual(errors, []);
});

test('H4: reloading a coach plan cannot register an archived move again', async t => {
  const data = fixture();
  data.exercises.push({ id: 'old', part: '肩', type: 'weight', name: 'サイドレイズ', archived: true });
  const { page, close, errors } = await open({ data, extra: { 'kintore:plan': coachPlan() } });
  t.after(close);
  page.setDefaultTimeout(5000);
  await page.reload();
  await press(page, '始める').click();
  assert.equal((await stored(page)).exercises.filter(e => e.name === 'サイドレイズ').length, 1);
  assert.deepEqual(errors, []);
});

test('H5: long timed replacement stays within ten minutes on home, reload and start', async t => {
  const data = fixture();
  Object.assign(data.exercises[3], { type: 'time', name: '静止' });
  data.sessions.at(-1).sets.push({ exerciseId: 'e4', sec: 275 });
  const { page, close, errors } = await open({ data, extra: singleMovePlan() });
  t.after(close);
  page.setDefaultTimeout(5000);
  await page.locator('.variants').getByText('短縮', { exact: false }).click();
  await page.locator('.swap').click();
  await sheet(page).getByRole('button', { name: '静止', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.match(await page.textContent('.menu-caption'), /1セット.*約5分/);
  await page.reload();
  assert.match(await page.textContent('.menu-caption'), /1セット.*約5分/);
  await press(page, '始める').click();
  assert.deepEqual(await page.locator('.sets .target').allTextContents(), ['280']);
  assert.deepEqual(errors, []);
});

test('the challenge row shows its distinct goal alongside the ordinary recommendation', async t => {
  const { page, close } = await open({ data: fixture(), extra: singleMovePlan() });
  t.after(close);
  await press(page, '始める').click();
  assert.match(await page.textContent('.r.picked'), /★17/);
  assert.equal(await page.textContent('.r.picked .target'), '16');
});

test('H5: an in-progress swap reserves completed sets and trims pending sets on resume', async t => {
  const data = fixture();
  Object.assign(data.exercises[3], { type: 'time', name: '静止' });
  data.sessions.at(-1).sets.push({ exerciseId: 'e4', sec: 275 });
  const plan = coachPlan();
  plan.exercises.splice(1, 1);
  const { page, close, errors } = await open({ data, extra: { 'kintore:plan': plan } });
  t.after(close);
  page.setDefaultTimeout(5000);
  await page.locator('.variants').getByText('短縮', { exact: false }).click();
  await press(page, '始める').click();
  await complete(page);
  await press(page, '休憩を終える').click();
  await press(page, '次 ▶').click();
  await page.locator('.swap').click();
  await sheet(page).getByRole('button', { name: '静止', exact: true }).click();
  await page.waitForFunction(() => !window.history.state?.sheet);
  assert.deepEqual(await page.locator('.sets .target').allTextContents(), ['280']);
  await page.reload();
  assert.match(await page.textContent('.menu-caption'), /3セット.*約10分/);
  assert.match(await page.textContent('.resume-card'), /1 \/ 3セット/);
  assert.equal((await stored(page)).sessions.at(-1).sets[0].exerciseId, 'e2');
  assert.deepEqual(errors, []);
});

test('H2: manual numeric lines also stay fixed if previous records are edited', async t => {
  const { page, close } = await openManual({ data: fixture() });
  t.after(close);
  page.setDefaultTimeout(5000);
  await press(page, '始める').click();
  await press(page, '腕立て伏せ 1回増やす').click();
  await complete(page);
  await finishTraining(page);
  assert.equal(await page.locator('.sumrow .stamp').count(), 1);
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('kintore:data'));
    for (const session of data.sessions.slice(0, -1)) {
      for (const set of session.sets) if (set.exerciseId === 'e1') set.reps = 19;
    }
    localStorage.setItem('kintore:data', JSON.stringify(data));
  });
  await page.reload();
  await page.getByLabel('今日の記録を見る').click();
  await page.waitForSelector('.sumrow');
  assert.equal(await page.locator('.sumrow .stamp').count(), 1);
});

test('form previews distinguish equipment, advance frames and keep the plan and current set intact', async t => {
  const data = previousWeekFixture();
  data.exercises[1].name = 'シーテッドバンドローイング';
  const plan = coachPlan();
  const { page, errors, close } = await open({ data, extra: { 'kintore:plan': plan } });
  t.after(close);
  page.setDefaultTimeout(5500);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const clips = [];
  page.on('request', request => { if (request.url().endsWith('.mp4')) clips.push(request.url()); });
  const demo = page.locator('.form-sheet');
  await page.getByRole('button', { name: 'シーテッドバンドローイングのフォーム見本' }).click();
  await demo.locator('img').evaluateAll(images => Promise.all(images.map(i => i.decode())));
  assert.deepEqual(await demo.locator('img').evaluateAll(images => images.map(i => i.getAttribute('src'))),
    ['./forms/band-row/start.webp', './forms/band-row/end.webp']);
  await demo.getByText(/2コマ再生/).click();
  assert.equal(await demo.locator('figure:visible').count(), 1);
  await demo.locator('figure').last().waitFor({ state: 'visible' });
  await demo.getByText('並べて見る').click();
  assert.equal(await demo.locator('figure:visible').count(), 2);
  await closeSheet(page);
  await page.getByRole('button', { name: 'サイドレイズのフォーム見本' }).click();
  assert.deepEqual(clips, []);
  await demo.getByText(/3D動画/).click();
  await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0);
  assert.ok(await demo.locator('video').evaluate(v => v.loop && v.muted && v.controls && v.playsInline));
  assert.match(clips[0], /\/forms\/db-lateral-raise.mp4$/);
  await demo.getByText('図に戻る').click();
  assert.equal(await page.locator('video').count(), 0);
  await closeSheet(page);
  assert.equal((await stored(page)).exercises.length, data.exercises.length);
  await press(page, '始める').click();
  await press(page, 'シーテッドバンドローイング 1回増やす').click();
  const before = await page.locator('.counter .num').textContent();
  await page.locator('.tr-top .form-button').click();
  assert.ok((await demo.innerText()).includes(plan.exercises[0].cue));
  await page.goBack();
  await demo.waitFor({ state: 'detached' });
  assert.equal(await page.locator('.counter .num').textContent(), before);
  assert.equal((await stored(page)).sessions.length, data.sessions.length);
  await principles(page);
  assert.deepEqual(errors, []);
});

test('a preview preserves search, selection and parent sheet even with missing media', async t => {
  const { page, close, errors } = await open({ data: fixture() });
  t.after(close);
  page.setDefaultTimeout(5000);
  await page.route('**/forms/**', route => route.abort());
  await manage(page);
  await page.getByRole('button', { name: '腕立て伏せを選択', exact: true }).click();
  await page.getByRole('button', { name: '腕立て伏せのフォーム見本', exact: true }).click();
  await sheet(page).getByText(/3D動画/).click();
  await sheet(page).getByText(/動画を再生できません/).waitFor();
  assert.equal(await sheet(page).locator('figcaption').count(), 2);
  await closeSheet(page);
  assert.equal(await page.getByRole('button', { name: '腕立て伏せを選択', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'バンドロウのフォーム見本' }).click();
  await sheet(page).getByText(/図を読み込めません/).waitFor();
  assert.equal(await sheet(page).locator('.go').count(), 0);
  assert.equal(await sheet(page).locator('figcaption:visible').count(), 2);
  await closeSheet(page);
  await pill(page, '一覧から追加').click();
  const list = page.locator('dialog.library');
  await list.getByRole('searchbox').fill('プランク');
  await list.getByText('サイドプランク', { exact: true }).click();
  await list.getByRole('button', { name: 'サイドプランクのフォーム見本' }).click();
  await sheet(page).getByText(/図を読み込めません/).waitFor();
  assert.equal(await sheet(page).locator('figure').count(), 1);
  assert.equal(await sheet(page).locator('.go').count(), 0);
  await page.goBack();
  await page.locator('.form-sheet').waitFor({ state: 'detached' });
  assert.equal(await list.getByRole('searchbox').inputValue(), 'プランク');
  assert.equal(await list.locator('.row[aria-pressed=true] span').textContent(), 'サイドプランク');
  await closeSheet(page);
  assert.deepEqual(errors, []);
});

test('resuming after a rename or an old nameless snapshot uses the current exercise form', async t => {
  const { page, close, errors } = await open({ data: fixture(), extra: singleMovePlan() });
  t.after(close);
  page.setDefaultTimeout(5000);
  await press(page, '始める').click();
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('kintore:data'));
    data.exercises[0].name = '膝付き腕立て伏せ';
    localStorage.setItem('kintore:data', JSON.stringify(data));
  });
  for (const missingName of [false, true]) {
    if (missingName) await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('kintore:training'));
      delete saved.training.daily.exercises[0].name;
      localStorage.setItem('kintore:training', JSON.stringify(saved));
    });
    await page.reload();
    assert.match(await page.locator('.with-preview img').getAttribute('src'), /knee-push-up/);
    await press(page, '続きから').click();
    await page.locator('.tr-top .form-button').click();
    assert.match(await sheet(page).locator('img').first().getAttribute('src'), /knee-push-up/);
    await closeSheet(page);
  }
  assert.deepEqual(errors, []);
});

test('form illustrations and a played clip can be opened again offline', async t => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.goto(base);
  await page.evaluate(async data => {
    localStorage.setItem('kintore:data', JSON.stringify(data));
    await navigator.serviceWorker.ready;
  }, fixture());
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  for (const offline of [false, true]) {
    await context.setOffline(offline);
    await page.reload();
    await manage(page);
    await page.getByRole('button', { name: '腕立て伏せのフォーム見本', exact: true }).click();
    await sheet(page).locator('img').evaluateAll(images => Promise.all(images.map(i => i.decode())));
    await sheet(page).getByText(/3D動画/).click();
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0);
    await closeSheet(page);
  }
});
