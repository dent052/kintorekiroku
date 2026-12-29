// Screens of v9: home card + badge, coach timeline, after writing, empty coach. Usage: node docs/handoff/shots-v9.mjs <dir>
import { chromium } from 'playwright';
import { fixture } from '../../e2e/fixture.mjs';
const out = process.argv[2];
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium' });
const p = await (await b.newContext({ viewport: { width: 360, height: 760 }, hasTouch: true, timezoneId: 'Asia/Tokyo' })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://localhost:8080/');
const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('sv'); };
const data = fixture();
data.sessions.at(-1).note = '朝の時間を使ってみたい。週末に試します。'; data.sessions.at(-1).toCoach = true;
const posts = [
  { id: 'p1', at: day(0) + 'T07:23:00+09:00', kind: 'reading', text: '腕立て伏せには、壁に手をついて行う方法もあります。場所や使える時間に合わせて、今日の種目を選んでみましょう。', source: { title: 'Modified Push-Up', url: 'https://www.nasm.org/exercise-library' } },
  { id: 'p2', at: day(2) + 'T07:23:00+09:00', kind: 'reply', quote: '朝の時間を使ってみたい', text: '週末は朝食の前に5分だけ、予定に入れてみましょう。', ref: [] },
  { id: 'p3', at: day(3) + 'T07:23:00+09:00', kind: 'finding', text: '今週は月曜と木曜に、予定どおり短いメニューを完了しました。' }];
await p.evaluate(([d, posts]) => { localStorage.clear(); localStorage.setItem('kintore:data', JSON.stringify(d)); localStorage.setItem('kintore:posts', JSON.stringify(posts)); localStorage.setItem('kintore:seen', JSON.stringify(['p2', 'p3'])); }, [data, posts]);
await p.reload(); await p.waitForTimeout(1200);
let n = 0; const shot = async name => { await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png` }); };
await shot('home-card');
await p.click('.tabs >> text=コーチ'); await shot('coach-unread');
await p.fill('.compose input', '朝に5分だけ時間がある日は、何から始めるといいですか？'); await shot('typing');
await p.click('.compose .send'); await shot('after-send');
await p.evaluate(() => { localStorage.setItem('kintore:posts', '[]'); const d = JSON.parse(localStorage.getItem('kintore:data')); d.messages = []; d.sessions.forEach(s => s.toCoach = false); localStorage.setItem('kintore:data', JSON.stringify(d)); });
await p.reload(); await p.waitForTimeout(800); await p.click('.tabs >> text=コーチ'); await shot('coach-empty');
console.log('errors', errs); await b.close();
