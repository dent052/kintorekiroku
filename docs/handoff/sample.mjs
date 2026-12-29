import { fixture } from '../../e2e/fixture.mjs';

// Screenshots may be published with the app. Only use synthetic training data and posts.
export async function seedDemo(page) {
  await page.evaluate(data => {
    localStorage.clear();
    localStorage.setItem('kintore:data', JSON.stringify(data));
    localStorage.setItem('kintore:posts', JSON.stringify([{
      id: 'example', at: new Date().toISOString(), kind: 'finding',
      text: '先週は朝に2回、予定どおり続けられました。'
    }]));
  }, fixture());
}
