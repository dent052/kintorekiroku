import { workoutCard } from './card.js';
import { library, starters, searchKey, sameExercise, routineChoices } from './library.js';
import { formGuide } from './forms.js';
import { burst, closeFx, soundEnabled, toggleSound } from './break.js';
import {
  compareSets, localDate, parseImport, value, load, recent, totalDays,
  firstSet, line, firstSetResult, lineText, prefill, rows, prKind, personalBest,
  menuExercises, setHistory, clearCount, weekHeat, history, bodyAvg7,
  weekStart, weekStats, toBase64Utf8, consultText, parsePosts,
  coachTimeline, unreadPosts, coachTimeLabel, coachWaitingNote, unrepliedCoachItems,
  exerciseExclusions, availableExercise, swapCandidates, replacementPrescription, adjustRemainingTargets, sameLoad,
  parsePlan, buildDailyPlan, fitDailyPlan, recordedTarget, plannedFirstSetResult, resolvePlanExercise, weeklyPartSets,
  phaseProgress, exerciseProgressComparison, latestLoadTransfer, COACH_PRINCIPLES, sessionCoaching,
  recordDelta, loadUpPoints, monthCalendar, moveBand, removeBand, carryLoad
} from './logic.js';

/** @typedef {import('./logic.js').Data} Data */

const app = document.querySelector('.app');
const view = document.querySelector('.see');
const dock = document.querySelector('.press');
const tabs = document.querySelector('.tabs');
const toastElement = document.querySelector('#toast');
const dialog = document.querySelector('#confirm-dialog');
let currentMode = 'today';
let screen = { mode: 'today', depth: 0 };
let pendingTab = null;
let menu;
let toastTimeout;
let recordsView = 'day';
let recordMonth = '';
let recordFilter = '';
let historyKind = 'all';
let historyLimit = 60;
let trendId = '';
let trendMetric = 'reps';
let trendSet = 0;
let trendDate = '';
let trendPeriod = '';
let calendarMonth = null; // 'YYYY-MM' shown in the records calendar; null = this month
try {
  trendId = localStorage.getItem('kintore:trendId') || '';
  const period = localStorage.getItem('kintore:trendPeriod');
  if (['4', '12'].includes(period)) trendPeriod = period;
  const saved = JSON.parse(localStorage.getItem('kintore:recordsView'));
  if (['day', 'exercise', 'analysis'].includes(saved)) recordsView = saved;
} catch {}

window.history.replaceState(screen, '');

/** @returns {Data} */
function loadData() {
  const empty = {
    version: 1,
    updatedAt: '',
    exercises: [],
    bands: [],
    templates: [],
    sessions: [],
    messages: [],
    skips: [],
    body: [],
    settings: { restSec: 90 }
  };

  let raw;
  try {
    raw = localStorage.getItem('kintore:data');
    if (raw === null) return empty;
    return parseImport(raw);
  } catch {
    if (raw !== undefined && raw !== null) {
      try {
        localStorage.setItem('kintore:data:broken', raw);
      } catch {
        // 退避できなくても元の記録は上書きしない。
      }
    }
    recovering = true;
    return empty;
  }
}

// 読み込みに失敗した間は復旧画面を出し、現行データ（kintore:data）を上書きしない。
let recovering = false;
/** @type {Data} */
let state = loadData();
menu = loadMenu();
if (recovering) {
  screen = { mode: 'recovery', depth: 0 };
  currentMode = 'recovery';
  window.history.replaceState(screen, '');
}

// 取り込み・復元で置き換える前に、いまの記録を別キーへ退避する。
function backupBeforeImport() {
  try {
    const current = localStorage.getItem('kintore:data') ?? JSON.stringify(state);
    localStorage.setItem('kintore:data:before-import', current);
    return true;
  } catch {
    toast('いまの記録を退避できませんでした。容量を確認してください');
    return false;
  }
}

// バックアップ読み込み・GitHub 復元・復旧画面が共有する、置き換えの共通処理。
function applyImport(imported) {
  if (!backupBeforeImport()) return;
  const previous = state;
  state = imported;
  if (!save()) {
    state = previous;
    return;
  }
  if (recovering) {
    recovering = false;
    menu = loadMenu();
    loadTraining();
    screen = { mode: 'today', depth: 0 };
    window.history.replaceState(screen, '');
    showScreen(screen);
    return;
  }
  render();
}

function save() {
  const updatedAt = state.updatedAt;
  state.updatedAt = new Date().toISOString();
  try {
    // shortcut: localStorage は約5MB上限、10年分程度で IndexedDB へ移行
    localStorage.setItem('kintore:data', JSON.stringify(state));
  } catch {
    state.updatedAt = updatedAt;
    toast('保存できませんでした。もう一度押してください');
    return false;
  }
  scheduleSync();
  return true;
}

let github = loadGithub();
let syncTimeout;
let pushing = false;
let syncVersion = 0;
let retryToastShown = false;
let feedbackCheckedAt = null;

function loadGithub() {
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem('kintore:github'));
  } catch {}
  return {
    owner: typeof stored?.owner === 'string' ? stored.owner.trim() : '',
    repo: typeof stored?.repo === 'string' ? stored.repo.trim() : '',
    token: typeof stored?.token === 'string' ? stored.token.trim() : '',
    lastSyncAt: stored?.lastSyncAt ?? null,
    dirty: stored?.dirty === true
  };
}

function configured(settings = github) {
  return [settings.owner, settings.repo, settings.token].every(text => text.trim());
}

function saveGithub() {
  try {
    localStorage.setItem('kintore:github', JSON.stringify(github));
  } catch {
    toast('保存できませんでした。容量を確認してください');
  }
  updateSyncStatus();
}

function syncStatus() {
  if (!configured()) return '未設定';
  if (github.dirty || !github.lastSyncAt) return '未保存の変更があります';
  const date = new Date(github.lastSyncAt);
  return `最終保存 ${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function updateSyncStatus() {
  const status = view.querySelector('[data-sync-status]');
  if (status) status.textContent = syncStatus();
}

function scheduleSync() {
  // shortcut: 単一端末前提で常に上書き。複数端末で使うなら updatedAt 比較を追加
  if (!configured()) return;
  syncVersion++;
  github.dirty = true;
  saveGithub();
  clearTimeout(syncTimeout);
  syncTimeout = setTimeout(pushData, 5000);
}

function githubUrl(settings, file) {
  return `https://api.github.com/repos/${encodeURIComponent(settings.owner)}/${encodeURIComponent(settings.repo)}/contents/${file}`;
}

function githubHeaders(settings) {
  return {
    Authorization: `Bearer ${settings.token}`,
    Accept: 'application/vnd.github+json'
  };
}

function decodeGithub(content) {
  const binary = atob(content.replace(/[\r\n]/g, ''));
  return new TextDecoder('utf-8').decode(
    Uint8Array.from(binary, character => character.charCodeAt(0))
  );
}

async function pushData() {
  if (!configured() || pushing) return;
  clearTimeout(syncTimeout);
  pushing = true;
  const settings = github;
  const version = syncVersion;
  const content = toBase64Utf8(JSON.stringify(state, null, 1));
  settings.dirty = true;
  saveGithub();
  let succeeded = false;
  try {
    const url = githubUrl(settings, 'data.json');
    const headers = githubHeaders(settings);
    const response = await fetch(url, { headers, cache: 'no-store' });
    let sha;
    if (response.ok) sha = (await response.json()).sha;
    else if (response.status !== 404) throw new Error();
    const result = await fetch(url, {
      method: 'PUT',
      headers,
      cache: 'no-store',
      body: JSON.stringify({
        message: 'sync ' + new Date().toISOString(),
        content,
        ...(sha ? { sha } : {})
      })
    });
    if (!result.ok) throw new Error();
    if (github === settings) {
      github.dirty = syncVersion !== version;
      github.lastSyncAt = new Date().toISOString();
      saveGithub();
    }
    succeeded = true;
  } catch {
    if (!retryToastShown) {
      retryToastShown = true;
      toast('GitHub に保存できませんでした（あとで再送します）');
    }
  } finally {
    pushing = false;
    if ((succeeded || github !== settings) && configured() && github.dirty) {
      clearTimeout(syncTimeout);
      syncTimeout = setTimeout(pushData, 5000);
    }
  }
}

async function restoreGithub() {
  if (!configured()) return;
  try {
    const response = await fetch(githubUrl(github, 'data.json'), {
      headers: githubHeaders(github), cache: 'no-store'
    });
    if (!response.ok) throw new Error('読み込めないファイルです');
    const file = await response.json();
    const imported = parseImport(decodeGithub(file.content));
    if (!await confirmDialog('GitHub の記録で置き換えます。よろしいですか？')) return;
    applyImport(imported);
  } catch {
    toast('読み込めないファイルです');
  }
}

async function fetchFeedback() {
  if (!configured()) return;
  const now = Date.now();
  if (feedbackCheckedAt !== null && now - feedbackCheckedAt < 60000) return;
  feedbackCheckedAt = now;
  const settings = github;
  await Promise.all([['posts', parsePosts], ['plan', parsePlan]].map(async ([key, parse]) => {
    try {
      const response = await fetch(githubUrl(settings, key + '.json'), {
        headers: githubHeaders(settings), cache: 'no-store'
      });
      if (!response.ok) return;
      const parsed = parse(decodeGithub((await response.json()).content));
      if (!parsed || github !== settings) return;
      const raw = JSON.stringify(parsed);
      if (localStorage.getItem('kintore:' + key) === raw) return;
      localStorage.setItem('kintore:' + key, raw);
      if (['today', 'records', 'coach'].includes(currentMode)) render();
    } catch {}
  }));
}

function loadPlan() {
  try {
    return parsePlan(localStorage.getItem('kintore:plan'));
  } catch {
    return null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && github.dirty) pushData();
  // アプリに戻ったときにコーチ便を取り直す（開き直さなくても新着が出る）。
  if (document.visibilityState === 'visible') {
    if (currentMode === 'today' && displayedDate !== localDate(new Date())) render();
    fetchFeedback();
  }
});

let installEvent;
let installed = false;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installEvent = event;
});
window.addEventListener('appinstalled', () => {
  installed = true;
  installEvent = null;
  document.querySelector('.install-entry')?.remove();
  document.querySelector('dialog.install-guide[open]')?.close();
});

window.addEventListener('online', () => {
  if (github.dirty) pushData();
});

function uid(prefix) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `${prefix}_${suffix}`;
}

function loadMenu() {
  try {
    const stored = JSON.parse(localStorage.getItem('kintore:menu'));
    if (stored?.kind === 'same' ||
        (stored?.kind === 'template' && typeof stored.templateId === 'string') ||
        (stored?.kind === 'custom' && Array.isArray(stored.exerciseIds))) return stored;
  } catch {}
  return state.sessions.length ? { kind: 'same' } : { kind: 'custom', exerciseIds: [] };
}

function saveMenu(next) {
  try {
    localStorage.removeItem('kintore:daily');
    localStorage.removeItem('kintore:variant');
    localStorage.removeItem('kintore:swaps');
    localStorage.setItem('kintore:menu', JSON.stringify(next));
    localStorage.setItem('kintore:manual', JSON.stringify(localDate(new Date())));
  } catch {
    toast('保存できませんでした。容量を確認してください');
    return false;
  }
  menu = next;
  variant = 'custom';
  return true;
}

function lightToday() {
  try {
    return JSON.parse(localStorage.getItem('kintore:light')) === localDate(new Date());
  } catch {
    return false;
  }
}

function showScreen(next) {
  if (currentMode === 'train' && next.mode !== 'train') {
    wakeLock?.release().catch(() => {});
    wakeLock = null;
  }
  screen = next;
  currentMode = next.mode;
  render();
  if (currentMode === 'train') requestWakeLock();
}

function go(mode, details = {}) {
  const next = { mode, depth: screen.depth + (mode === 'summary' ? 0 : 1), ...details };
  if (mode === 'summary' || window.history.state?.sheet) {
    window.history.replaceState(next, '');
  } else {
    window.history.pushState(next, '');
  }
  showScreen(next);
}

function selectTab(mode) {
  if (mode === 'today') {
    returnHome();
    return;
  }
  if (screen.depth > 1) {
    pendingTab = mode;
    window.history.go(1 - screen.depth);
    return;
  }
  if (currentMode === mode) return;
  if (currentMode === 'today') {
    go(mode);
    return;
  }
  const next = { mode, depth: 1 };
  window.history.replaceState(next, '');
  showScreen(next);
}

function returnHome() {
  if (currentMode === 'summary') {
    training = null;
    saveTraining();
  }
  if (screen.depth) window.history.go(-screen.depth);
  else if (currentMode !== 'today') showScreen({ mode: 'today', depth: 0 });
}

function back() {
  window.history.back();
}

let formParent = null;
window.addEventListener('popstate', event => {
  const next = event.state ?? { mode: 'today', depth: 0 };
  const open = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (open && open.dataset.historySheet !== next.sheet) open.close();
  // A read-only preview must not rebuild the editor and lose unsaved selections.
  const fromForm = formParent === screen && next.mode === currentMode && next.depth === screen.depth;
  formParent = null;
  if (next.sheet || fromForm) return;
  if (!open && currentMode === 'summary' && next.mode !== 'summary') {
    training = null;
    saveTraining();
  }
  const { sheet, ...destination } = next;
  showScreen(destination);
  if (pendingTab) {
    const mode = pendingTab;
    pendingTab = null;
    selectTab(mode);
  }
});

function trackSheet(sheet) {
  const token = uid('sheet');
  sheet.dataset.historySheet = token;
  const next = { ...screen, sheet: token };
  // シートを続けて開く操作では、閉じかけのシートの履歴を引き継ぐ。
  if (window.history.state?.sheet && !document.querySelector('dialog[open]')) {
    window.history.replaceState(next, '');
  } else {
    window.history.pushState(next, '');
  }
  sheet.addEventListener('close', () => {
    if (window.history.state?.sheet === token) window.history.back();
  }, { once: true });
}

function homeButton() {
  const button = action('ホーム', returnHome, 'home');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', 'M2 8 8 2.5 14 8M4 7v6.5h8V7');
  svg.append(path);
  button.prepend(svg);
  return button;
}

const slides = {};

// 選んだ印を前の位置から今の位置へすべらせる。途中で描き直されても、続きから動く
function slidePill(key, pill, to) {
  pill.style.setProperty('--at', to);
  const last = slides[key];
  if (!last || last.to !== to) slides[key] = { from: last ? last.to : to, to, start: performance.now() };
  const run = slides[key];
  const elapsed = performance.now() - run.start;
  if (run.from === to || elapsed >= 420 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  pill.animate([{ transform: `translateX(${run.from * 100}%)` }, { transform: `translateX(${to * 100}%)` }],
    { duration: 420, easing: 'cubic-bezier(.34,1.56,.64,1)' }).currentTime = elapsed;
}

function renderTabs() {
  tabs.hidden = !['today', 'records', 'detail', 'coach', 'exercises', 'settings'].includes(currentMode);
  tabs.replaceChildren();
  const current = currentMode === 'detail' ? 'records' : currentMode === 'exercises' ? 'settings' : currentMode;
  const icons = [
    ['today', '今日', '<path d="M3 11 12 3.5 21 11M5.5 9.5V20h13V9.5"/>'],
    ['records', '進捗', '<path d="M4 20V14h5V9h5V4h6v16z"/>'],
    ['coach', 'コーチ', '<path d="M4 5h16v11H9l-5 4z"/>'],
    ['settings', '設定', '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>']
  ];
  for (const [mode, name, drawing] of icons) {
    const button = action(name, () => selectTab(mode));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = drawing;
    button.prepend(svg);
    if (mode === current) button.setAttribute('aria-current', 'page');
    if (mode === 'coach') {
      const { posts, seen } = coachFeed();
      const unread = unreadPosts(posts, seen).length;
      if (unread) button.append(element('i', String(unread), 'badge'));
    }
    tabs.append(button);
  }
  const index = icons.findIndex(([mode]) => mode === current);
  if (index < 0) return;
  const bar = element('i', '', 'bar');
  bar.setAttribute('aria-hidden', 'true');
  tabs.append(bar);
  slidePill('tabs', bar, index);
}

const tabModes = ['today', 'records', 'coach', 'settings'];
let slide = null;
let swipeStart = null;
app.addEventListener('touchstart', event => {
  const touch = event.touches[0];
  swipeStart = event.touches.length === 1 &&
    !event.target.closest('input, textarea, select, .chips, .matrix, .trend-modes, .chosen-list, .saved-routines')
    ? { x: touch.clientX, y: touch.clientY, t: Date.now() } : null;
}, { passive: true });
app.addEventListener('touchcancel', () => { swipeStart = null; });
app.addEventListener('touchend', event => {
  if (!swipeStart) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - swipeStart.x;
  const dy = touch.clientY - swipeStart.y;
  const elapsed = Date.now() - swipeStart.t;
  swipeStart = null;
  if (elapsed > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 2) return;
  if (tabModes.includes(currentMode)) {
    const next = tabModes[tabModes.indexOf(currentMode) + (dx < 0 ? 1 : -1)];
    if (!next) return;
    slide = dx < 0 ? 'slide-next' : 'slide-prev';
    selectTab(next);
    return;
  }
  if (currentMode !== 'train') return;
  moveExercise(dx < 0 ? 1 : -1);
  view.classList.remove('slide-next', 'slide-prev');
  void view.offsetWidth;
  view.classList.add(dx < 0 ? 'slide-next' : 'slide-prev');
}, { passive: true });

// 同じ画面の描き直し（コーチ便の新着など）では読んでいた位置を保ち、画面が変わったら先頭から出す。
// トレーニング中は種目の切り替えも描き直しなので、従来どおり先頭へ戻す。
let renderedScreen = null;

function render() {
  closeFx();
  stopCounter();
  const scrollTop = screen === renderedScreen && currentMode !== 'train' ? view.scrollTop : 0;
  renderedScreen = screen;
  app.dataset.mode = currentMode;
  view.className = currentMode === 'settings' || currentMode.endsWith('-editor')
    ? 'see slab' : ['records', 'coach', 'exercises'].includes(currentMode) ? 'see list' : 'see';
  view.replaceChildren();
  view.scrollTop = 0;
  dock.className = ['today', 'exercises'].includes(currentMode) ? 'press slim' : 'press';
  dock.replaceChildren();
  if (currentMode === 'today') renderToday();
  else if (currentMode === 'records') renderRecords();
  else if (currentMode === 'coach') renderCoach();
  else if (currentMode === 'detail') renderDetail();
  else if (currentMode === 'exercises') renderExercises();
  else if (currentMode === 'settings') renderSettings();
  else if (currentMode === 'exercise-editor') {
    editExercise(state.exercises.find(ex => ex.id === screen.id), false);
  } else if (currentMode === 'band-editor') {
    editBand(state.bands.find(band => band.id === screen.id), false);
  } else if (currentMode === 'template-editor') {
    editTemplate(state.templates.find(template => template.id === screen.id), false);
  } else if (currentMode === 'summary' || currentMode === 'recap') renderSummary();
  else if (currentMode === 'recovery') renderRecovery();
  else renderTrain();
  renderTabs();
  if (scrollTop) view.scrollTop = scrollTop;
  if (!recovering) saveTraining();
  if (slide) {
    void view.offsetWidth;
    view.classList.add(slide);
    slide = null;
  }
}

function coachFeed() {
  let posts = [];
  let seen = [];
  try {
    posts = parsePosts(localStorage.getItem('kintore:posts') ?? '[]');
  } catch {}
  try {
    const stored = JSON.parse(localStorage.getItem('kintore:seen'));
    if (Array.isArray(stored)) seen = stored.filter(id => typeof id === 'string');
  } catch {}
  return { posts, seen };
}

function markSeen(items) {
  const { seen } = coachFeed();
  const displayed = items.map(item => item.id);
  try {
    localStorage.setItem('kintore:seen', JSON.stringify([
      ...seen.filter(id => !displayed.includes(id)), ...displayed
    ].slice(-500)));
  } catch {
    toast('保存できませんでした。容量を確認してください');
  }
}

const coachLabels = { reply: '返信', nudge: '今夜のメニュー', weekly: '週のまとめ', finding: '発見', reading: '読み物' };

function workoutInsight(today, daily) {
  const latest = state.sessions.reduce((last, item) =>
    item.sets.length && item.date <= today && (!last || item.date >= last.date) ? item : last, null);
  const card = element('section', '', 'insight');
  const heading = element('div', '', 'coach-byline');
  heading.append(coachAvatar(), element('b', '記録からのアドバイス'));
  card.append(heading);
  if (!latest) {
    card.append(element('p', '初回は同じフォームで繰り返せる回数を記録します。次回から変化を確認できます。'));
    view.append(card);
    return;
  }
  heading.append(element('small', shortDate(latest.date)));
  const choices = element('div', '', 'coach-choices');
  const body = element('div', '', 'coach-body');
  const ids = [...new Set(latest.sets.map(set => set.exerciseId))];
  const goals = latest.date < today && training?.date !== today && !lightToday()
    ? challengeOptions(daily.exercises.map(item => item.exerciseId), today, daily) : [];
  const items = ids.map(id => {
    const ex = state.exercises.find(item => item.id === id);
    const sets = latest.sets.filter(set => set.exerciseId === id);
    const before = previousSetsFor(ex, latest.date);
    const { changes } = compareSets(ex, sets, before);
    return { ex, sets, before, changes };
  });
  function select(item) {
    const { ex, sets, before, changes } = item;
    [...choices.children].forEach((button, index) => button.setAttribute('aria-pressed', String(items[index] === item)));
    const unit = ex.type === 'time' ? '秒' : '回';
    const later = changes.findIndex((gain, i) => i > 0 && gain > 0);
    const gain = later >= 0 ? later : changes.findIndex(n => n > 0);
    const loss = changes.findIndex(n => n < 0);
    const i = latest.light ? 0 : gain >= 0 ? gain : loss >= 0 ? loss : changes[1] === 0 ? 1 : 0;
    const n = value(ex, sets[i]);
    const delta = changes[i];
    const load = loadText(ex, sets[i]);
    const position = (i + 1) + 'セット目';
    const result = position + '　' + (latest.light || delta == null || !delta ? n : signed(delta)) + unit;
    const goal = goals.find(g => g.id === ex.id && g.index === i);
    const next = goal?.goal ?? n + 1;
    let advice;
    let offer = false;
    if (daily.avoidParts.includes(ex.part)) {
      advice = ex.part + 'の種目を次回の候補から外しています。';
    } else if (!availableExercise(ex, daily)) {
      advice = ex.name + 'を次回の候補から外しています。';
    } else if (latest.light) {
      advice = '軽めの日の記録です。通常日の比較には含めません。';
    } else if (delta == null) {
      advice = (before[i] ? '前回とは負荷が違います。' : '初回の記録が次の目安になります。') +
        '次も同じ条件で' + n + unit + '、最後までフォームを保てるか確認します。';
    } else if (delta < 0) {
      advice = '前回は' + value(ex, before[i]) + unit + '。' + (i ? '次回はこのセットの前に休憩を15秒延ばしてみてください。' : '次回は少し軽めに始めてください。') +
        'フォームが崩れそうな場合はそこで止めてください。';
    } else if (delta > 0) {
      advice = '前回の' + value(ex, before[i]) + unit + 'から' + n + unit + 'に伸びました。' +
        (i ? '次も序盤に飛ばしすぎず、このセットで' : '次は同じフォームでもう一度') + n + unit + 'を目指します。';
    } else if (next <= (ex.type === 'time' ? 600 : 200)) {
      advice = '前回と同じ' + n + unit + '。' + (i ? '1セット目はそのままで、次はここだけ' : '次は余裕があれば') +
        next + unit + 'を目指します。';
      offer = !!goal;
    } else advice = '前回と同じ記録です。次も一定のペースで、最後までフォームを保ちます。';
    body.replaceChildren(element('h2', ex.name + (load ? ' ・ ' + load : '')),
      element('strong', result), element('p', advice));
    if (offer) body.append(action(next + unit + 'を目標にする', () => {
      focusPick = goal;
      returnHome();
    }, 'pill adopt-goal'));
    body.append(action('推移を見る ›', () => go('detail', { id: ex.id, from: 'coach' }), 'pill trend-link'));
  }
  if (items.length > 1) {
    for (const item of items) choices.append(action(item.ex.name, () => select(item), 'pill'));
    card.append(choices);
  }
  card.append(body);
  select(items.find(item => item.changes.some((gain, i) => i > 0 && gain > 0)) ??
    items.find(item => item.changes.some(gain => gain > 0)) ?? items[0]);
  view.append(card);
}

function transferText(ex, transfer) {
  const t = transfer;
  return shortDate(t.fromDate) + ' ' + t.fromLoadLabel + ' ' + t.fromValue + unit(ex) +
    ' → ' + shortDate(t.toDate) + ' ' + t.toLoadLabel + ' ' + t.toValue + unit(ex);
}

function coachPrinciples() {
  const { sheet, content } = homeSheet('指導の根拠');
  sheet.classList.add('coach-sheet');
  function reference(source, className) {
    const section = element('section', '', className);
    section.append(element('p', source.text), formLink(source.title, source.url));
    content.append(section);
  }
  content.append(element('h3', '休む日と運動の中止基準'));
  reference(COACH_PRINCIPLES.safety, 'safety');
  content.append(element('h3', 'このアプリの決め方'));
  const rules = element('ul');
  for (const rule of COACH_PRINCIPLES.rules) rules.append(element('li', rule));
  content.append(rules, element('h3', '研究で確認されたこと'));
  for (const source of COACH_PRINCIPLES.research) reference(source, 'research');
}

function coachHistory(repliesOnly) {
  const now = new Date();
  const { posts, seen } = coachFeed();
  const unread = new Set(unreadPosts(posts, seen).map(post => post.id));
  const timeline = coachTimeline(state, posts).filter(item => !repliesOnly || item.kind === 'reply');
  const pending = unrepliedCoachItems(state, posts);
  const waiting = new Set(pending.map(item => item.id));
  const next = configured() && coachWaitingNote(pending, now);
  const { content, sheet } = homeSheet(repliesOnly ? 'コーチからの返信' : '過去のやり取り');
  sheet.classList.add('coach-sheet', 'history-sheet');
  if (!timeline.length) {
    content.append(element('p', repliesOnly ? 'まだ返信はありません。' : 'まだやり取りはありません。', 'empty'));
  } else {
    const list = element('div', '', 'tl');
    for (const item of timeline) {
      const coach = Object.hasOwn(coachLabels, item.kind);
      const row = element('article', '', 'tw' + (coach && unread.has(item.id) ? ' unread' : ''));
      const body = element('div');
      const who = element('p', coach ? 'コーチ' : '自分', 'who');
      // アイコンは名前の行の左に置く（並び順は CSS の order）
      who.append(coach ? coachAvatar() : element('span', '自分', 'av me'));
      if (coach && unread.has(item.id)) who.append(element('i', '', 'dot'));
      who.append(element('small', coachTimeLabel(item.at, now) +
        (item.kind === 'memo' ? ' ・ トレーニングのメモ' : item.kind === 'reflection' ? ' ・ 振り返り' : '')));
      if (coach) who.append(element('span', coachLabels[item.kind], 'tag'));
      body.append(who);
      if (item.kind === 'reply' && item.quote) body.append(element('p', item.quote, 'q'));
      body.append(element('p', item.text, 't'));
      if (coach && item.source) {
        try {
          const url = new URL(item.source.url);
          if (['http:', 'https:'].includes(url.protocol)) {
            const source = element('a', '', 'src');
            source.href = url.href;
            source.target = '_blank';
            source.rel = 'noopener noreferrer';
            source.append(element('b', item.source.title ?? ''), document.createTextNode(url.hostname));
            body.append(source);
          }
        } catch {}
      }
      row.append(body);
      list.append(row);
      if (!coach && waiting.has(item.id)) {
        list.append(element('p', next?.id === item.id ? next.text : '返信待ちです。', 'note'));
      }
    }
    content.append(list);
  }
  markSeen(timeline.filter(item => Object.hasOwn(coachLabels, item.kind)));
  render();
}

let coachDraft = '';

function latestReplyCard(reply) {
  const card = element('section', '', 'latest-reply slab');
  const heading = element('div', '', 'coach-byline');
  heading.append(coachAvatar(), element('h2', '最新の返信'));
  card.append(heading);
  if (reply.quote) card.append(element('blockquote', reply.quote));
  card.append(element('p', reply.text));
  return card;
}

function planFocus(plan) {
  const groups = new Map();
  for (const item of plan.exercises) {
    const ex = resolvePlanExercise(state, item);
    if (!ex) continue;
    if (!groups.has(ex.part)) groups.set(ex.part, []);
    groups.get(ex.part).push(ex);
  }
  if (!groups.size) return;
  const card = element('section', '', 'plan-focus');
  card.append(element('h2', '計画の狙い'));
  for (const [part, moves] of groups) {
    const row = element('div', '', 'focus-row');
    row.append(element('h3', part));
    moves.forEach((ex, index) => {
      const cell = element('div');
      if (moves.length > 1) cell.append(element('b', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[index] ?? String(index + 1), 'num'));
      cell.append(element('strong', ex.name));
      if (ex.focus.trim()) cell.append(element('p', ex.focus));
      row.append(cell);
    });
    card.append(row);
  }
  view.append(card);
}

function renderCoach() {
  const today = localDate(new Date());
  const plan = loadPlan();
  const daily = buildDailyPlan(state, plan, today);
  const active = daily.status === 'ready';
  const counts = weeklyPartSets(state, today);
  const priority = active ? plan.priority : state.settings.coach?.priorityParts ?? [];
  const strategy = element('section', '', 'strategy');
  strategy.append(element('small', '今の方針'),
    element('h2', active ? plan.phase.goal : planStatus(daily.status) + ' ・ 暫定メニュー'));
  if (priority.length) {
    const facts = priority.map(part => {
      const goal = active ? plan.phase.weeklySets[part] : null;
      return part + 'は' + (counts[part] ?? 0) + (goal == null ? '' : ' / ' + goal) + 'セット';
    });
    strategy.append(element('b', '今週の優先部位　' + priority.join('・')),
      element('p', facts.join('、') + 'です。'));
    const remaining = priority.filter(part => active && !daily.avoidParts.includes(part) &&
      (counts[part] ?? 0) < plan.phase.weeklySets[part]);
    if (remaining.length) {
      const gaps = remaining.map(part => part + 'はあと' + (plan.phase.weeklySets[part] - (counts[part] ?? 0)) + 'セット');
      strategy.append(element('p', '週の目安まで、' + gaps.join('、') + 'です。'));
    }
  }
  if (!priority.length || !daily.exercises.length) strategy.append(element('p', daily.reason));
  else if (daily.avoidParts.length) strategy.append(element('p', daily.avoidParts.join('・') + 'を除外しています。'));
  const review = element('section', '', 'review');
  review.append(element('h2', '今回の見直し'));
  if (active && plan.review) {
    review.append(element('strong', plan.review.decision), element('p', plan.review.reason));
  } else review.append(element('p', plan && !active
    ? '現在は計画期間外です。' : '見直しの内容はまだ届いていません。'));
  const latest = state.exercises.map(ex => ({ ex, change: latestLoadTransfer(state, ex.id, today) }))
    .filter(row => row.change).sort((a, b) => b.change.toDate.localeCompare(a.change.toDate))[0];
  if (latest) review.append(element('p', latest.ex.name + '　' + transferText(latest.ex, latest.change), 'transfer'));
  if (active && plan.reviewOn) review.append(element('p', '次の見直し　' + shortDate(plan.reviewOn), 'next'));
  const { posts, seen } = coachFeed();
  const unread = unreadPosts(posts, seen);
  const replies = coachTimeline(state, unread).filter(item => item.kind === 'reply');
  const heading = element('div', '', 'coach-heading');
  heading.append(element('h1', 'コーチ', 'h1'));
  const [latestUpdate] = [plan?.generatedAt, ...posts.map(post => post.at)]
    .filter(at => at && Number.isFinite(Date.parse(at)))
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  if (latestUpdate) {
    const label = latestUpdate === plan?.generatedAt ? '計画更新' : '最終投稿';
    heading.append(element('small', label + '　' + coachTimeLabel(latestUpdate, new Date())));
  }
  view.append(heading);
  if (replies.length) view.append(latestReplyCard(replies[0]));
  view.append(strategy);
  if (active) planFocus(plan);
  view.append(review);
  function link(label, open, count = 0) {
    const button = action(label, open, 'coach-link');
    if (count) button.append(element('b', '未読 ' + count + '件'));
    button.append(element('span', '›', 'chev'));
    view.append(button);
  }
  link('コーチからの返信', () => coachHistory(true), replies.length);
  link('過去のやり取り', () => coachHistory(false), unread.length - replies.length);
  link('指導の根拠', coachPrinciples);
  const waiting = unrepliedCoachItems(state, posts).length;
  if (waiting) view.append(element('p', waiting + '件の返信待ちです。', 'note'));
  const connected = configured();
  const lastPost = posts[0]?.at.slice(0, 10) ?? '';
  if ((!connected && !posts.length) ||
      (!unread.length && state.sessions.some(s => s.sets.length && s.date > lastPost && s.date <= today))) {
    workoutInsight(today, dailyMenu(today));
  }
  dock.className = 'press compose';
  if (replies.length) dock.append(action('返信を既読にする', () => {
    markSeen([replies[0]]);
    render();
    view.scrollTop = 0;
  }, 'pill read-reply'));
  const input = element('textarea');
  input.rows = 1;
  input.value = coachDraft;
  input.placeholder = connected ? 'コーチに書く…' : '振り返りを書く…';
  input.maxLength = 1000;
  input.setAttribute('aria-label', connected ? 'コーチに書く' : '振り返りを書く');
  const send = action(connected ? '送る' : '保存', () => {
    const text = input.value.trim();
    if (!text) return;
    const key = connected ? 'messages' : 'reflections';
    const previous = state[key];
    state[key] = [{ id: uid('m'), at: new Date().toISOString(), text },
      ...(Array.isArray(previous) ? previous : [])];
    if (!save()) {
      state[key] = previous;
      return;
    }
    coachDraft = '';
    render();
  }, 'send');
  send.disabled = !coachDraft.trim();
  input.addEventListener('input', () => {
    coachDraft = input.value;
    send.disabled = !coachDraft.trim();
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  });
  dock.append(input, send);
  if (coachDraft) input.style.height = input.scrollHeight + 'px';
  fetchFeedback();
}

let displayedDate;
let variant = 'standard';
let variantDate = localDate(new Date());
try {
  const saved = JSON.parse(localStorage.getItem('kintore:variant'));
  if (saved?.date === variantDate && ['short', 'alt'].includes(saved.variant)) variant = saved.variant;
  if (JSON.parse(localStorage.getItem('kintore:manual')) === localDate(new Date())) variant = 'custom';
} catch {}

function lastReport(today) {
  return state.sessions.filter(s => s.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date)).at(-1);
}

// 再開用の入力状態とは別に、終了した日の確定メニューを残す。
function saveDaily(session, daily) {
  localStorage.setItem('kintore:daily', JSON.stringify({ date: session.date, sessionId: session.id, daily }));
}

function finishedMenu(today) {
  try {
    const saved = JSON.parse(localStorage.getItem('kintore:daily'));
    if (saved?.date !== today || !state.sessions.some(s => s.date === today && s.id === saved.sessionId && s.sets.length)) return;
    const daily = saved.daily;
    const exclusions = exerciseExclusions(state, today);
    if (!validDaily(daily) || ['avoidParts', 'jointExercises'].some(key =>
      JSON.stringify(daily[key]) !== JSON.stringify(exclusions[key]))) return;
    daily.exercises = daily.exercises.filter(item =>
      availableExercise(state.exercises.find(ex => ex.id === item.exerciseId), exclusions));
    return daily;
  } catch {}
}

function dailyMenu(today, initialSets) {
  const finished = finishedMenu(today);
  if (finished) return finished;
  if (variantDate !== today && variant !== 'custom') variant = 'standard';
  if (variant === 'custom') {
    try {
      if (JSON.parse(localStorage.getItem('kintore:manual')) !== today) variant = 'standard';
    } catch {}
  }
  // avoidParts は指定しなければ、直近の違和感回答（解除の [] を含む）を使う。
  const daily = buildDailyPlan(state, loadPlan(), today, { variant });
  if (variant !== 'custom') return applyTodaySwaps(daily, today);
  const light = lightToday();
  const exercises = activeMenuExercises(today).flatMap(exerciseId => {
    const ex = resolvePlanExercise(state, { exerciseId });
    if (!ex || !availableExercise(state.exercises.find(e => e.id === exerciseId), daily)) return [];
    const previous = prefill(state, exerciseId, today);
    const initial = rows(previous, light ? 1 : initialSets ?? plannedSets(exerciseId, today) ?? previous.length);
    return [{ ...ex, sets: initial.length, initial, targets: initial.map(set => value(ex, set)) }];
  });
  return applyTodaySwaps({ ...daily, variant, planId: null, exercises, light }, today);
}

const preferences = [['prefer', '優先'], [undefined, '標準'], ['less', '控えめ'], ['avoid', '除外']];

function setPreference(ex, preference) {
  if (preference) ex.preference = preference;
  else delete ex.preference;
}

function savePreference(ex, preference) {
  const previous = ex.preference;
  const added = !state.exercises.includes(ex);
  if (added) state.exercises.push(ex);
  setPreference(ex, preference);
  if (save()) return true;
  if (added) state.exercises.pop();
  setPreference(ex, previous);
  return false;
}

// 入れ替えは当日限り。元のテンプレートやコーチの計画には書き込まない。
function todaySwaps(today, daily) {
  const key = JSON.stringify([today, daily.planId, daily.variant]);
  try {
    const saved = JSON.parse(localStorage.getItem('kintore:swaps'));
    if (saved?.key === key && Array.isArray(saved.moves)) return saved;
  } catch {}
  return { key, moves: [] };
}

function swappedItem(daily, exerciseId, sets, today) {
  const plan = loadPlan();
  if (daily.variant !== 'custom') {
    return replacementPrescription(state, exerciseId, sets, today, plan?.id === daily.planId ? plan : null);
  }
  const ex = resolvePlanExercise(state, { exerciseId });
  const initial = rows(prefill(state, exerciseId, today), sets);
  return { ...ex, sets, initial, targets: initial.map(set => value(ex, set)) };
}

function fitSwaps(daily, completed) {
  if (daily.variant === 'custom') return daily;
  return { ...daily, ...fitDailyPlan(daily.exercises, daily.variant, state.settings, completed) };
}

function applyTodaySwaps(daily, today) {
  const { moves } = todaySwaps(today, daily);
  if (!moves.length) return daily;
  for (const move of moves) {
    const source = daily.exercises.find(item => item.exerciseId === move?.from);
    const ex = state.exercises.find(ex => ex.id === move?.to);
    if (!source || !availableExercise(ex, daily) || ex.part !== source.part) continue;
    const count = Number.isSafeInteger(move.sets) && move.sets > 0 ? Math.min(source.sets, move.sets) : source.sets;
    if (ex.id === move.from) {
      source.sets = count;
      source.targets = source.targets.slice(0, count);
      if (source.initial) source.initial = source.initial.slice(0, count);
      continue;
    }
    const next = swappedItem(daily, ex.id, count, today);
    next.swappedFrom = move.from;
    // ライブラリから追加した直後は暫定メニューにも同じ種目が入ることがある。
    daily.exercises = daily.exercises.filter(item => item.exerciseId !== ex.id)
      .map(item => item === source ? next : item);
  }
  return fitSwaps(daily, state.sessions.find(s => s.date === today)?.sets);
}

function swapExercise(daily, item, id, entry) {
  const today = localDate(new Date());
  const session = state.sessions.find(s => s.date === today);
  const done = session?.sets.filter(set => set.exerciseId === item.exerciseId).length ?? 0;
  const sets = (entry?.goal ?? item.sets) - done;
  if (sets <= 0) return false;
  const from = item.swappedFrom ?? item.exerciseId;
  const next = { ...swappedItem(daily, id, sets, today), swappedFrom: from };
  const items = [...daily.exercises];
  const position = items.indexOf(item);
  if (position < 0) items.push(next);
  else if (done) {
    // 実施分の種目と判定目標はそのままに、未実施分だけを置き換える。
    const finished = { ...item, sets: done, targets: item.targets.slice(0, done) };
    if (item.initial) finished.initial = item.initial.slice(0, done);
    items.splice(position, 1, finished, next);
  } else items[position] = next;
  const updated = fitSwaps({ ...daily, exercises: items }, session?.sets);
  const replacement = updated.exercises.find(ex => ex.exerciseId === id);
  if (!replacement) {
    toast('残り時間に収まる種目を選んでください。');
    return false;
  }
  const saved = todaySwaps(today, daily);
  saved.moves = saved.moves.filter(move => move?.from !== from);
  if (from !== id || done) saved.moves.push({ from, to: id, sets });
  try {
    if (!entry && session?.sets.length) saveDaily(session, updated);
    else localStorage.setItem('kintore:swaps', JSON.stringify(saved));
  } catch {
    toast('入れ替えを保存できませんでした。');
    return false;
  }
  if (!entry) return true;

  const oldIds = new Set(daily.exercises.map(ex => ex.exerciseId));
  const index = training.entries.indexOf(entry);
  training.entries.splice(index + (done ? 1 : 0), done ? 0 : 1, prescribedEntry(replacement));
  if (training.daily) training.daily = updated;
  // 後続の種目が短くなっても、入力済みの値や途中追加した種目は維持する。
  training.entries = training.entries.filter(e => {
    if (done && e === entry) {
      entry.goal = done;
      entry.sets.length = done;
      return true;
    }
    if (!oldIds.has(e.id)) return true;
    const goal = updated.exercises.find(ex => ex.exerciseId === e.id)?.sets;
    if (!goal) return false;
    if (goal < e.goal) {
      e.goal = goal;
      e.sets.length = goal;
      if (e.adjusted) e.adjusted.length = goal;
    }
    return true;
  });
  training.index = training.entries.findIndex(e => e.id === id);
  if (training.focus && !training.entries.some(e => e.id === training.focus.id && e.goal > training.focus.index)) {
    training.focus = null;
  }
  dismissVerdict();
  return true;
}

function swapButton(daily, item, entry) {
  const button = action('⇄', () => {
    const { sheet, content } = homeSheet(item.name);
    const source = state.exercises.find(ex => ex.id === item.exerciseId) ?? item.newExercise;
    choices(content, '相性', preferences, source.preference, preference => {
      if (!savePreference(source, preference)) return;
      sheet.close();
      render();
    });
    const today = localDate(new Date());
    const excluded = entry ? training.entries.map(e => e.id) : daily.exercises.map(ex => ex.exerciseId);
    const session = state.sessions.find(s => s.date === today);
    excluded.push(...(session?.sets.map(set => set.exerciseId) ?? []));
    if (entry && completedSets(entry) >= entry.goal) return;
    const options = swapCandidates(state, source.id, { today, source, excludeIds: excluded });
    const more = library.filter(ex => ex.part === source.part && !daily.avoidParts?.includes(ex.part) &&
      !sameExercise(source, ex) &&
      (ex.type !== 'band' || state.bands.length) && !state.exercises.some(e => sameExercise(e, ex)) &&
      !daily.exercises.some(e => sameExercise(e, ex)));
    content.append(element('h3', entry && completedSets(entry) ? '残りのセットを入れ替える' : '入れ替える'));
    if (!options.length && !more.length) content.append(element('p', '同じ部位の候補がありません。'));
    for (const ex of [...options, ...more]) {
      const pick = action(ex.name, () => {
        const id = ex.id ?? addExercises([ex], false)?.[0];
        if (!id || !swapExercise(daily, item, id, entry)) return;
        sheet.close();
        render();
      }, 'row');
      content.append(withFormButton(pick, ex));
    }
  }, 'pill swap');
  button.setAttribute('aria-label', item.name + 'の入れ替え・相性');
  return button;
}

function menuRow(row, daily, id, resume = false) {
  const entry = resume ? training.entries.find(e => e.id === id) : null;
  const item = daily.exercises.find(ex => ex.exerciseId === id) ?? resolvePlanExercise(state, { exerciseId: id });
  if (!item) return row;
  const group = element('div', '', 'swap-row');
  group.append(row);
  const demo = formButton(item);
  if (demo && row.classList.contains('prescription')) {
    // Keep the demo separate from the button that opens the history.
    const preview = element('img');
    preview.alt = '';
    preview.onerror = () => preview.remove();
    preview.src = formGuide(item).images.at(-1);
    demo.prepend(preview);
    group.classList.add('with-preview');
    group.prepend(demo);
  } else if (demo) {
    group.classList.add('with-demo');
    group.append(demo);
  }
  group.append(swapButton(daily, item, entry));
  return group;
}

function chooseVariant(next) {
  variantDate = localDate(new Date());
  try {
    localStorage.removeItem('kintore:daily');
    localStorage.setItem('kintore:variant', JSON.stringify({ date: variantDate, variant: next }));
    localStorage.removeItem('kintore:manual');
    localStorage.removeItem('kintore:light');
  } catch {
    toast('保存できませんでした');
    return;
  }
  variant = next;
  render();
}

function unit(ex) {
  return ex.type === 'time' ? '秒' : '回';
}

function planStatus(status) {
  return { waiting: '計画未着', upcoming: '計画開始前', ended: '計画期間終了' }[status];
}

function menuName() {
  if (menu.kind === 'template') {
    const template = state.templates.find(item => item.id === menu.templateId);
    if (template) return template.name;
  }
  return menu.kind === 'custom' ? '種目を選ぶ' : '前回と同じ';
}

let starterIndex = 0;
let starterCount = 1;
const starterDrafts = starters.map(preset => preset.names.map(name => ({
  exercise: library.find(item => item.name === name), selected: true
})));

function addExercises(items, plan, details = {}) {
  const added = [];
  const ids = items.map(item => {
    const match = state.exercises.find(ex => !ex.archived && sameExercise(ex, item));
    if (match) return match.id;
    const ex = { ...item, id: uid('e'), nextId: null, archived: false };
    added.push(ex);
    return ex.id;
  });
  const previous = menu;
  const next = plan || !state.exercises.length ? { kind: 'custom', exerciseIds: ids, ...details } : null;
  if (next && !saveMenu(next)) return false;
  state.exercises.push(...added);
  if (added.length && !save()) {
    state.exercises.splice(-added.length);
    if (next) {
      menu = previous;
      saveMenu(previous);
    }
    return false;
  }
  return ids;
}

function showLibrary(plan, { count, onAdded, replace, part } = {}) {
  const { sheet, content } = homeSheet(replace ? '種目を入れ替える' : plan ? '今日の種目を選ぶ' : '種目をまとめて追加');
  sheet.classList.add('library');
  const query = element('input');
  query.type = 'search';
  query.placeholder = '種目名・部位で検索';
  query.setAttribute('aria-label', '種目名・部位で検索');
  const list = element('div', '', 'library-list');
  const chosen = new Set();
  const filters = element('div', '', 'chips2');
  let filter = part ?? replace?.exercise.part ?? 'すべて';
  if (replace) sheet.classList.add('replacing');
  const typeName = item => exerciseTypes.find(([type]) => type === item.type)[1];
  const exclusions = exerciseExclusions(state, localDate(new Date()));
  const choices = library.filter(item => (item.type !== 'band' || state.bands.length) &&
    ((!plan && currentMode !== 'train') || availableExercise(
      state.exercises.find(ex => !ex.archived && sameExercise(ex, item)) ?? item, exclusions)));
  const commit = action('', () => {
    if (!chosen.size) return;
    const ids = addExercises([...chosen], plan);
    if (!ids) return;
    if (plan) window.addEventListener('popstate', () => startWorkout(dailyMenu(localDate(new Date()), count)), { once: true });
    if (onAdded) onAdded(ids);
    sheet.close();
    if (!plan) {
      render();
      toast(chosen.size + '種目を追加しました');
    }
  }, 'go sm');
  function buttonText() {
    commit.disabled = !chosen.size;
    commit.textContent = chosen.size ? chosen.size + (plan ? '種目で始める' : '種目を追加') : '種目を選んでください';
  }
  function drawList() {
    list.replaceChildren();
    const key = searchKey(query.value);
    for (const item of choices) {
      if (filter !== 'すべて' && item.part !== filter) continue;
      if (!searchKey(item.name + item.part + typeName(item)).includes(key)) continue;
      if (replace && starterDrafts[starterIndex].some(row => row.exercise === item)) continue;
      const exists = state.exercises.some(ex => !ex.archived && sameExercise(ex, item));
      const button = action('', () => {
        if (replace) {
          replace.exercise = item;
          replace.selected = true;
          sheet.close();
          return;
        }
        if (chosen.has(item)) chosen.delete(item);
        else chosen.add(item);
        button.setAttribute('aria-pressed', String(chosen.has(item)));
        buttonText();
      }, 'row');
      button.append(element('span', item.name), element('small', exists && !plan ? '登録済み' :
        item.part + ' ・ ' + typeName(item)));
      button.disabled = exists && !plan;
      button.setAttribute('aria-pressed', String(chosen.has(item)));
      list.append(withFormButton(button, item));
    }
    if (!list.children.length) list.append(element('p', '該当する種目がありません', 'dim'));
    list.scrollTop = 0;
  }
  for (const name of ['すべて', ...parts]) {
    const button = action(name, () => {
      filter = name;
      for (const tab of filters.children) tab.setAttribute('aria-pressed', String(tab === button));
      drawList();
    }, 'menu-chip');
    button.setAttribute('aria-pressed', String(filter === name));
    filters.append(button);
  }
  query.oninput = () => {
    if (replace && query.value) filters.firstChild.click();
    else drawList();
  };
  content.append(query, filters, list);
  if (!replace) sheet.querySelector('.dialog-actions').append(commit);
  else filters.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  drawList();
  buttonText();
}

function previewBreak() {
  burst(3, true, '＋1回', 'サンプル ・ 記録は残りません');
}

function welcome() {
  const brand = element('div', '', 'brand');
  const icon = element('img');
  icon.src = './icon.svg';
  icon.alt = '';
  brand.append(icon, element('b', '筋トレ記録'));
  const more = action('•••', () => {
    const { sheet, content } = homeSheet('その他の記録');
    content.append(action('BREAK! を体験', () => {
      window.addEventListener('popstate', previewBreak, { once: true });
      sheet.close();
    }, 'row preview-break'));
    for (const [title, open] of [['体重を記録', () => recordBody()], ['今日は休む', () => recordRest()]]) {
      content.append(action(title, () => {
        window.addEventListener('popstate', open, { once: true });
        sheet.close();
      }, 'row'));
    }
  }, 'pill');
  more.setAttribute('aria-label', 'その他');
  brand.append(more);
  const hero = element('div', '', 'welcome-art');
  const total = element('strong', String(starterCount), 'num');
  const title = element('h1');
  title.append(element('strong', '3', 'num'), element('span', '種目'), element('i', '×'), total, element('span', 'セット'));
  hero.append(title);
  const tabs = element('div', '', 'starter-choices');
  const preview = element('div', '', 'starter-list');
  const count = element('div', '', 'starter-count');
  count.setAttribute('aria-label', '各種目のセット数');
  for (const size of [1, 2, 3]) {
    const select = action(String(size), () => {
      starterCount = size;
      total.textContent = String(size);
      for (const button of count.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button === select));
      }
    }, 'pill');
    select.setAttribute('aria-label', '各' + size + 'セット');
    select.setAttribute('aria-pressed', String(size === starterCount));
    count.append(select);
  }
  const selected = () => starterDrafts[starterIndex].filter(row => row.selected).map(row => row.exercise);
  const begin = action('', () => {
    const items = selected();
    if (items.length && addExercises(items, true)) startWorkout(dailyMenu(localDate(new Date()), starterCount));
  }, 'go');
  function update() {
    const n = selected().length;
    title.firstChild.textContent = String(n);
    begin.disabled = !n;
    begin.textContent = n ? n + '種目で始める' : '始める';
  }
  function change(index) {
    starterIndex = index;
    for (const [i, tab] of [...tabs.children].entries()) tab.setAttribute('aria-pressed', String(i === index));
    preview.replaceChildren();
    for (const item of starterDrafts[index]) {
      const ex = item.exercise;
      const row = element('div');
      const toggle = action('', () => {
        item.selected = !item.selected;
        toggle.setAttribute('aria-pressed', String(item.selected));
        update();
      }, 'pill starter-toggle');
      toggle.setAttribute('aria-pressed', String(item.selected));
      toggle.append(element('i'), partBadge(ex.part), element('b', ex.name));
      const swap = action('', () => showLibrary(true, { replace: item }), 'pill swap');
      swap.setAttribute('aria-label', ex.name + 'を入れ替える');
      swap.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h17l-4-4 M21 16H4l4 4"/></svg>';
      row.append(toggle, swap);
      preview.append(row);
    }
    update();
  }
  starters.forEach((_, index) => tabs.append(action(['自宅', 'ジム', '体幹'][index], () => change(index), 'pill')));
  change(starterIndex);
  const alternatives = element('div', '', 'welcome-alt');
  alternatives.append(action('一覧から選ぶ', () => showLibrary(true, { count: starterCount }), 'pill'),
    action('＋ 新しい種目', () => go('exercise-editor', { addToMenu: true }), 'pill'));
  hero.append(count);
  const choices = element('div', '', 'plan-heading');
  choices.append(tabs, action('おまかせ', planToday, 'pill suggest'));
  view.append(brand, hero, choices, preview);
  dock.append(alternatives, begin);
}

function planToday() {
  const today = localDate(new Date());
  const parts = weekStats(state, today).partSets;
  const exclusions = exerciseExclusions(state, today);
  const { sheet, content } = homeSheet('おまかせメニュー');
  sheet.classList.add('planner');
  let place = 'home';
  let count = lightToday() ? 1 : 2;
  let pool, selected;
  function choose() {
    pool = routineChoices(place, parts).filter(item => availableExercise(
      state.exercises.find(ex => !ex.archived && sameExercise(ex, item)) ?? item, exclusions));
    selected = pool.filter((item, i) => i === 0 || pool[i - 1].part !== item.part).slice(0, 3);
  }
  const apply = action('', () => {
    const ids = addExercises(selected, true, { planDate: today, count, place });
    if (!ids) return;
    sheet.close();
    render();
    view.scrollTop = 0;
  }, 'go sm');
  sheet.querySelector('.dialog-actions').append(apply);
  function draw() {
    content.replaceChildren();
    const tabs = element('div', '', 'card-modes');
    for (const [id, label] of [['home', '自宅・器具なし'], ['gym', 'ジム']]) {
      const tab = action(label, () => {
        if (place === id) return;
        place = id;
        choose();
        draw();
      }, 'pill');
      tab.setAttribute('aria-pressed', String(id === place));
      tabs.append(tab);
    }
    content.append(tabs);
    selected.forEach((ex, index) => {
      const row = element('div', '', 'plan-ex');
      const label = element('div');
      label.append(element('b', ex.name), element('small', ex.part + ' ・ 今週 ' +
        (parts[ex.part] ?? 0) + 'セット'));
      const swap = action('入替', () => {
        const others = selected.filter(item => item !== ex);
        const ordered = pool.slice(pool.indexOf(ex) + 1).concat(pool.slice(0, pool.indexOf(ex)));
        selected[index] = ordered.find(item => !others.some(other => other.part === item.part));
        draw();
      }, 'pill');
      swap.setAttribute('aria-label', ex.name + 'を入れ替える');
      row.append(partBadge(ex.part), label, swap);
      content.append(row);
    });
    if (lightToday()) content.append(element('p', '軽めの日 ・ 各1セット', 'plan-reason'));
    else {
      const sizes = element('div', '', 'card-modes');
      for (const n of [1, 2, 3]) {
        const button = action('各' + n + 'セット', () => { count = n; draw(); }, 'pill');
        button.setAttribute('aria-pressed', String(n === count));
        sizes.append(button);
      }
      content.append(sizes);
    }
    apply.disabled = !selected.length;
    apply.textContent = selected.length ? selected.length * count + 'セットで決定' : '候補がありません';
  }
  choose();
  draw();
}

function templateCount(template, id) {
  const count = template?.setCounts?.[id];
  return Number.isSafeInteger(count) && count > 0 && count <= 100 ? count : template?.sets;
}

function chooseRoutine() {
  const today = localDate(new Date());
  const exclusions = exerciseExclusions(state, today);
  const { sheet, content } = homeSheet('メニュー');
  for (const template of [null, ...state.templates]) {
    const choice = template ? { kind: 'template', templateId: template.id } : { kind: 'same' };
    const moves = menuExercises(state, choice, today)
      .map(id => state.exercises.find(ex => ex.id === id && availableExercise(ex, exclusions))).filter(Boolean);
    if (!moves.length) continue;
    const button = action('', () => {
      if (!saveMenu(choice)) return;
      sheet.close();
      render();
    }, 'jl routine');
    const count = moves.reduce((n, ex) => n + (lightToday() ? 1 :
      templateCount(template, ex.id) ?? prefill(state, ex.id, today).length), 0);
    button.setAttribute('aria-pressed', String(variant === 'custom' && menu.kind === choice.kind && menu.templateId === choice.templateId));
    const text = element('span', template?.name ?? '前回と同じ');
    text.append(element('small', moves.map(ex => ex.name).join(' ・ ')));
    button.append(text, element('span', count + 'セット', 'routine-count'));
    content.append(button);
  }
  content.append(action('種目を選ぶ', () => {
    window.addEventListener('popstate', () => changeMenu(), { once: true });
    sheet.close();
  }, 'addrow'));
}

function bookmarkWorkout(sessions) {
  const sets = sessions.flatMap(s => s.sets);
  const ids = [...new Set(sets.map(set => set.exerciseId))].filter(id =>
    state.exercises.some(ex => ex.id === id && !ex.archived));
  if (!ids.length) return;
  const counts = Object.fromEntries(ids.map(id => [id, sets.filter(s => s.exerciseId === id).length]));
  const match = state.templates.find(t => t.exerciseIds.length === ids.length &&
    ids.every((id, i) => t.exerciseIds[i] === id && templateCount(t, id) === counts[id]));
  const { sheet, content } = homeSheet(match ? match.name : 'メニューを保存');
  const moves = ids.map(id => state.exercises.find(ex => ex.id === id));
  for (const ex of moves) {
    const row = element('div', '', 'routine-move');
    row.append(partBadge(ex.part), element('span', ex.name), element('b', counts[ex.id] + 'セット'));
    content.append(row);
  }
  if (match) {
    content.append(element('b', '✓ 保存済み', 'saved-plan'));
    return;
  }
  const name = element('input');
  name.placeholder = 'メニュー名';
  name.setAttribute('aria-label', name.placeholder);
  name.value = [...new Set(moves.map(ex => ex.part))].join('・');
  name.onfocus = () => name.select();
  const saveButton = action('保存', () => {
    if (!name.value.trim()) return;
    const template = { id: uid('t'), name: name.value.trim(), exerciseIds: ids, sets: counts[ids[0]] };
    if (ids.some(id => counts[id] !== template.sets)) {
      template.sets = 3;
      template.setCounts = counts;
    }
    state.templates.push(template);
    if (!save()) {
      state.templates.pop();
      return;
    }
    sheet.close();
    toast('メニューを保存しました');
  }, 'go sm');
  name.oninput = () => { saveButton.disabled = !name.value.trim(); };
  content.prepend(name);
  content.append(saveButton);
}

function plannedSets(id, today) {
  if (lightToday()) return 1;
  if (menu.planDate === today && [1, 2, 3].includes(menu.count)) return menu.count;
  if (menu.kind === 'template') {
    return templateCount(state.templates.find(item => item.id === menu.templateId), id);
  }
  if (menu.kind === 'custom' && menu.copiedOn === today) {
    const count = menu.setCounts?.[id];
    if (Number.isSafeInteger(count) && count > 0 && count <= 100) return count;
  }
}

// A single personal challenge follows the workout, including a resumed session.
const pencilIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16 12-12 4 4-12 12H4z M14 6l4 4"/></svg>';
let focusPick;
function challengeOptions(ids, date, daily) {
  const options = [];
  for (const id of ids) {
    const ex = state.exercises.find(item => item.id === id);
    if (!ex) continue;
    const prescription = daily?.exercises.find(item => item.exerciseId === id);
    const before = previousSetsFor(ex, date);
    const count = prescription?.sets ?? plannedSets(id, date) ?? before.length;
    const first = line(state, id, date);
    before.slice(0, count).forEach((set, index) => {
      const old = value(ex, set);
      if (prescription?.load && (ex.type === 'weight' && set.kg !== prescription.load.kg ||
          ex.type === 'band' && set.bandId !== prescription.load.bandId)) return;
      const goal = index ? old + 1 : prescription?.load ? prescription.targets[0] : first.value;
      if (!goal || goal <= old || goal > (ex.type === 'time' ? 600 : 200)) return;
      options.push({ id, index, old, goal, kg: set.kg, bandId: set.bandId });
    });
  }
  return options;
}

function challengeResult(pick, sets) {
  const ex = state.exercises.find(item => item.id === pick.id);
  if (!ex) return { label: '種目の記録なし', unit: '', changed: true };
  const set = sets.filter(item => item.exerciseId === pick.id)[pick.index];
  const unit = ex.type === 'time' ? '秒' : '回';
  const actual = set && value(ex, set);
  const changed = !pick.personal && set && (ex.type === 'weight' && set.kg !== pick.kg ||
    ex.type === 'band' && set.bandId !== pick.bandId);
  const won = !!set && !changed && actual >= pick.goal;
  const label = ex.name + (!pick.personal && loadText(ex, pick) ? ' ' + loadText(ex, pick) : '') + ' ・ ' + (pick.index + 1) + 'セット目';
  return { label, unit, actual, changed, won };
}

function challengePanel(pick, sets, options) {
  const { label, unit, actual, changed, won } = challengeResult(pick, sets);
  const panel = element('section', '', 'challenge' + (won ? ' won' : ''));
  const top = element('div', '', 'challenge-top');
  top.append(won ? element('b', 'BREAK!') : element('p', label));
  if (options?.length > 1) {
    const edit = action('', () => {
      const { sheet, content } = homeSheet('目標を選ぶ');
      for (const option of options) {
        const info = challengeResult(option, []);
        const row = action('', () => {
          focusPick = option;
          sheet.close();
          render();
        }, 'row pick-row');
        row.setAttribute('aria-pressed', String(option === pick));
        row.append(element('span', info.label), element('b', option.goal + info.unit));
        content.append(row);
      }
    }, 'pill edit-focus');
    edit.setAttribute('aria-label', '目標を選ぶ');
    edit.innerHTML = pencilIcon;
    top.append(edit);
  }
  const score = element('div', '', 'challenge-score');
  const next = actual ?? pick.goal;
  const baseline = pick.personal ? pick.goal : pick.old;
  if (!pick.personal || actual !== undefined) {
    score.append(element('span', baseline + unit), element('i', '→'));
  }
  score.append(element('strong', String(next), 'num'), element('b', unit));
  panel.append(top);
  if (won) panel.append(element('p', label));
  if (changed) panel.append(element('strong', '負荷変更'));
  else {
    panel.append(score);
    if (actual !== undefined && !won) score.append(element('small', 'あと' + (pick.goal - actual) + unit));
    panel.setAttribute('aria-label', label + ' 目標' + pick.goal + unit +
      (actual === undefined ? '' : ' 記録' + actual + unit));
  }
  return panel;
}

function completedHome(today, sets, daily) {
  const done = new Map();
  for (const set of sets) {
    if (!done.has(set.exerciseId)) done.set(set.exerciseId, []);
    done.get(set.exerciseId).push(set);
  }
  const recap = action('', () => go('recap', { date: today }), 'card day-score');
  recap.setAttribute('aria-label', '今日の記録を見る');
  const top = element('span', '', 'score-top');
  top.append(element('b', '今日の記録'), element('span', done.size + '種目 ・ ' + sets.length + 'セット　›'));
  recap.append(top);
  for (const [id, rows] of done) {
    const ex = state.exercises.find(item => item.id === id);
    if (!ex) continue;
    const row = element('span', '', 'score-row');
    const values = element('span', '', 'score-values');
    const previous = recent(state, id, today, 1)[0]?.sets.filter(set => set.exerciseId === id);
    rows.forEach((set, i) => {
      const prior = previous?.[i];
      const up = prior && loadText(ex, prior) === loadText(ex, set) && value(ex, set) > value(ex, prior);
      const n = element('span', String(value(ex, set)), up ? 'up' : '');
      n.setAttribute('aria-label', setText(ex, set));
      values.append(n);
    });
    values.append(element('small', ex.type === 'time' ? '秒' : '回'));
    const name = element('b', ex.name);
    const loads = [...new Set(rows.map(set => loadText(ex, set)).filter(Boolean))];
    if (loads.length) name.append(element('small', loads.join(' / ')));
    row.append(name, values);
    recap.append(row);
  }
  view.append(recap);
  if (daily.variant === 'custom') view.append(action('計画に戻す', () => chooseVariant('standard'), 'pill'));
  if (daily.avoidParts.length) view.append(element('p', daily.avoidParts.join('・') + 'を除外しています。', 'why'));
  const pending = daily.exercises.map(ex => ({ id: ex.exerciseId, name: ex.name, part: ex.part,
    count: done.get(ex.exerciseId)?.length ?? 0, goal: ex.sets })).filter(item => item.count < item.goal);
  if (pending.length) {
    const head = element('div', '', 'head');
    head.append(element('b', '残り' + pending.reduce((sum, p) => sum + p.goal - p.count, 0) + 'セット'),
      action('種目を変える', () => changeMenu(), 'pill'));
    const lines = element('div', '', 'lines');
    for (const ex of pending) {
      const { id, count, goal } = ex;
      const row = action('', () => startWorkout(daily, today, id), 'ln tap icon pending-row');
      row.append(partBadge(ex.part), element('span', ex.name, 'name'),
        element('b', count + ' / ' + goal), element('span', '›', 'chev'));
      lines.append(menuRow(row, daily, id));
    }
    view.append(head, lines);
  }
  const launch = element('div', '', 'launch post-launch');
  launch.append(action('＋ 種目を追加', () => go('exercises', { from: 'today' }), pending.length ? 'pill suggest' : 'go'));
  if (pending.length) launch.append(action('続きから', () => startWorkout(daily, today), 'go'));
  else launch.prepend(action('種目を変える', () => changeMenu(), 'pill suggest'));
  dock.append(launch);
}

// Keep prescribed sets and targets frozen, but show the current movement when
// a saved exercise was renamed while paused or the old snapshot lacks a name.
function currentMove(item) {
  const ex = state.exercises.find(ex => ex.id === item.exerciseId);
  if (!ex || (ex.name === item.name && ex.type === item.type)) return item;
  return { ...item, name: ex.name, type: ex.type, part: ex.part, cue: '', focus: '' };
}

function renderToday() {
  view.replaceChildren();
  dock.replaceChildren();
  const now = new Date();
  const today = localDate(now);
  displayedDate = today;
  const resume = training?.date === today;
  const saved = resume && training.daily ? training.daily : dailyMenu(today);
  const daily = { ...saved, exercises: saved.exercises.map(currentMove) };
  if (!state.exercises.length && !state.sessions.length && !daily.exercises.length) {
    welcome();
    return;
  }
  const date = element('div', '', 'date');
  date.append(element('span',
    now.getMonth() + 1 + '月' + now.getDate() + '日 ' + '日月火水木金土'[now.getDay()] + '曜', 'k'));
  const total = element('span');
  total.append(element('span', '通算 ', 'k'), element('span', String(totalDays(state)), 'num'),
    element('span', ' 日', 'k'));
  date.append(total);
  view.append(date);

  const todaySets = state.sessions.filter(s => s.date === today).flatMap(s => s.sets);
  if (!resume && todaySets.length) {
    focusPick = null;
    completedHome(today, todaySets, daily);
  } else renderPlan(resume, today, todaySets, daily);

  const news = element('div', '', 'feed');
  weekHeading(news, today);
  const { posts, seen } = coachFeed();
  const [newest] = coachTimeline(state, unreadPosts(posts, seen))
    .filter(item => Object.hasOwn(coachLabels, item.kind));
  if (newest) {
    const card = action('', () => selectTab('coach'), 'card');
    const body = element('div');
    const who = element('p', 'コーチ', 'who');
    who.append(element('small', coachTimeLabel(newest.at, now) + ' ・ ' + coachLabels[newest.kind]));
    body.append(who, element('p', newest.text, 'preview'));
    card.append(coachAvatar(), body);
    news.append(card);
  }
  const quick = element('div', '', 'quick');
  if (!todaySets.length) quick.append(action('今日は休む', () => recordRest(), 'pill'));
  quick.append(action('体重を記録', () => recordBody(), 'pill'));
  news.append(quick);
  view.append(news);
  fetchFeedback();
}

function renderPlan(resume, today, todaySets, daily) {
  const manual = daily.variant === 'custom' || (resume && !training.daily);
  const ids = resume ? training.entries.map(entry => entry.id) : daily.exercises.map(item => item.exerciseId);
  const focus = [...new Set(daily.exercises.map(item => item.part))];
  const head = element('div', '', 'head');
  const hello = !resume && state.templates.length
    ? action('', chooseRoutine, 'hello pill routine-picker') : element('p', '', 'hello');
  const copied = menu.kind === 'custom' && menu.copiedOn === today && typeof menu.sourceDate === 'string';
  const plannedCount = resume ? training.entries.reduce((n, entry) => n + entry.goal, 0)
    : daily.exercises.reduce((n, item) => n + item.sets, 0);
  const title = resume ? '途中から再開' : !ids.length ? 'メニューを選択' :
    !manual ? (focus.length === 1 ? focus[0] + 'に集中' : focus.join('と')) :
    menu.planDate === today ? (menu.place === 'gym' ? 'ジムメニュー' : '自宅メニュー') :
    copied ? shortDate(menu.sourceDate) + 'のメニュー' : menu.kind === 'custom' ? '今日のメニュー' : menuName();
  hello.textContent = title;
  const picker = action('種目を変える', () => changeMenu(), 'pill');
  const pencil = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  pencil.setAttribute('viewBox', '0 0 16 16');
  pencil.setAttribute('aria-hidden', 'true');
  pencil.innerHTML = '<path d="M3 13h3l7-7-3-3-7 7z"/>';
  picker.prepend(pencil);
  head.append(hello);
  if (!resume) head.append(picker);
  if (!resume && !todaySets.length && !lightToday()) {
    const options = challengeOptions(ids, today, daily);
    focusPick = options.find(item => item.id === focusPick?.id && item.index === focusPick.index)
      ?? options.find(item => item.index === 1) ?? options[0];
    if (focusPick) view.append(challengePanel(focusPick, [], options));
  } else if (resume && training.focus) {
    view.append(challengePanel(training.focus, todaySets));
  } else focusPick = null;
  view.append(head);
  if (!manual) {
    if (daily.status !== 'ready') view.append(element('p', planStatus(daily.status) + ' ・ 暫定メニュー', 'k'));
    view.append(element('p', daily.reason, 'why'));
  }
  if (!resume) {
    if (manual) {
      view.append(action('計画に戻す', () => chooseVariant('standard'), 'pill'));
      if (daily.avoidParts.length) view.append(element('p', daily.avoidParts.join('・') + 'を除外しています。', 'why'));
    } else {
      const choices = element('div', '', 'seg variants');
      for (const [key, label] of [['standard', '標準'], ['short', '短縮 10分'], ['alt', '別部位']]) {
        const button = action(label, () => chooseVariant(key), daily.variant === key ? 'on' : '');
        button.setAttribute('aria-pressed', String(daily.variant === key));
        choices.append(button);
      }
      view.append(choices);
    }
  }
  if (resume) {
    const entry = currentEntry();
    const exercise = state.exercises.find(ex => ex.id === entry.id);
    const note = element('div', '', 'resume-card');
    const completed = training.entries.reduce((n, item) =>
      n + Math.min(item.goal, todaySets.filter(set => set.exerciseId === item.id).length), 0);
    const bar = element('progress');
    bar.max = plannedCount;
    bar.value = completed;
    bar.setAttribute('aria-label', '完了したセット');
    note.append(element('b', exercise.name), element('span', completed + ' / ' + plannedCount + 'セット'), bar);
    view.append(note);
  }
  if (ids.length) {
    const column = element('div', '', 'menu-caption');
    column.append(element('span', ids.length + '種目 ・ ' + plannedCount + 'セット' +
      ((resume ? training.light : daily.light) ? ' ・ 軽め' : manual ? '' : ' ・ 約' + daily.estimatedMinutes + '分')),
      element('span', '1セット目の目標'));
    view.append(column);
  }

  if (manual && !ids.length && !state.exercises.some(ex => !ex.archived)) {

    dock.append(action('＋ 新しい種目',
      () => go('exercise-editor', { addToMenu: true }), 'go'));
  } else {
    const lines = element('div', '', 'lines');
    if (!ids.length) {
      const hint = element('div', '', 'empty-plan');
      hint.append(element('b', '種目未選択'));
      lines.append(hint);
    }
    for (const id of ids) {
      const item = !manual && daily.exercises.find(ex => ex.exerciseId === id);
      if (item) {
        const guide = formGuide(item);
        const row = action('', () => {
          if (!item.isNew || resume) return go('detail', { id, from: 'today' });
          if (guide) return showForm(item, guide, '目安　' + item.targets.join(' / ') + unit(item));
          const { content } = homeSheet(item.name);
          if (item.focus?.trim()) content.append(element('p', item.focus, 'move-focus'));
          content.append(element('h3', 'フォームの要点'), element('p', item.cue || '要点は未登録です。'),
            element('p', '目安　' + item.targets.join(' / ') + unit(item)));
        }, 'ln prescription');
        row.dataset.exerciseId = id;
        const name = element('span', item.name, 'name');
        if (item.isNew && !resume) name.append(element('b', '新種目', 'new'));
        if (item.focus?.trim()) name.append(element('small', item.focus, 'move-focus'));
        name.append(element('small', (guide ? item.part + '・' : '') +
          (loadText(item, item.load) || '自重') + '・' + item.sets + 'セット'));
        const aim = element('span', '', 'aim');
        aim.append(element('b', String(item.targets[0]), 'num'), document.createTextNode(unit(item)));
        if (!guide) row.append(partBadge(item.part));
        row.append(name, aim);
        lines.append(menuRow(row, daily, id, resume));
        continue;
      }
      const ex = state.exercises.find(item => item.id === id);
      const target = line(state, id, today);
      const [previous] = recent(state, id, today, 1);
      const first = previous && firstSet(state, ex, previous);
      const result = first && firstSetResult(state, id, previous.date, first);
      let detail = first ? '前回 ' + value(ex, first) + (ex.type === 'time' ? '秒' : '') : '初回';

      if (ex.type === 'weight' && first) detail = loadText(ex, first) + ' ・ ' + detail;
      if (ex.type === 'band') {
        const band = state.bands.find(item => item.id === first?.bandId) ??
          [...state.bands].sort((a, b) => a.order - b.order)[0];
        if (band) detail = band.name + ' ・ ' + detail;
      }
      const row = action('', () => go('detail', { id, from: 'today' }), 'ln tap icon');
      row.dataset.exerciseId = id;
      const name = element('span', ex.name, 'name');
      if (first) name.append(element('small', detail));
      const number = element('span', '', 'num' + (result?.kind === 'short' ? ' carry' : ''));
      if (target.kind === 'base' || target.kind === 'up') {
        number.classList.add('word');
        number.textContent = target.kind === 'base' ? '初回' : target.next + 'へ';
      } else {
        number.append(document.createTextNode(String(target.value)));
        if (ex.type === 'time') number.append(element('small', '秒'));
      }
      row.append(partBadge(ex.part), name, miniChart(id), number, element('span', '›', 'chev'));
      lines.append(menuRow(row, daily, id, resume));
    }
    view.append(lines);
    const start = action(resume ? '続きから' : '始める', () => resume ? go('train') : startWorkout(daily, today), 'go');
    start.disabled = !resume && !manual && !ids.length;
    if (resume) dock.append(start);
    else {
      const launch = element('div', '', 'launch');
      launch.append(action('おまかせ', planToday, 'pill suggest'), start);
      dock.append(launch);
    }
  }
}

function miniChart(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'mini');
  svg.setAttribute('viewBox', '0 0 64 28');
  svg.setAttribute('aria-hidden', 'true');
  const entries = id === 'body'
    ? [...state.body].sort((a, b) => a.date.localeCompare(b.date))
      .map(entry => ({ value: entry.kg }))
    : setHistory(state, id);
  const points = (id === 'body' ? entries :
    entries.filter(point => point.load === entries.at(-1)?.load)).slice(-8);
  if (points.length < 2) return svg;
  const min = Math.min(...points.map(point => point.value));
  const max = Math.max(...points.map(point => point.value));
  const y = point => min === max ? 14 : 24 - (point.value - min) / (max - min) * 20;
  let d = 'M0 ' + y(points[0]);
  points.slice(1).forEach((point, index) => {
    const x = (index + 1) / (points.length - 1) * 64;
    d += ' L' + x + ' ' + y(point);
  });
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'var(--ai)');
  path.setAttribute('stroke-width', '2.5');
  svg.append(path);
  return svg;
}

function homeSheet(title) {
  const sheet = element('dialog', '', 'sheet');
  sheet.setAttribute('aria-label', title);
  sheet.append(element('h2', title));
  const content = element('div', '', 'stack');
  const actions = element('div', '', 'dialog-actions sub');
  actions.append(action('閉じる', () => sheet.close()));
  sheet.append(content, actions);
  trackSheet(sheet);
  sheet.addEventListener('close', () => sheet.remove(), { once: true });
  document.body.append(sheet);
  sheet.showModal();
  return { sheet, content };
}

function formButton(ex, label = '見本') {
  const guide = formGuide(ex);
  if (!guide) return null;
  const button = action(label, () => showForm(ex, guide), 'pill form-button');
  button.setAttribute('aria-label', ex.name + 'のフォーム見本');
  button.setAttribute('aria-haspopup', 'dialog');
  return button;
}

function withFormButton(row, ex, label) {
  const button = formButton(ex, label);
  if (!button) return row;
  const group = element('div', '', 'form-row');
  group.append(row, button);
  return group;
}

function formLink(label, url) {
  const link = element('a', label);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function showForm(ex, guide, target) {
  const { sheet, content } = homeSheet(ex.name);
  formParent = screen;
  sheet.classList.add('form-sheet');
  if (ex.focus?.trim()) content.append(element('p', ex.focus, 'move-focus'));
  const frames = element('div', '', 'form-frames');
  const notice = element('p', '', 'form-notice');
  notice.setAttribute('role', 'status');
  let disablePlayback;
  const steps = guide.images.map((url, index) => {
    const figure = element('figure');
    const caption = element('figcaption');
    const image = element('img');
    image.alt = ex.name + '　' + guide.steps[index];
    image.onload = () => {
      if (image.naturalWidth > image.naturalHeight * 2) frames.classList.add('wide');
    };
    image.onerror = () => {
      image.hidden = true;
      disablePlayback?.();
      notice.textContent = '図を読み込めませんでした。通信環境を確認してください。';
    };
    image.src = url;
    if (guide.steps.length > 1) caption.append(element('b', String(index + 1)));
    caption.append(document.createTextNode(guide.steps[index]));
    figure.append(image, caption);
    return figure;
  });
  frames.append(...steps);
  content.append(frames, notice);
  if (guide.id === 'bulgarian-split-squat' && ex.type !== 'weight') {
    content.append(element('p', '図ではダンベルを持っていますが、自重の場合は手ぶらで行います。'));
  }
  if (ex.cue) content.append(element('p', ex.cue, 'form-tip'));
  if (target) content.append(element('p', target));
  if (guide.example) content.append(formLink('実演動画を見る（Mayo Clinic）↗',
    'https://www.mayoclinic.org/healthy-lifestyle/fitness/multimedia/' + guide.example));
  const credit = element('small', '', 'form-credit');
  credit.append('図　', formLink('Open Exercise Illustrations', 'https://github.com/hitmanrepo/open-exercise-illustrations'), ' / CC0');
  content.append(credit);
  if (steps.length === 1) return;

  if (guide.video) {
    addFormVideo(sheet, content, frames, credit, notice, guide.video, ex.name);
    return;
  }
  const label = '▶ ' + steps.length + 'コマ再生';
  let interval, index;
  function advance() {
    steps.forEach((step, i) => step.hidden = i !== index);
    index = (index + 1) % steps.length;
  }
  function stop() {
    clearInterval(interval);
    interval = null;
    steps.forEach(step => step.hidden = false);
    frames.classList.remove('playing');
    toggle.textContent = label;
  }
  const toggle = action(label, () => {
    if (interval) stop();
    else {
      index = 0;
      advance();
      interval = setInterval(advance, 1400);
      frames.classList.add('playing');
      toggle.textContent = '並べて見る';
    }
    content.scrollTop = 0;
  }, 'go sm');
  disablePlayback = () => {
    stop();
    toggle.remove();
  };
  sheet.addEventListener('close', stop, { once: true });
  sheet.querySelector('.dialog-actions').append(toggle);
}

function addFormVideo(sheet, content, frames, credit, notice, id, name) {
  const label = '▶ 3D動画を見る';
  let video;
  const toggle = action(label, () => {
    if (video) stopVideo();
    else playVideo();
    content.scrollTop = 0;
  }, 'go sm');
  sheet.querySelector('.dialog-actions').append(toggle);
  const source = element('small', '', 'form-credit');
  source.append('動画　© 2026 ', formLink('SportsReflector Research',
    'https://sportsreflector.com/animations/' + id), ' / ',
    formLink('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'));
  function stopVideo() {
    if (!video) return;
    video.pause();
    video.remove();
    URL.revokeObjectURL(video.src);
    video = null;
    source.replaceWith(credit);
    frames.hidden = false;
    toggle.textContent = label;
  }
  async function playVideo() {
    toggle.disabled = true;
    toggle.textContent = '読み込み中…';
    notice.textContent = '';
    try {
      // Fetch the whole short clip so the service worker can cache it for
      // offline playback. Native video requests may only fetch byte ranges.
      const response = await fetch('./forms/' + id + '.mp4');
      if (!response.ok) throw new Error();
      const clip = await response.blob();
      if (!sheet.open) return;
      video = element('video');
      video.setAttribute('aria-label', name + 'の3D動画');
      video.controls = video.loop = video.muted = video.playsInline = true;
      video.src = URL.createObjectURL(clip);
      frames.hidden = true;
      frames.after(video);
      credit.replaceWith(source);
      toggle.textContent = '図に戻る';
      await video.play();
    } catch (error) {
      if (error.name === 'NotAllowedError' && video) return; // Native controls remain available.
      stopVideo();
      toggle.textContent = label;
      notice.textContent = '動画を再生できませんでした。手順を確認してください。';
    } finally {
      toggle.disabled = false;
    }
  }
  sheet.addEventListener('close', stopVideo, { once: true });
}

function changeMenu(onSelect) {
  const today = localDate(new Date());
  const daily = dailyMenu(today);
  let draft = variant === 'custom' ? { ...menu } : {
    kind: 'custom', exerciseIds: daily.exercises.filter(item => !item.isNew).map(item => item.exerciseId)
  };
  let selected = menuExercises(state, draft, today)
    .filter(id => state.exercises.some(ex => ex.id === id && !ex.archived));
  let light = lightToday();
  const { sheet, content } = homeSheet('今日の種目');
  sheet.classList.add('picker');
  let filter = '';
  const actions = sheet.querySelector('.dialog-actions');

  function draw() {
    const top = content.querySelector('.menu-options')?.scrollTop ?? 0;
    actions.querySelector('.go')?.remove();
    content.replaceChildren();
    const chips = element('div', '', 'chips2');
    for (const [name, next] of [
      ['前回と同じ', { kind: 'same' }],
      ...state.templates.map(template =>
        [template.name, { kind: 'template', templateId: template.id }])
    ]) {
      const active = draft.kind === next.kind && draft.templateId === next.templateId;
      const button = action(name, () => {
        draft = next;
        selected = menuExercises(state, next, today)
          .filter(id => state.exercises.some(ex => ex.id === id && !ex.archived));
        draw();
      }, 'menu-chip' + (active ? ' on' : ''));
      button.setAttribute('aria-pressed', String(active));
      chips.append(button);
    }
    content.append(chips);
    const options = element('div', '', 'menu-options');
    content.append(options);
    const active = state.exercises.filter(ex => availableExercise(ex, daily));
    selected = selected.filter(id => active.some(ex => ex.id === id));
    if (daily.avoidParts.length) content.append(element('p', daily.avoidParts.join('・') + 'を除外しています。'));
    if (active.length >= 8) {
      const query = element('input');
      query.type = 'search';
      query.placeholder = '登録した種目・部位を検索';
      query.setAttribute('aria-label', query.placeholder);
      query.value = filter;
      query.oninput = () => {
        filter = query.value;
        applyFilter();
        options.scrollTop = 0;
      };
      content.insertBefore(query, options);
    }
    function applyFilter() {
      const key = searchKey(filter);
      for (const row of options.querySelectorAll('.check')) {
        row.hidden = !searchKey(row.querySelector('span').textContent).includes(key);
      }
    }
    for (const ex of active) {
      const checked = selected.includes(ex.id);
      const button = action('', () => {
        if (checked) selected = selected.filter(id => id !== ex.id);
        else selected.push(ex.id);
        draft = { kind: 'custom', exerciseIds: [...selected] };
        draw();
      }, 'check' + (checked ? ' on' : ''));
      button.dataset.exerciseId = ex.id;
      button.setAttribute('aria-pressed', String(checked));
      const mark = element('i');
      mark.setAttribute('aria-hidden', 'true');
      const name = element('span', ex.name + ' ');
      name.append(element('small', ex.part));
      const target = line(state, ex.id, today);
      const detail = target.kind === 'base' ? '初回' :
        target.kind === 'up' ? target.next + 'へ' :
          'ライン ' + target.value + (ex.type === 'time' ? '秒' : '');
      button.append(mark, name, element('small', detail));
      options.append(button);
    }
    applyFilter();
    options.append(action('＋ 新しい種目を作る', () => {
      // シートの履歴を戻してから編集画面を積む。
      window.addEventListener('popstate',
        () => go('exercise-editor', { addToMenu: true, selected }), { once: true });
      sheet.close();
    }, 'addrow'));
    const toggle = action('軽めの日（各1セット）', () => {
      light = !light;
      draw();
    }, 'toggle' + (light ? ' on' : ''));
    toggle.setAttribute('aria-pressed', String(light));
    const knob = element('i');
    knob.setAttribute('aria-hidden', 'true');
    toggle.append(knob);
    const done = action('決定', () => {
      if (!selected.length) return;
      try {
        if (light) localStorage.setItem('kintore:light', JSON.stringify(localDate(new Date())));
        else localStorage.removeItem('kintore:light');
      } catch {
        toast('保存できませんでした。容量を確認してください');
        return;
      }
      if (!saveMenu(draft)) return;
      if (typeof onSelect === 'function') {
        window.addEventListener('popstate', onSelect, { once: true });
      }
      sheet.close();
      render();
    }, 'go sm');
    done.disabled = !selected.length;
    content.append(toggle);
    actions.append(done);
    options.scrollTop = top;
  }

  draw();
}

let training = null;
let rest = null;
let restInterval;
let wakeLock = null;
let stopCounter = () => {};

function saveTraining() {
  try {
    if (training && currentMode !== 'summary') {
      localStorage.setItem('kintore:training', JSON.stringify({ training, rest }));
    } else {
      if (training?.daily && trainingSession()?.sets.length) saveDaily(trainingSession(), training.daily);
      localStorage.removeItem('kintore:training');
    }
    return true;
  } catch {
    toast('保存できませんでした。もう一度押してください');
    return false;
  }
}

function validDaily(daily) {
  return Array.isArray(daily?.exercises) && daily.exercises.length && Array.isArray(daily.avoidParts) &&
    daily.exercises.every(item => item && Array.isArray(item.targets) &&
      item.targets.length && item.targets.every(Number.isFinite) && (item.load || Array.isArray(item.initial)) &&
      state.exercises.some(ex => ex.id === item.exerciseId));
}

function loadTraining() {
  try {
    const stored = JSON.parse(localStorage.getItem('kintore:training'));
    const saved = stored?.training;
    if (!saved || saved.date !== localDate(new Date()) ||
        (saved.daily && !validDaily(saved.daily)) ||
        !Array.isArray(saved.entries) || !saved.entries.length ||
        !Number.isInteger(saved.index) || saved.index < 0 || saved.index >= saved.entries.length ||
        !saved.entries.every(entry => state.exercises.some(ex => ex.id === entry.id) &&
          Array.isArray(entry.sets) && entry.sets.length &&
          Number.isInteger(entry.goal) && entry.goal > 0)) {
      localStorage.removeItem('kintore:training');
      return;
    }
    training = saved;
    if (Number.isFinite(stored.rest?.end) && stored.rest.end > Date.now() &&
        Number.isFinite(stored.rest.duration) && stored.rest.duration > 0) {
      rest = stored.rest;
      if (Date.now() >= rest.verdictUntil) rest.verdict = null;
      restInterval = setInterval(updateRest, 250);
    }
  } catch {
    training = null;
    rest = null;
  }
}

function trainingEntry(id, count) {
  const sets = prefill(state, id, training.date);
  const planned = rows(sets, training.light ? 1 : count ?? sets.length);
  const done = trainingSession()?.sets.filter(set => set.exerciseId === id) ?? [];
  return { id, sets: planned, cursor: done.length, goal: planned.length };
}

/** 「前回と同じ」は archived も再現するが、画面表示と開始では archived 種目を出さない。 */
function activeMenuExercises(date) {
  return menuExercises(state, menu, date)
    .filter(id => state.exercises.some(ex => ex.id === id && !ex.archived));
}

function startWorkout(daily = dailyMenu(localDate(new Date())), date = localDate(new Date()), startId) {
  if (date !== localDate(new Date())) {
    render();
    toast('日付が変わったため、今日のメニューを更新しました。');
    return;
  }
  if (!daily.exercises.length) {
    changeMenu(() => startWorkout());
    return;
  }
  const added = daily.exercises.filter(ex => ex.isNew &&
    !state.exercises.some(known => known.id === ex.exerciseId)).map(ex => ex.newExercise);
  if (added.length) {
    state.exercises.push(...added);
    if (!save()) {
      state.exercises.splice(-added.length);
      return;
    }
  }
  for (const item of daily.exercises) {
    if (item.isNew) Object.assign(item, { isNew: false, newExercise: null });
  }
  const ids = daily.exercises.map(item => item.exerciseId);
  const session = state.sessions.find(item => item.date === date);
  if (currentMode === 'exercises') {
    const options = challengeOptions(ids, date, daily);
    focusPick = options.find(item => item.index === 1) ?? options[0];
  }
  endRest(false);
  training = { date, daily, light: daily.light, index: 0, entries: [],
    focus: !daily.light && !session && focusPick && ids.includes(focusPick.id) ? focusPick : null,
    note: session?.note ?? '', toCoach: session?.toCoach === true };
  training.entries = daily.exercises.map(prescribedEntry);
  const first = training.entries.findIndex(entry => startId ? entry.id === startId : entry.cursor < entry.goal);
  if (first >= 0) training.index = first;
  go('train');
}

function prescribedEntry(item) {
  const id = item.exerciseId;
  const sets = item.initial?.map(set => ({ ...set })) ?? item.targets.map(target => ({
    exerciseId: id, ...item.load, reps: item.type === 'time' ? null : target,
    sec: item.type === 'time' ? target : null
  }));
  return { id, sets, cursor: trainingSession()?.sets.filter(set => set.exerciseId === id).length ?? 0, goal: sets.length };
}

function prescription(id) {
  return training.daily?.exercises.find(item => item.exerciseId === id);
}

function trainingResult(set) {
  const recorded = recordedTarget(state, training.date, set);
  if (recorded) return firstSetResult(state, set.exerciseId, training.date, set, recorded);
  // 個別調整・途中追加・旧版からの再開には、従来の負荷別ラインを使う。
  return training.daily?.variant !== 'custom' && prescription(set.exerciseId)
    ? plannedFirstSetResult(training.daily, set)
    : firstSetResult(state, set.exerciseId, training.date, set);
}

async function requestWakeLock() {
  if (!navigator.wakeLock || currentMode !== 'train' || wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (currentMode !== 'train') {
      await lock.release();
      return;
    }
    wakeLock = lock;
    lock.addEventListener('release', () => {
      if (wakeLock === lock) wakeLock = null;
    });
  } catch {}
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    requestWakeLock();
    updateRest();
  }
});

function trainingSession() {
  return state.sessions.find(item => item.date === training.date);
}

function currentEntry() {
  return training.entries[training.index];
}

function dismissVerdict() {
  closeFx();
  if (rest?.verdict) {
    rest.verdict = null;
    saveTraining();
  }
  if (currentMode === 'train' && view.querySelector('.slot.verdict')) renderTrainPaper();
}

function moveExercise(offset) {
  const next = training.index + offset;
  if (next < 0 || next >= training.entries.length) return;
  dismissVerdict();
  training.index = next;
  render();
}

function completedSets(entry) {
  return trainingSession()?.sets.filter(set => set.exerciseId === entry.id).length ?? 0;
}

// 順番を変えたときは、先送りした種目も候補に戻す。
function nextUnfinished() {
  const { entries, index } = training;
  for (let step = 1; step < entries.length; step++) {
    const next = (index + step) % entries.length;
    if (completedSets(entries[next]) < entries[next].goal) return next;
  }
  return -1;
}

function trainingTop(ex) {
  const top = element('div', '', 'tr-top');
  const progress = action('', trainingExercises, 'prog');
  const dots = element('div', '', 'dots');
  if (training.entries.length > 5) dots.classList.add('many');
  training.entries.forEach((entry, index) => {
    const count = completedSets(entry);
    dots.append(element('i', '', index === training.index ? 'on' :
      count >= entry.goal ? 'done' : ''));
  });
  progress.append(dots, element('span', (training.index + 1) + ' / ' + training.entries.length, 'k'));
  progress.setAttribute('aria-label', '今日の種目 ' + (training.index + 1) + ' / ' + training.entries.length);
  if (training.circuit) progress.append(element('b', '↻ サーキット', 'circuit-mark'));
  top.append(progress);
  const demo = formButton(ex, 'フォーム');
  if (demo) top.append(demo);
  top.append(action('終了', requestFinishWorkout, 'end'));
  return top;
}

function renderTrainPaper() {
  const entry = currentEntry();
  const ex = state.exercises.find(item => item.id === entry.id);
  const session = trainingSession();
  const done = session?.sets.filter(set => set.exerciseId === ex.id) ?? [];
  entry.cursor = done.length;
  const previousSets = previousSetsFor(ex, training.date);
  const item = prescription(ex.id);
  const targets = entry.adjusted ?? item?.targets;
  const target = item?.load ? { kind: 'line', value: item.targets[0] } : line(state, ex.id, training.date);
  const upcoming = done.length && done.length < entry.goal && previousSets[done.length]
    ? compareSets(ex, [...done, entry.sets[done.length]], previousSets) : null;
  const result = done.length ? trainingResult(done[0]) : null;
  const head = element('div', '', 'exhead');
  const title = element('h1', ex.name, 'exname');
  const tag = element('span', '', 'tag2');
  tag.append(partBadge(ex.part), document.createTextNode(ex.part));
  const daily = training.daily ?? { variant: 'custom', exercises: [] };
  const source = item ? currentMove(item) : resolvePlanExercise(state, { exerciseId: ex.id });
  head.append(title, tag);
  if (source) head.append(swapButton(daily, source, entry));
  view.replaceChildren(trainingTop(source ?? ex), head);
  // 長い種目名は1行に収まるまで字を小さくする
  for (let size = 32; size >= 22 && title.scrollWidth > title.clientWidth; size -= 2) {
    title.style.fontSize = size + 'px';
  }
  // 同じ場所の札：セット前は今日のライン、セット後は結果（朱で塗るのは突破だけ）
  const unit = ex.type === 'time' ? '秒' : '';
  const lineLabel = item?.load ? '目安' : 'ライン';
  let card = { title: lineText(target, ex), kind: 'goal' };
  if (rest?.verdict && Date.now() < rest.verdictUntil) {
    card = { num: rest.verdict.value, unit: rest.verdict.unit, title: rest.verdict.title, small: rest.verdict.small,
      kind: 'verdict' + (rest.verdict.pr ? ' pr' : rest.verdict.clear ? ' clear' : '') };
  } else if (done.length > 1 && done.length >= entry.goal) {
    const { total, delta, changes } = compareSets(ex, done, previousSets);
    const suffix = unit || '回';
    const bestLater = changes.findLastIndex((gain, index) => index > 0 && gain > 0);
    const totalBreak = delta > 0;
    const clear = totalBreak || bestLater >= 0 || result.kind === 'clear';
    const detail = totalBreak ? '前回より ' + signed(delta) + suffix :
      bestLater >= 0 ? (bestLater + 1) + 'セット目 ' + signed(changes[bestLater]) + suffix :
      result.kind === 'clear' ? '1セット目で' + lineLabel + '突破' :
      delta === 0 ? '前回と同じ合計' : done.length + 'セット完了';
    card = { num: total, kind: clear ? 'clear recap' : 'recap',
      title: totalBreak ? '合計突破' : '合計' + suffix + '数', small: detail };
  } else if (item?.load && targets[done.length] != null) {
    card = { kind: 'goal', num: targets[done.length], title: (done.length + 1) + 'セット目' };
  } else if (upcoming && upcoming.changes.at(-1) !== null) {
    const last = value(ex, previousSets[done.length]);
    const suffix = unit || '回';
    card = { kind: 'goal', num: last + 1, title: (done.length + 1) + 'セット目' };
    if (done.length + 1 === entry.goal && upcoming.delta !== null) {
      const need = value(ex, entry.sets[done.length]) - upcoming.delta + 1;
      card.small = need > 0 ? '合計突破まで ' + need + suffix : '合計突破済み';
    }
  } else if (result?.kind === 'newload') {
    card = { title: '新しい負荷', kind: 'goal' };
  } else if (target.kind === 'up') {
    card = { title: '前回' + (ex.type === 'time' ? '60秒' : '20回') + '以上', kind: 'goal',
      small: target.next + 'を検討' };
  } else if (target.value !== undefined && !result) {
    card = { num: target.value, title: '1セット目', kind: 'goal' };
  } else if (target.value !== undefined) {
    card = result.kind === 'clear'
      ? { num: value(ex, done[0]), title: '突破', kind: 'clear',
        small: lineLabel + ' ' + target.value + unit }
      : { num: value(ex, done[0]), title: 'あと' + result.diff, small: lineLabel + ' ' + target.value + unit };
  }
  if (target.kind === 'base' && !rest?.verdict && (done.length < 2 || done.length < entry.goal)) {
    card = done.length
      ? { title: done.length >= entry.goal ? '記録しました' : (done.length + 1) + 'セット目',
        small: 'ここまで ' + done.reduce((n, item) => n + value(ex, item), 0) + (unit || '回') }
      : { title: '1セット目', kind: 'goal' };
  }
  const focus = training.focus;
  const personal = focus?.personal && focus.id === ex.id;
  if (personal && !done.length && !rest?.verdict) {
    card = { kind: 'goal', num: focus.goal, title: '1セット目' };
  }
  const planned = entry.sets[done.length];
  const prior = previousSets[done.length];
  if (!item?.load && ex.type === 'weight' && !rest?.verdict && planned && prior && planned.kg !== prior.kg && done.length < entry.goal) {
    card = { num: planned.kg, unit: 'kg', title: (done.length + 1) + 'セット目', kind: 'goal' };
  }
  const slot = element('div', '', 'slot' + (card.kind ? ' ' + card.kind : '') +
    (justCompleted && card.kind?.startsWith('verdict') ? ' in' : ''));
  if (card.num !== undefined) {
    const amount = element('span', String(card.num), 'num');
    if (card.kind === 'goal' || card.unit) amount.dataset.unit = card.unit || unit || '回';
    slot.append(amount);
  }
  const detail = element('div');
  detail.append(element('b', card.title));
  if (card.small) detail.append(element('small', card.small));
  slot.append(detail);
  if (rest) {
    const timer = action('', () => {
      training.largeRest = rest.large = !rest.large;
      rest.verdict = null;
      render();
      view.querySelector('.restbar')?.focus({ preventScroll: true });
    }, 'restbar pill');
    timer.setAttribute('aria-pressed', String(!!rest.large));
    timer.setAttribute('aria-label', rest.large ? '休憩タイマーを戻す' : '休憩タイマーを拡大');
    timer.append(element('span', '休憩', 'k'), element('span', '', 'num'));
    slot.classList.add('recover');
    const corners = rest.large ? 'M3 8h5V3 M21 8h-5V3 M3 16h5v5 M21 16h-5v5' :
      'M8 3H3v5 M16 3h5v5 M8 21H3v-5 M16 21h5v-5';
    timer.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + corners + '"/></svg>');
    if (rest.large) {
      slot.classList.add('large');
      if (done.length < entry.goal && !rest.verdict) {
        const load = loadText(ex, entry.sets[done.length]);
        const last = previousSets[done.length];
        if (last && !card.unit && card.kind === 'goal' && card.num !== undefined && upcoming?.changes.at(-1) != null) {
          const prior = element('span', value(ex, last) + (unit || '回') + ' → ', 'rest-prev');
          slot.querySelector(':scope > .num').prepend(prior);
        }
        if (load && !card.unit) detail.prepend(element('b', load + ' ・ '));
      }
    }
    slot.append(timer);
    if (rest.large && !rest.verdict && done.length >= entry.goal) {
      const next = training.entries[nextUnfinished()];
      const upcoming = next && state.exercises.find(item => item.id === next.id);
      const cue = element('span', upcoming ? '次は ' + upcoming.name : '最後の種目が完了', 'next-cue');
      slot.append(cue);
    }
  }
  const track = element('div', '', 'track' + (rest ? '' : ' off'));
  track.append(element('div'));
  const aimed = focus?.id === ex.id && focus.index === done.length && done.length < entry.goal;
  if (aimed && !card.kind?.startsWith('verdict')) {
    const info = challengeResult(focus, [...done, entry.sets[done.length]]);
    if (!info.changed) slot.classList.add('aimed');
  }
  view.append(slot, track);
  if (!rest && source?.cue) view.append(element('p', source.cue, 'cue'));
  if (!item?.load && !rest && !training.light && !done.length && !previousSets.length && (!focus || personal)) {
    const amount = value(ex, entry.sets[0]);
    const choose = action(personal ? '目標を解除' : '目標 ' + amount + (unit || '回'), () => {
      training.focus = personal ? null : { id: ex.id, index: 0, goal: amount, personal: true };
      render();
    }, 'pill');
    choose.disabled = !personal && !amount;
    choose.classList.add('first-goal');
    slot.append(choose);
  }
  const table = element('div', '', 'sets');
  const header = element('div', '', 'hd');
  for (const text of ['セット', ex.type === 'time' ? '前回(秒)' : '前回',
    '目安', ex.type === 'time' ? '今回(秒)' : '今回', '']) {
    header.append(element('span', text));
  }
  table.append(header);
  const changes = compareSets(ex, done, previousSets).changes;
  for (let index = 0; index < Math.max(entry.goal, done.length); index++) {
    const saved = done[index];
    const current = !saved && index === done.length && done.length < entry.goal;
    const row = saved
      ? action('', () => editSet(session, saved, index), 'r done')
      : element('div', '', 'r' + (current ? ' cur' : ''));
    const today = saved ?? (current ? entry.sets[index] : null);
    const number = setValue(ex, today, 'td');
    if (!today) number.style.color = 'var(--hair)';
    const broken = saved && (index ? changes[index] > 0 : result.kind === 'clear' || (personal && value(ex, saved) >= focus.goal));
    if (broken) {
      number.classList.add('over');
      row.classList.add('broken');
    }
    const label = element('span', '', 'set-index');
    label.append(element('span', String(index + 1), 'no'));
    if (focus?.id === ex.id && focus.index === index &&
        (focus.personal || sameLoad(ex, saved ?? entry.sets[index], focus))) {
      row.classList.add('picked');
      const goal = focus.goal !== targets?.[index] ? focus.goal : '';
      label.append(element('span', '★' + goal, 'challenge-goal'));
    }
    row.append(label,
      setValue(ex, previousSets[index], 'pv'),
      element('span', String(targets?.[index] ?? '—'), 'target'), number,
      broken ? element('span', index ? signed(changes[index]) + (unit || '回') : '突破', 'set-win') :
        element('span', '', saved ? 'ok' : ''));
    table.append(row);
  }
  view.append(table);
  if (entry.adjusted && done.length < entry.goal) {
    view.append(element('p', '1セット目の実績に合わせて目安を調整しました。', 'adjustment'));
  }
  if (focus && focus.id !== ex.id) {
    const info = challengeResult(focus, session?.sets ?? []);
    if (info.actual === undefined || info.won) view.append(element('p',
      (info.won ? 'BREAK!　' : '★　') + info.label + '　' + (info.actual ?? focus.goal) + info.unit, 'focus-reminder'));
  }
  if (rest) updateRest();
}

function loadText(ex, set) {
  return ex.type === 'band'
    ? state.bands.find(item => item.id === set.bandId)?.name ?? 'なし'
    : ex.type === 'weight' ? set.kg + 'kg' : '';
}

function setText(ex, set) {
  const prefix = loadText(ex, set);
  return (prefix ? prefix + ' ' : '') + value(ex, set) + (ex.type === 'time' ? '秒' : '');
}

function setValue(ex, set, className = '') {
  const number = element('span', set ? String(value(ex, set)) : '—', className);
  if (set && (ex.type === 'band' || ex.type === 'weight')) {
    number.append(document.createTextNode(' '), element('small', loadText(ex, set), 'ed'));
  }
  return number;
}

function appendSetHistory(parent, ex, sets, highlight = false, compact = false) {
  sets.forEach((set, index) => {
    const load = loadText(ex, set);
    const same = index > 0 && load === loadText(ex, sets[index - 1]);
    if (index) parent.append(document.createTextNode(
      compact && (!load || same) ? '・' : load && same ? '・' : ' ・ '
    ));
    if (load && !same) {
      parent.append(compact ? element('small', load) : document.createTextNode(load + ' '));
    }
    parent.append(index === 0 && highlight
      ? element('b', String(value(ex, set)))
      : document.createTextNode(String(value(ex, set))));
  });
  if (ex.type === 'time') parent.append(document.createTextNode('秒'));
}

// セットを完了した直後は、次のボタンが ✓ の丸から開いて出る
function checked(button) {
  if (!justCompleted) return button;
  button.classList.add('ok');
  button.append(element('i', '', 'tick'));
  button.addEventListener('animationend', event => {
    if (event.animationName === 'go-open') button.classList.remove('ok');
  });
  return button;
}

function renderTrain() {
  if (rest && rest.end <= Date.now()) {
    endRest(true);
    return;
  }
  renderTrainPaper();
  const entry = currentEntry();
  const ex = state.exercises.find(item => item.id === entry.id);
  const finished = entry.cursor >= entry.goal;
  if (rest) {
    const sub = element('div', '', 'sub');
    sub.append(action('+15秒', () => {
      dismissVerdict();
      rest.end += 15000;
      rest.duration += 15000;
      saveTraining();
      updateRest();
    }), action('休憩を終える', () => endRest(false)));
    dock.append(sub);
  }
  if (finished) {
    const sub = element('div', '', 'subgo');
    sub.append(action('＋ もう1セット', () => {
      dismissVerdict();
      const done = trainingSession().sets.filter(set => set.exerciseId === ex.id);
      entry.goal = Math.max(entry.goal, done.length) + 1;
      entry.sets[done.length] = { ...done.at(-1) };
      render();
    }));
    const next = nextUnfinished();
    dock.append(sub);
    if (next < 0) {
      dock.append(checked(action('トレーニングを終える', finishWorkout, 'go')));
    } else {
      const upcoming = state.exercises.find(item => item.id === training.entries[next].id);
      const jump = action('', () => moveExercise(next - training.index), 'go jump-next');
      jump.setAttribute('aria-label', '次の種目へ ' + upcoming.name);
      jump.append(element('span', upcoming.name), element('span', '→'));
      dock.append(checked(jump));
    }
  } else {
    const set = entry.sets[entry.cursor];
    setLoadControls(ex, set, dock, () => {
      dismissVerdict();
      render();
    });
    counter(ex, set);
    dock.append(checked(action((entry.cursor + 1) + 'セット目を完了', completeSet, 'go')));
  }
  const nav = element('div', '', 'nav');
  const previous = action('◀ 前', () => moveExercise(-1));
  previous.disabled = training.index === 0;
  const memo = action('メモ', trainingMore);
  if (recent(state, ex.id, training.date, 1)[0]?.note?.trim()) {
    memo.classList.add('has-memo');
    memo.title = '前回のメモあり';
  }
  nav.append(homeButton(), previous, memo);
  if (!finished && training.index < training.entries.length - 1) {
    nav.append(action('次 ▶', () => moveExercise(1)));
  }
  dock.append(nav);
  if (rest && !rest.large) {
    const row = view.querySelector('.sets .cur');
    if (row) view.scrollTop += Math.max(0, Math.ceil(row.getBoundingClientRect().bottom - dock.getBoundingClientRect().top));
  }
}

// トレーニング中の負荷変更は、その種目の残りの未実施セットにも引き継ぐ。
function carryToRemaining(ex, set, parent) {
  if (parent !== dock) return;
  const entry = currentEntry();
  if (entry.sets[entry.cursor] !== set) return;
  carryLoad(ex, entry.sets, entry.cursor);
  const done = trainingSession()?.sets.filter(s => s.exerciseId === ex.id) ?? [];
  adjustEntryTargets(entry, ex, prescription(ex.id), done);
}

function setLoadControls(ex, set, parent, refresh) {
  if (ex.type === 'weight') {
    const change = (kg, direct) => {
      set.kg = kg;
      carryToRemaining(ex, set, parent);
      if (!direct) refresh();
      else if (parent === dock) {
        dismissVerdict();
        renderTrainPaper();
        saveTraining();
      }
    };
    const group = stepper('重さ', set.kg ?? 0, 0, 500, 0.5, change, 'kg');
    const row = group.querySelector('.stepper');
    group.firstChild.remove();
    row.classList.add('weight-step');
    row.firstChild.textContent = '−0.5';
    row.lastChild.textContent = '+0.5';
    for (const step of [-2.5, 2.5]) {
      const quick = action(step < 0 ? '−2.5' : '+2.5', () => {
        change(Math.max(0, Math.min(500, (set.kg ?? 0) + step)));
      }, 'pm');
      quick.setAttribute('aria-label', '重さを2.5kg' + (step < 0 ? '減らす' : '増やす'));
      if (step < 0) row.prepend(quick);
      else row.append(quick);
    }
    parent.append(group);
  }
  if (ex.type === 'band') {
    const chips = element('div', '', 'chips');
    for (const band of state.bands) {
      const button = action(band.name, () => {
        set.bandId = band.id;
        carryToRemaining(ex, set, parent);
        refresh();
      }, 'chip' + (band.id === set.bandId ? ' on' : ''));
      button.setAttribute('aria-pressed', String(band.id === set.bandId));
      chips.append(button);
    }
    parent.append(chips);
  }
}

// Start with a short preparation window. Derive elapsed time from the clock
// so a throttled interval or a background tab cannot lose seconds.
function measureSet(ex, set) {
  dismissVerdict();
  if (rest) endRest(false);
  const { sheet, content } = homeSheet(ex.name);
  sheet.classList.add('stopwatch');
  const status = element('p', '', 'watch-status');
  status.setAttribute('role', 'status');
  const face = element('div', '', 'watch-face');
  const readout = element('span', '', 'num');
  readout.setAttribute('role', 'timer');
  const index = currentEntry().cursor;
  const previous = previousSetsFor(ex, training.date)[index];
  const planned = index === 0 ? line(state, ex.id, training.date).value : previous && previous.sec + 1;
  const focus = training.focus;
  const goal = prescription(ex.id)?.load ? set.sec :
    focus?.id === ex.id && focus.index === index ? focus.goal :
    previous?.sec === set.sec ? planned : set.sec;
  const target = Math.min(600, Math.max(1, goal || set.sec || 30));
  const caption = element('small', '目標 ' + target + '秒');
  face.append(status, readout, caption);
  let started = false;
  let from = Date.now() + 3000;
  let accumulated = 0;
  let running = true;
  let reached = false;
  let interval;
  const limit = 600000;
  const elapsed = () => Math.min(limit, accumulated + (running ? Math.max(0, Date.now() - from) : 0));
  const pause = action('一時停止', () => {
    if (running) accumulated = elapsed();
    else from = Date.now();
    running = !running;
    tick();
  }, 'pill');
  const reset = action('やり直す', () => {
    from = Date.now() + 3000;
    accumulated = 0;
    started = false;
    running = true;
    reached = false;
    tick();
  }, 'pill');
  function finish(record) {
    const seconds = Math.floor(elapsed() / 1000);
    if (!seconds || !sheet.open) return;
    set.sec = seconds;
    clearInterval(interval);
    saveTraining();
    if (record) window.addEventListener('popstate', () => {
      if (currentMode === 'train' && currentEntry().sets[index] === set && currentEntry().cursor === index) completeSet();
    }, { once: true });
    sheet.close();
  }
  const apply = action('調整', () => finish(false), 'pill');
  const record = action('セット完了', () => finish(true), 'go');
  const controls = element('div', '', 'watch-controls');
  controls.append(reset, pause, apply);
  content.append(face, controls, record);
  function tick() {
    const ms = elapsed();
    const seconds = Math.floor(ms / 1000);
    const remaining = Math.ceil((from - Date.now()) / 1000);
    if (ms >= limit) {
      accumulated = limit;
      running = false;
    }
    if (remaining <= 0 && !started) {
      started = true;
      navigator.vibrate?.(80);
    }
    if (seconds >= target && !reached) {
      reached = true;
      navigator.vibrate?.([100, 80, 100]);
    }
    const message = remaining > 0 ? '開始まで' : seconds === 600 ? '10分' :
      !running ? '一時停止中' : (index + 1) + 'セット目';
    caption.textContent = (reached ? '✓ ' : '目標 ') + target + '秒';
    if (status.textContent !== message) status.textContent = message;
    readout.textContent = remaining > 0 ? String(remaining) :
      Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    face.style.setProperty('--sweep', Math.min(360, 360 * ms / (target * 1000)) + 'deg');
    face.classList.toggle('reached', reached);
    pause.disabled = remaining > 0 || seconds >= 600;
    pause.textContent = running ? '一時停止' : '再開';
    record.disabled = apply.disabled = seconds < 1;
    record.textContent = seconds ? seconds + '秒で完了' : 'セット完了';
  }
  tick();
  interval = setInterval(tick, 100);
  sheet.addEventListener('close', () => clearInterval(interval), { once: true });
}

function counter(ex, set, parent = dock) {
  const time = ex.type === 'time';
  const step = time ? 5 : 1;
  const max = time ? 600 : 200;
  const key = time ? 'sec' : 'reps';
  const row = element('div', '', 'counter');
  const big = element('div', '', 'big');
  const number = directNumber(set[key], 0, max, false, time ? '秒数' : '回数', next => {
    dismissVerdict();
    set[key] = next;
    if (parent === dock) {
      renderTrainPaper();
      saveTraining();
    }
  });
  big.append(number, element('small', time ? '秒' : '回'));
  function draw() {
    number.textContent = String(set[key]);
  }
  function change(direction) {
    dismissVerdict();
    const next = Math.max(0, Math.min(max, set[key] + direction * step));
    if (next === set[key]) return;
    set[key] = next;
    navigator.vibrate?.(5);
    draw();
    if (parent === dock) {
      renderTrainPaper();
      saveTraining();
    }
  }
  let delay;
  let repeat;
  let pointer = null;
  function stop() {
    clearTimeout(delay);
    clearInterval(repeat);
    pointer = null;
  }
  stopCounter = stop;
  function button(direction) {
    const control = action(direction < 0 ? '−' : '＋', event => {
      // Keyboard and assistive clicks have no pointerdown.
      if (event.detail === 0) change(direction);
    }, 'pm');
    control.setAttribute('aria-label', ex.name + ' ' + (time ? '5秒' : '1回') +
      (direction < 0 ? '減らす' : '増やす'));
    control.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      stop();
      pointer = event.pointerId;
      row.querySelector('input')?.blur();
      change(direction);
      delay = setTimeout(() => {
        change(direction);
        repeat = setInterval(() => change(direction), 100);
      }, 400);
    });
    control.addEventListener('pointermove', event => {
      if (event.pointerId !== pointer) return;
      const bounds = control.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX >= bounds.right ||
          event.clientY < bounds.top || event.clientY >= bounds.bottom) stop();
    });
    for (const event of ['pointerup', 'pointerleave', 'pointercancel', 'lostpointercapture']) {
      control.addEventListener(event, stop);
    }
    return control;
  }
  row.append(button(-1), big, button(1));
  parent.append(row);
  if (time && parent === dock) {
    const hint = element('div', '', 'hint2 with-stopwatch');
    hint.append(action('時間を計る', () => measureSet(ex, set), 'measure'));
    parent.append(hint);
  }
  draw();
}

function editSet(session, set, index, context) {
  dismissVerdict();
  stopCounter();
  const ex = state.exercises.find(ex => ex.id === set.exerciseId);
  const title = (index + 1) + 'セット目を直す';
  const { sheet, content } = context ?? homeSheet(title);
  const draft = { ...set };
  sheet.addEventListener('close', () => stopCounter(), { once: true });
  sheet.setAttribute('aria-label', title);
  sheet.querySelector('h2').textContent = title;

  function refreshTargets() {
    if (index !== 0 || training?.date !== session.date) return;
    const entry = training.entries.find(e => e.id === ex.id);
    if (entry) adjustEntryTargets(entry, ex, prescription(ex.id), session.sets.filter(s => s.exerciseId === ex.id));
  }

  function draw() {
    stopCounter();
    content.replaceChildren();
    setLoadControls(ex, draft, content, draw);
    counter(ex, draft, content);
    content.append(action('保存', () => {
      stopCounter();
      const previous = { ...set };
      Object.assign(set, draft);
      if (!save()) {
        Object.assign(set, previous);
        return;
      }
      refreshTargets();
      render();
      if (context) context.back();
      else sheet.close();
    }, 'go sm'));
    const remove = element('div', '', 'subgo');
    remove.append(action('このセットを消す', () => {
      stopCounter();
      const position = session.sets.indexOf(set);
      const sessionPosition = state.sessions.indexOf(session);
      session.sets.splice(position, 1);
      const removedSession = !session.sets.length;
      if (removedSession) state.sessions.splice(sessionPosition, 1);
      if (!save()) {
        if (removedSession) state.sessions.splice(sessionPosition, 0, session);
        session.sets.splice(position, 0, set);
        return;
      }
      refreshTargets();
      render();
      const message = (index + 1) + 'セット目を消しました';
      const undo = () => {
        const restoreSession = !state.sessions.includes(session);
        if (restoreSession) state.sessions.splice(sessionPosition, 0, session);
        session.sets.splice(position, 0, set);
        if (!save()) {
          session.sets.splice(position, 1);
          if (restoreSession) state.sessions.splice(state.sessions.indexOf(session), 1);
          return;
        }
        refreshTargets();
        render();
        if (context) context.back();
      };
      if (context) context.back({ message, undo });
      else {
        sheet.close();
        toast(message, undo);
      }
    }, 'danger'));
    content.append(remove);
  }

  draw();
}

let justCompleted = false;

function previousSetsFor(ex, date) {
  const [previous] = recent(state, ex.id, date, 1);
  return previous?.sets.filter(set => set.exerciseId === ex.id) ?? [];
}

function signed(amount) {
  return (amount > 0 ? '＋' : amount < 0 ? '−' : '±') + Math.abs(amount);
}

function previousMaxKg(id, date) {
  let max = null;
  for (const session of state.sessions) {
    if (session.date >= date) continue;
    for (const set of session.sets) {
      if (set.exerciseId === id && set.reps > 0 && set.kg != null) max = Math.max(max ?? 0, set.kg);
    }
  }
  return max;
}

// 初期処方と記録は更新せず、未実施分の入力値と表示だけを一緒に補正する。
function adjustEntryTargets(entry, ex, item, done) {
  // 手動メニューの initial は前回の実測値。計画の目安がある場合だけ補正する。
  if (!item?.load || entry.goal < 2) return;
  const first = done[0];
  const load = item.load;
  const adjusted = adjustRemainingTargets(ex, item.targets, first && value(ex, first),
    first && sameLoad(ex, load, first));
  const targets = [...item.targets];
  for (let i = 1; i < Math.min(entry.goal, targets.length); i++) {
    if (i < done.length) {
      targets[i] = entry.adjusted?.[i] ?? targets[i];
      continue;
    }
    const set = entry.sets[i];
    if (sameLoad(ex, set, load)) targets[i] = adjusted[i];
    if (targets[i] !== (entry.adjusted?.[i] ?? item.targets[i])) {
      set[ex.type === 'time' ? 'sec' : 'reps'] = targets[i];
    }
  }
  if (targets.some((v, i) => i >= done.length && v !== item.targets[i])) entry.adjusted = targets;
  else delete entry.adjusted;
}

function completeSet() {
  const entry = currentEntry();
  if (entry.cursor >= entry.goal) return;
  const ex = state.exercises.find(item => item.id === entry.id);
  const set = { ...entry.sets[entry.cursor] };
  let session = trainingSession();
  const created = !session;
  const first = !session?.sets.some(item => item.exerciseId === ex.id);
  const result = first ? trainingResult(set) : null;
  const maximum = personalBest(state, set, training.date);
  const priorKg = ex.type === 'weight' && set.reps > 0 ? previousMaxKg(ex.id, training.date) : null;
  const heavier = priorKg !== null && set.kg > priorKg &&
    !session?.sets.some(other => other.exerciseId === ex.id && other.reps > 0 && other.kg >= set.kg);
  if (!session) {
    session = { id: uid('s'), date: training.date, light: training.light,
      variant: training.daily?.variant ?? 'custom', planId: training.daily?.planId ?? null,
      note: training.note, toCoach: training.toCoach, sets: [] };
    state.sessions.push(session);
  }
  const previousPlan = session.planned;
  if (first) {
    const item = prescription(ex.id);
    const personal = training.focus?.personal && training.focus.id === ex.id;
    const target = item?.load ? item.targets[0] : personal ? training.focus.goal : line(state, ex.id, training.date).value;
    // 手動メニューでは前回の負荷がラインの基準。実際に選んだ負荷とは異なることがある。
    const load = item?.load ?? (personal ? set : previousSetsFor(ex, training.date)[0]);
    if (target != null && load) {
      const { kg = null, bandId = null } = load;
      const planned = { exerciseId: ex.id, target, kg, bandId };
      if (!item?.load && !personal) planned.line = true;
      session.planned = [...(previousPlan ?? []).filter(p => p.exerciseId !== ex.id), planned];
    }
  }
  session.sets.push(set);
  if (!save()) {
    if (previousPlan) session.planned = previousPlan;
    else delete session.planned;
    session.sets.pop();
    if (created) state.sessions.splice(state.sessions.indexOf(session), 1);
    return;
  }
  entry.cursor++;
  if (first) adjustEntryTargets(entry, ex, prescription(ex.id), [set]);
  let verdict = null;
  if (first) {
    let title = '基準';
    let small = '';
    if (result.kind === 'clear' || result.kind === 'short') {
      title = result.kind === 'clear' ? '突破' : 'あと' + result.diff;
      const item = prescription(ex.id);
      if (item?.load) {
        small = '目安 ' + item.targets[0] + (ex.type === 'time' ? '秒' : '回');
      } else {
        const date = new Date(training.date + 'T12:00:00');
        date.setDate(date.getDate() + 1);
        const next = line(state, ex.id, localDate(date));
        if (result.kind === 'clear') {
          small = next.value === undefined ? lineText(next, ex) :
            '次のライン ' + next.value + (ex.type === 'time' ? '秒' : '');
        } else if (next.value !== undefined) {
          small = '次回のライン ' + next.value + (ex.type === 'time' ? '秒' : '');
        }
      }
      if (result.kind === 'clear' && maximum === null) navigator.vibrate?.(60);
    } else if (result.kind === 'previous') {
      title = result.diff > 0 ? '前回より +' + result.diff :
        result.diff < 0 ? '前回より −' + Math.abs(result.diff) : '前回と同じ';
      small = result.next + 'を検討';
    } else if (result.kind === 'newload') {
      title = '新しい負荷';
      small = (loadText(ex, set) || ex.name) + 'の1本目';
    }
    verdict = { value: value(ex, set), title, small, clear: result.kind === 'clear' };
  }
  const clearLabel = prescription(ex.id)?.load ? '目安突破' : 'ライン突破';
  if (maximum !== null) {
    const detail = verdict ? ' ・ ' + (result.kind === 'clear' ? clearLabel : verdict.title) : '';
    verdict = { value: value(ex, set), title: '自己ベスト',
      small: 'これまで ' + maximum + (ex.type === 'time' ? '秒' : '回') + detail, pr: true };
    navigator.vibrate?.([80, 60, 160]);
  }
  const sets = session.sets.filter(item => item.exerciseId === ex.id);
  const comparison = compareSets(ex, sets, previousSetsFor(ex, training.date));
  const final = sets.length === entry.goal;
  const gain = comparison.changes.at(-1);
  const unit = ex.type === 'time' ? '秒' : '回';
  const totalBreak = final && comparison.delta !== null && comparison.delta > 0;
  const focus = training.focus;
  const hit = focus?.id === ex.id && focus.index === sets.length - 1 && challengeResult(focus, sets).won;
  const personal = hit && focus.personal;
  const cleared = first ? result.kind === 'clear' || personal : gain > 0 || totalBreak;
  if (personal) {
    verdict = { value: value(ex, set), title: '目標達成', small: '最初の目標 ' + focus.goal + unit, clear: true };
    navigator.vibrate?.(60);
  }
  const message = personal ? '目標達成　' + value(ex, set) + unit : first ? clearLabel + '　' + value(ex, set) + unit :
    gain > 0 ? signed(gain) + unit : '合計 ' + signed(comparison.delta) + unit;
  const total = (final ? '合計 ' : 'ここまで ') + comparison.total + unit +
    (final && comparison.delta !== null ? '（' + signed(comparison.delta) + unit + '）' : '');
  if (!first && cleared && maximum === null) {
    verdict = { value: value(ex, set), title: gain > 0 ? '前回比 ' + signed(gain) + unit : '合計突破',
      small: total, clear: true };
    navigator.vibrate?.(60);
  }
  if (heavier) {
    verdict = { value: set.kg, unit: 'kg', title: '最高重量', small: signed(Math.round((set.kg - priorKg) * 10) / 10) + 'kg', clear: true };
    navigator.vibrate?.([80, 60, 160]);
  }
  clearInterval(restInterval);
  const duration = state.settings.restSec * 1000;
  const rotate = training.circuit ? nextUnfinished() : -1;
  if (rotate >= 0) {
    training.index = rotate;
    verdict = null;
  }
  rest = { end: Date.now() + duration, duration, verdict, verdictUntil: Date.now() + 2500,
    large: !!training.largeRest && (!final || rotate >= 0) };
  justCompleted = true;
  render();
  justCompleted = false;
  restInterval = setInterval(updateRest, 250);
  if (heavier) {
    burst(sets.length, final, priorKg + ' → ' + set.kg + ' kg', '最高重量', true);
  } else if (cleared || maximum !== null) {
    const best = maximum !== null ? '★ 自己ベスト更新 ' + value(ex, set) + unit : '';
    burst(sets.length, final, cleared ? message : '自己ベスト更新　' + value(ex, set) + unit,
      [cleared && best, (final || !cleared) && total].filter(Boolean).join(' ・ '), hit);
  }
}

function updateRest() {
  if (!rest) return;
  const remaining = Math.max(0, Math.ceil((rest.end - Date.now()) / 1000));
  if (!remaining) {
    endRest(true);
    return;
  }
  if (rest.verdict && Date.now() >= rest.verdictUntil) dismissVerdict();
  const bar = view.querySelector('.restbar');
  if (bar) {
    const fraction = Math.max(0, Math.min(100, (rest.end - Date.now()) / rest.duration * 100));
    view.querySelector('.track > div').style.width = fraction + '%';
    bar.style.setProperty('--remaining', fraction + '%');
    bar.classList.toggle('ready', remaining <= 5);
    bar.querySelector('.num').textContent =
      Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0');
  }
}

function endRest(vibrate) {
  clearInterval(restInterval);
  rest = null;
  saveTraining();
  if (vibrate) navigator.vibrate?.([300, 100, 300]);
  if (currentMode === 'train') render();
}

function trainingMore() {
  dismissVerdict();
  const { sheet, content } = homeSheet('メモ');
  const [previous] = recent(state, currentEntry().id, training.date, 1);
  if (previous?.note?.trim()) {
    const reminder = element('div', '', 'last-note');
    reminder.append(element('b', previous.date.slice(5).replace('-', '/') + ' のトレーニングメモ'),
      element('p', previous.note));
    content.append(reminder);
  }
  const label = element('label', '', 'stack');
  const note = element('textarea');
  note.value = training.note;
  function saveNote() {
    const session = trainingSession();
    if (session) {
      session.note = training.note;
      session.toCoach = training.toCoach;
      save();
    }
    saveTraining();
  }
  note.addEventListener('input', () => {
    training.note = note.value;
    saveNote();
  });
  label.append(element('span', 'メモ'), note);
  const coach = action('', () => {
    training.toCoach = !training.toCoach;
    saveNote();
    drawCoach();
  }, 'toggle');
  function drawCoach() {
    coach.textContent = configured() ? 'コーチに送る' : '連携時にコーチに送る';
    coach.classList.toggle('on', training.toCoach);
    coach.setAttribute('aria-pressed', String(training.toCoach));
    const knob = element('i');
    knob.setAttribute('aria-hidden', 'true');
    coach.append(knob);
  }
  drawCoach();
  content.append(label, coach);
}

function orderLabel(index) {
  return training.entries.length <= 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

function exerciseProgress(sheet, content, unfinishedOnly = false) {
  training.entries.forEach((entry, index) => {
    const count = completedSets(entry);
    const done = count >= entry.goal;
    if (done && unfinishedOnly) return;
    const ex = state.exercises.find(ex => ex.id === entry.id);
    const row = action('', () => {
      training.index = index;
      sheet.close();
      render();
    }, 'jl' + (done ? ' done' : ''));
    row.dataset.exerciseId = entry.id;
    if (index === training.index) row.setAttribute('aria-current', 'step');
    row.setAttribute('aria-label', ex.name + ' ' + count + ' / ' + entry.goal + 'セット' + (done ? ' 完了' : ''));
    const name = element('span', ex.name);
    const bar = element('i');
    bar.style.setProperty('--done', Math.min(100, count / entry.goal * 100) + '%');
    name.append(bar);
    const icon = content.querySelector('.sequence') ? element('b', orderLabel(index), 'order-id') : partBadge(ex.part);
    row.append(icon, name, element('span', count + ' / ' + entry.goal, 'c'));
    content.append(row);
  });
}

function trainingExercises() {
  dismissVerdict();
  const { sheet, content } = homeSheet('今日の種目');
  if (training.entries.length > 1) {
    const modes = element('div', '', 'card-modes circuit-modes');
    const sequence = element('div', '', 'sequence');
    function showOrder() {
      sequence.replaceChildren();
      for (const button of modes.children) {
        button.setAttribute('aria-pressed', String((button === modes.lastChild) === !!training.circuit));
      }
      const order = training.entries.map((entry, i) => ({
        label: orderLabel(i), left: Math.max(0, entry.goal - completedSets(entry))
      }));
      order.push(...order.splice(0, training.index));
      let n = 0;
      while (n < 6 && order.some(item => item.left)) {
        for (const item of order) {
          while (item.left && n < 6) {
            sequence.append(element('span', item.label));
            item.left--;
            n++;
            if (training.circuit) break;
          }
        }
      }
      if (order.some(item => item.left)) sequence.append(element('i', '…'));
    }
    for (const circuit of [false, true]) {
      modes.append(action(circuit ? 'サーキット' : '種目ごと', () => {
        training.circuit = circuit;
        saveTraining();
        showOrder();
        renderTrainPaper();
      }, 'pill'));
    }
    showOrder();
    content.append(modes, sequence);
  }
  const exclusions = exerciseExclusions(state, training.date);
  const allowed = ex => availableExercise(ex, exclusions);
  exerciseProgress(sheet, content);
  content.append(action('＋ 種目を足す', () => {
    content.replaceChildren();
    const available = state.exercises.filter(item => allowed(item) &&
      !training.entries.some(entry => entry.id === item.id));
    content.append(action('一覧から新しい種目を追加', () => {
      window.addEventListener('popstate', () => showLibrary(false, { onAdded(ids) {
        training.index = training.entries.length;
        training.entries.push(...ids.map(id => trainingEntry(id)));
      } }), { once: true });
      sheet.close();
    }, 'addrow'));
    if (available.length) content.append(element('p', '登録済みの種目', 'dim'));
    for (const ex of available) {
      content.append(action(ex.name, () => {
        training.entries.push(trainingEntry(ex.id));
        training.index = training.entries.length - 1;
        sheet.close();
        render();
      }));
    }
  }, 'addrow'));
  const ex = state.exercises.find(item => item.id === currentEntry().id);
  if (ex.nextId && state.exercises.some(item => item.id === ex.nextId && allowed(item))) {
    content.append(action('この種目を次の段階へ', () => {
      const index = training.entries.findIndex(entry => entry.id === ex.nextId);
      if (index >= 0) training.index = index;
      else training.entries[training.index] = trainingEntry(ex.nextId);
      sheet.close();
      render();
    }, 'addrow'));
  }
}

function requestFinishWorkout() {
  dismissVerdict();
  const remaining = training.entries.reduce((n, entry) => n + Math.max(0, entry.goal - completedSets(entry)), 0);
  if (!remaining) {
    finishWorkout();
    return;
  }
  const { sheet, content } = homeSheet('残り' + remaining + 'セット');
  exerciseProgress(sheet, content, true);
  content.append(action('ここまでで終える', () => {
    // シートの履歴を戻してから、トレーニングをまとめに置き換える。
    window.addEventListener('popstate', finishWorkout, { once: true });
    sheet.close();
  }, 'go sm'));
  sheet.querySelector('.dialog-actions button').textContent = '続ける';
}

function finishWorkout() {
  endRest(false);
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  go('summary');
}

function countUp(parent) {
  const walker = document.createTreeWalker(parent, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const parts = node.textContent.split(/(\d+)/);
    if (parts.length === 1) continue;
    node.replaceWith(...parts.map((text, index) => {
      if (index % 2 === 0) return document.createTextNode(text);
      const number = element('span', text, 'cu');
      number.style.setProperty('--to', text);
      return number;
    }).filter(item => item.textContent));
  }
}

function weeklyTarget() {
  const n = state.settings.targetDays;
  return Number.isInteger(n) && n >= 1 && n <= 7 ? n : 0;
}

function weekHeading(parent, today) {
  const week = weekStats(state, today);
  const goal = weeklyTarget();
  const met = goal && week.days >= goal;
  const button = action('', () => weeklyRhythm(today), 'pill week-stats' + (met ? ' met' : ''));
  button.append(element('b', (met ? '✓ ' : '') + week.days + (goal ? ' / ' + goal : '') + '日'),
    element('span', Object.values(week.partSets).reduce((sum, n) => sum + n, 0) + 'セット'));
  button.setAttribute('aria-label', '週の記録と目標 ' + button.textContent);
  parent.append(element('p', '今週', 'k'), button, weekStrip(today));
}

function rhythmGraph(today, goal) {
  const graph = element('div', '', 'rhythm');
  const weeks = weekHeat(state, today);
  const monday = new Date(weekStart(today) + 'T12:00:00');
  const max = Math.max(4, goal, ...weeks);
  weeks.forEach((days, i) => {
    const bar = element('div', '', 'rhythm-bar');
    const start = new Date(monday);
    start.setDate(start.getDate() - (11 - i) * 7);
    const label = shortDate(localDate(start));
    bar.setAttribute('aria-label', label + 'からの週 ' + days + '日');
    bar.style.setProperty('--height', (days / max * 100) + '%');
    if (goal && days >= goal) bar.classList.add('met');
    if (days) bar.append(element('b', String(days), 'num'));
    if (i === 0 || i === 11 || i === 5) bar.append(element('small', i === 11 ? '今週' : label));
    graph.append(bar);
  });
  if (goal) {
    const rule = element('i');
    rule.style.bottom = (goal / max * 100) + '%';
    graph.append(rule);
  }
  return graph;
}

function weeklyRhythm(today) {
  const { sheet, content } = homeSheet('12週間');
  let goal = weeklyTarget();
  const label = element('div', '', 'head');
  const level = element('b');
  label.append(element('b', '週の目標'), level);
  const options = element('div', '', 'day-options');
  for (let n = 1; n <= 7; n++) {
    const button = action(String(n), () => { goal = n; draw(); }, 'pill');
    button.setAttribute('aria-label', '週' + n + '日');
    options.append(button);
  }
  const off = action('設定なし', () => { goal = 0; draw(); }, 'pill');
  const saveButton = action('保存', () => {
    const previous = state.settings;
    state.settings = { ...previous, targetDays: goal };
    if (!save()) {
      state.settings = previous;
      return;
    }
    sheet.close();
    render();
  }, 'go sm');
  const actions = element('div', '', 'rhythm-actions');
  actions.append(off, saveButton);
  function draw() {
    level.textContent = goal ? goal + '日' : '—';
    [...options.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i + 1 === goal)));
    off.setAttribute('aria-pressed', String(!goal));
    content.replaceChildren(rhythmGraph(today, goal), label, options, actions);
  }
  draw();
}

function weekStrip(today) {
  const week = element('div', '', 'week');
  const [year, month, day] = weekStart(today).split('-').map(Number);
  const days = new Set(state.sessions.filter(session => session.sets.length)
    .map(session => session.date));
  [...'月火水木金土日'].forEach((name, index) => {
    const date = localDate(new Date(year, month - 1, day + index));
    const cell = element('span', name);
    const mark = element('i', '', [days.has(date) ? 'd' : '', date === today ? 't' : '']
      .filter(Boolean).join(' '));
    mark.dataset.day = String(Number(date.slice(-2)));
    cell.setAttribute('aria-label', date + (days.has(date) ? ' 実施済み' : date === today ? ' 今日' : ''));
    cell.append(mark);
    if (currentMode === 'today' && date <= today && !(training && date === training.date)) {
      const button = action('', () => recordDay(date), 'day');
      button.setAttribute('aria-label', dayLabel(date) + (days.has(date) ? ' 筋トレ' : ''));
      button.append(cell);
      week.append(button);
    } else week.append(cell);
  });
  return week;
}

function showWorkoutCard(stats, highlight) {
  const { sheet, content } = homeSheet('記録カード');
  sheet.classList.add('workout-card');
  let url;
  const preview = element('div', '', 'stack');
  if (highlight) {
    const modes = element('div', '', 'card-modes');
    for (const name of ['全体', '種目別']) {
      const button = action(name, () => {
        for (const item of modes.children) item.setAttribute('aria-pressed', String(item === button));
        draw(name === '種目別');
      }, 'pill');
      button.setAttribute('aria-pressed', String(name === '全体'));
      modes.append(button);
    }
    content.append(modes);
  }
  content.append(preview);
  sheet.addEventListener('close', () => { if (url) URL.revokeObjectURL(url); }, { once: true });
  function draw(selected) {
    if (url) URL.revokeObjectURL(url);
    const canvas = workoutCard({ ...stats, highlight: selected ? highlight : null });
    const actions = element('div', '', 'card-actions');
    const download = element('a', '画像を保存');
    download.download = 'workout-' + stats.date + '.png';
    download.setAttribute('aria-disabled', 'true');
    actions.append(download);
    preview.replaceChildren(canvas, actions);
    canvas.toBlob(blob => {
      if (!sheet.open || !canvas.isConnected) return;
      if (!blob) {
        actions.replaceChildren(element('p', '画像を作れませんでした。もう一度お試しください'));
        return;
      }
      download.removeAttribute('aria-disabled');
      url = URL.createObjectURL(blob);
      download.href = url;
      if (!navigator.share || !navigator.canShare) return;
      const files = [new File([blob], download.download, { type: 'image/png' })];
      if (navigator.canShare({ files })) actions.append(action('共有する', async () => {
        try {
          await navigator.share({ files });
        } catch (error) {
          if (error.name !== 'AbortError') toast('共有できませんでした。画像を保存してお使いください');
        }
      }));
    }, 'image/png');
  }
  draw(false);
}

function workoutHighlights(ex, sets, before, comparison, cleared, priorKg, focus, target) {
  const wins = [];
  function add(label, old, amount, unit, set, goal = false) {
    const delta = Math.round((amount - old) * 10) / 10;
    const score = goal || unit === 'kg' ? amount + unit : '+' + delta + unit;
    const baseline = (goal ? '目標 ' : '') + old + unit;
    wins.push({ title: ex.name + ' ・ ' + label, score, baseline, amount, unit,
      result: baseline + ' → ' + amount + unit, set, final: set === sets.length,
      picked: focus?.id === ex.id && focus.index === set - 1 && unit !== 'kg' && label !== '合計' });
  }
  if (priorKg !== null) {
    const peak = Math.max(...sets.map(set => set.reps > 0 ? set.kg : 0));
    if (peak > priorKg) add('最高重量', priorKg, peak, 'kg', sets.findIndex(s => s.kg === peak && s.reps > 0) + 1);
  }
  const unit = ex.type === 'time' ? '秒' : '回';
  comparison.changes.forEach((gain, i) => {
    if (i === 0 ? !cleared : !(gain > 0)) return;
    const personal = !i && focus?.personal && focus.id === ex.id;
    const goal = personal || !(gain > 0);
    const old = personal ? focus.goal : goal ? target.value : value(ex, before[i]);
    add((i + 1) + 'セット目', old, value(ex, sets[i]), unit, i + 1, goal);
  });
  if (sets.length > 1 && comparison.delta > 0) {
    add('合計', comparison.previous, comparison.total, unit, sets.length);
  }
  return wins;
}

function victoryPanel(wins, onSelect) {
  const banner = element('section', '', 'challenge won result-banner victories');
  const top = element('div', '', 'challenge-top');
  const title = element('p');
  const score = element('div', '', 'challenge-score');
  const page = element('span');
  let index = screen.winIndex ?? Math.max(0, wins.findIndex(item => item.picked));
  function show(i) {
    index = (i + wins.length) % wins.length;
    screen.winIndex = index;
    const win = wins[index];
    page.textContent = (index + 1) + ' / ' + wins.length;
    title.textContent = win.title;
    score.replaceChildren(element('span', win.baseline), element('i', '→'),
      element('strong', String(win.amount), 'num'), element('b', win.unit));
    onSelect(win);
  }
  const replay = action('BREAK!', () => {
    const win = wins[index];
    burst(win.set, win.final, win.result, win.title, true);
  }, 'pill replay');
  replay.setAttribute('aria-label', 'BREAK! をもう一度見る');
  top.append(replay);
  if (wins.length > 1) {
    const previous = action('‹', () => show(index - 1), 'pill');
    const next = action('›', () => show(index + 1), 'pill');
    previous.setAttribute('aria-label', '前の突破記録');
    next.setAttribute('aria-label', '次の突破記録');
    top.append(previous, page, next);
    let start;
    banner.addEventListener('touchstart', e => { start = e.touches[0]; }, { passive: true });
    banner.addEventListener('touchend', e => {
      const dx = e.changedTouches[0].clientX - start.clientX;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.changedTouches[0].clientY - start.clientY) * 2) {
        show(index + (dx < 0 ? 1 : -1));
      }
    }, { passive: true });
  }
  title.setAttribute('aria-live', 'polite');
  banner.append(top, title, score);
  show(index);
  return banner;
}

function weeklyGauges(today, session = null) {
  const counts = weeklyPartSets(state, today);
  const plan = loadPlan();
  const goals = phaseProgress(plan, today)?.status === 'active' ? plan.phase.weeklySets : {};
  const section = element('section', '', 'gauges');
  section.append(element('h3', '今週のセット数'));
  const recorded = session ? new Set(session.sets.map(set => set.exerciseId)) : null;
  for (const part of parts) {
    const count = counts[part] ?? 0;
    const goal = goals[part];
    const ids = recorded && state.exercises.filter(ex => ex.part === part && recorded.has(ex.id)).map(ex => ex.id);
    if (recorded ? !ids.length : !count && !goal) continue;
    const added = recorded ? session.sets.filter(set => ids.includes(set.exerciseId)).length : 0;
    const row = element('div', '', 'tally');
    const blocks = element('div', '', 'blocks');
    const max = Math.max(1, goal ?? 0, count);
    const steps = Math.min(max, 24);
    for (let i = 0; i < steps; i++) {
      const at = (i + 1) * max / steps;
      blocks.append(element('i', '', at <= count - added ? 'done' : at <= count ? 'added' : ''));
    }
    row.append(element('span', part), blocks, element('b', count + (goal == null ? '' : ' / ' + goal)));
    section.append(row);
  }
  if (section.childElementCount > 1) view.append(section);
}

function saveReport(session, change) {
  const previous = session.feedback;
  session.feedback = { ...previous, ...change };
  if (save()) {
    if (change.discomfort || change.jointExercises) {
      try { localStorage.removeItem('kintore:daily'); } catch {}
    }
    return true;
  }
  if (previous) session.feedback = previous;
  else delete session.feedback;
  return false;
}

function partOptions(selected, onChange) {
  const group = element('div', '', 'part-options');
  for (const part of parts) {
    const on = selected.includes(part);
    const button = action(part, () => onChange(on ? selected.filter(p => p !== part) : [...selected, part]));
    button.setAttribute('aria-pressed', String(on));
    group.append(button);
  }
  return group;
}

function coachingCard(session) {
  const { headline, detail, weekSummary, nextPreview } = sessionCoaching(state, session, loadPlan(), session.date);
  const card = element('section', '', 'session-coaching');
  const byline = element('div', '', 'coach-byline');
  byline.append(coachAvatar(), element('b', 'コーチからの講評'));
  card.append(byline, element('h2', headline), element('p', detail),
    element('p', weekSummary, 'coach-week'), element('p', nextPreview, 'coach-next'));
  return card;
}

function feedbackForm(sessions) {
  // 記録中のセッションと、同日の回答が最優先される保存先を分ける。
  const report = sessions.at(-1);
  const ids = new Set(sessions.flatMap(s => s.sets.map(set => set.exerciseId)));
  const form = element('section', '', 'feedback');
  const status = element('p', '', 'report');
  status.setAttribute('role', 'status');
  function update(change) {
    if (!saveReport(report, change)) return;
    if ((change.discomfort?.length || change.jointExercises?.length) && variant === 'custom') {
      variant = 'standard';
      try { localStorage.removeItem('kintore:manual'); } catch {}
    }
    draw();
    const avoided = change.discomfort;
    const joints = change.jointExercises;
    if (avoided || joints) view.querySelector('.session-coaching').replaceWith(coachingCard(sessions[0]));
    const names = joints?.map(id => state.exercises.find(ex => ex.id === id)?.name);
    const message = joints?.length
      ? names.join('・') + 'は次回候補から外し、同じ部位の別種目を優先します。'
      : joints ? '関節の違和感による除外を解除しました。' : '';
    status.textContent = '記録しました。' + message + (avoided?.length
      ? avoided.join('・') + 'の種目をこの端末の次回メニューから外しました。'
      : avoided ? '除外を解除しました。' : '') +
      (configured() ? joints?.length ? '同期後、コーチが翌朝見直します。' : '同期後、コーチに共有されます。' : '');
    status.scrollIntoView({ block: 'nearest' });
  }
  function draw() {
    const efforts = element('div', '', 'efforts');
    for (const [key, label, hint] of [
      ['easy', '余裕あり', 'あと数回できる'], ['just', 'ちょうどいい', 'あと2〜3回'], ['hard', 'きつい', 'フォーム限界']
    ]) {
      const button = action(label, () => update({ effort: key }));
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-description', hint);
      button.append(element('small', hint));
      button.setAttribute('aria-pressed', String(report.feedback?.effort === key));
      efforts.append(button);
    }
    const { avoidParts, jointExercises } = exerciseExclusions(state, report.date);
    const joints = element('div', '', 'joint-options');
    for (const id of ids) {
      const ex = state.exercises.find(ex => ex.id === id);
      if (!ex) continue;
      const selected = jointExercises.includes(id);
      const button = action(ex.name, () => update({
        jointExercises: selected ? jointExercises.filter(other => other !== id) : [...jointExercises, id]
      }));
      button.setAttribute('aria-pressed', String(selected));
      joints.append(button);
    }
    form.replaceChildren(element('h3', '筋肉の手応え（任意）'), efforts,
      element('h3', '関節の違和感（種目だけ外す）'), joints,
      element('h3', '部位の違和感（部位ごと外す）'),
      partOptions(avoidParts, discomfort => update({ discomfort })), status);
  }
  draw();
  return form;
}

function renderSummary() {
  const archive = currentMode === 'recap';
  const date = archive ? screen.date : training.date;
  const sessions = state.sessions.filter(s => s.date === date);
  const session = sessions.length && archive
    ? { ...sessions[0], sets: sessions.flatMap(s => s.sets) } : sessions[0];
  const asOf = archive ? { ...state, sessions: state.sessions.filter(s => s.date <= date && s.sets.length) } : state;
  const day = new Date(date + 'T12:00:00');
  if (archive) {
    const dates = [...new Set(state.sessions.filter(s => s.sets.length).map(s => s.date))].sort();
    const index = dates.indexOf(date);
    const bar = element('div', '', 'record-tools recap-dates');
    function arrow(step) {
      const target = dates[index + step];
      const button = action(step < 0 ? '‹' : '›', () => {
        const next = { ...screen, date: target, winIndex: undefined };
        window.history.replaceState(next, '');
        showScreen(next);
      });
      button.disabled = !target;
      button.setAttribute('aria-label', step < 0 ? '前のトレーニング' : '次のトレーニング');
      return button;
    }
    bar.append(arrow(-1), element('h1', day.getFullYear() + '年' + dayLabel(date)), arrow(1));
    view.append(bar);
  } else {
    view.append(element('p', dayLabel(date) + '曜 ・ 通算 ' + totalDays(state) + '日目', 'k'),
      element('h1', '今日の記録', 'exname'));
    if (session?.sets.length) view.append(element('p', '記録しました。', 'saved'), coachingCard(session));
  }
  const ids = [...new Set(session?.sets.map(set => set.exerciseId) ?? [])];
  const bests = session ? session.sets.filter(set => prKind(asOf, set, session.id) === 'pr')
    .map(set => set.exerciseId) : [];
  const focus = archive ? null : training.focus;
  const played = focus && challengeResult(focus, session?.sets ?? []);
  const podium = element('div', '', 'podium');
  const headline = element('div', '', 'work-count');
  podium.append(headline);
  view.append(podium);
  const parts = {};
  let breaks = 0;
  const wins = [];
  let highlight;
  if (ids.length) {
    const tools = element('div', '', 'result-tools');
    tools.append(action('記録カード', () => showWorkoutCard({
      date, days: totalDays(asOf), weekDays: weekStats(asOf, date).days,
      exercises: ids.length, sets: session.sets.length,
      bests: new Set(bests).size, breaks
    }, highlight), 'pill card-open'));
    if (ids.some(id => state.exercises.some(ex => ex.id === id && !ex.archived))) {
      tools.append(action('メニュー保存', () => bookmarkWorkout([session]), 'pill bookmark'));
    }
    podium.append(tools);
  }
  const next = new Date(day);
  next.setDate(next.getDate() + 1);
  for (const id of ids) {
    const ex = state.exercises.find(item => item.id === id);
    const sets = session.sets.filter(set => set.exerciseId === id);
    parts[ex.part] = (parts[ex.part] ?? 0) + sets.length;
    const unit = ex.type === 'time' ? '秒' : '';
    const planned = recordedTarget(state, date, sets[0]);
    const target = planned ? { kind: 'line', value: planned.target } : line(state, id, date);
    const result = firstSetResult(state, id, date, sets[0], planned);
    const cleared = result.kind === 'clear';
    const row = element('div', '', 'sumrow');
    row.dataset.exerciseId = id;
    const name = element('p', '', 'n');
    name.append(partBadge(ex.part), element('span', ex.name));
    const priorKg = ex.type === 'weight' ? previousMaxKg(id, date) : null;
    const before = previousSetsFor(ex, date);
    const comparison = compareSets(ex, sets, before);
    const results = workoutHighlights(ex, sets, before, comparison, cleared, priorKg, focus, target);
    const weightRecord = results.find(item => item.unit === 'kg');
    if (weightRecord) name.append(element('em', '最高重量 ' + weightRecord.score));
    else if (bests.includes(id)) name.append(element('em', '自己ベスト'));
    if (results.length) breaks++;
    wins.push(...results);
    const laterBreak = results.some(item => item.unit !== 'kg' && item.set > 1);
    if (cleared) name.append(element('span', '突破', 'stamp'));
    else if (laterBreak) name.append(element('span', 'セット突破', 'set-break'));
    row.append(name, comparisonTable(ex, sets, before));
    if (before.length) {
      const delta = comparison.changes[0];
      const label = delta === null ? '前回とは負荷が違います。' : '同負荷の1セット目　' +
        (delta === 0 ? '前回と同じです。' : signed(delta) + (unit || '回'));
      row.append(element('p', label, 'first-comparison'));
      if (delta === null) {
        const previous = recent(state, id, date, Infinity).find(session =>
          compareSets(ex, [sets[0]], [firstSet(state, ex, session)]).changes[0] !== null);
        if (previous) row.append(element('p', '同負荷の1セット目　' + shortDate(previous.date) + '　' +
          value(ex, firstSet(state, ex, previous)) + ' → ' + value(ex, sets[0]) + (unit || '回'), 'first-comparison'));
      }
    }
    if (ex.type === 'weight') {
      const volume = element('p', '総重量 ', 'lifted');
      volume.append(element('b', liftedWeight(sets).toLocaleString('ja-JP') + ' kg'));
      row.append(volume);
    }
    if (!archive && (!planned || planned.line) && target.value !== undefined && ['clear', 'short'].includes(result.kind)) {
      const after = line(state, id, localDate(next));
      const coming = element('p', '次回 ', 'next-target');
      coming.append(element('b', after.value === undefined ? lineText(after, ex) : after.value + (unit || '回')));
      row.append(coming);
    }
    view.append(row);
  }
  if (wins.length) {
    podium.prepend(victoryPanel(wins, item => { highlight = item; }));
  } else if (played?.actual !== undefined) {
    podium.prepend(challengePanel(focus, session.sets));
  } else {
    const banner = element('section', '', 'challenge result-banner');
    banner.append(element('strong', ids.length ? 'DONE!' : '今日はここまで'));
    if (ids.length) {
      const reps = session.sets.reduce((n, set) => n + (set.reps ?? 0), 0);
      const seconds = session.sets.reduce((n, set) => n + (set.sec ?? 0), 0);
      const kg = liftedWeight(session.sets.filter(set => set.kg != null));
      const totals = [reps && reps + '回', seconds && seconds + '秒', kg && kg.toLocaleString('ja-JP') + ' kg'];
      banner.append(element('p', totals.filter(Boolean).join(' ・ ')));
    }
    podium.prepend(banner);
  }
  if (ids.length) {
    for (const [n, title] of [[ids.length, '種目'], [session.sets.length, 'セット'],
      bests.length ? [new Set(bests).size, '自己ベスト'] : breaks ? [breaks, '突破種目'] :
      archive ? [totalDays(asOf), '通算日数'] : [weekStats(state, date).days, '今週の日数']]) {
      const stat = element('div');
      stat.append(element('b', String(n), 'num'), element('span', title));
      headline.append(stat);
    }
  } else headline.remove();
  if (archive) {
    for (const item of sessions) {
      if (item.note?.trim()) view.append(element('p', item.note, 'bm-card recap-note'));
    }
    const actions = element('div', '', 'launch');
    actions.append(action('編集', () => recordDay(date), 'pill'), action('戻る', back, 'go'));
    dock.append(actions);
    return;
  }
  if (ids.length) {
    weeklyGauges(date, session);
    view.append(feedbackForm(sessions));
  }
  const week = element('div', '', 'bm-card');
  weekHeading(week, date);
  view.append(week);
  const trained = Object.keys(parts);
  if (trained.length) {
    const weekly = weekStats(state, date).partSets;
    const card = element('div', '', 'bm-card today');
    const text = element('p');
    text.append(element('span', '今日きたえた部位', 'k'),
      element('b', trained.map(part => part + ' ' + parts[part]).join(' ・ ') + 'セット'),
      element('small', trained.length === 1
        ? '今週の' + trained[0] + ' ' + (weekly[trained[0]] ?? 0) + 'セット'
        : '今週 ' + trained.map(part => part + ' ' + (weekly[part] ?? 0)).join(' ・ ') + 'セット'));
    card.append(bodyFigure('today', 'front', parts));
    if (parts['背中']) card.append(bodyFigure('today', 'back', parts));
    card.append(text);
    view.append(card);
  }
  dock.append(action('ホームへ', returnHome, 'go'));
}

function weeklyReport(today) {
  const week = weekStart(today);
  const withSets = state.sessions.filter(session => session.sets.length && session.date <= today);
  const weeks = [...new Set([week, ...withSets.map(session => weekStart(session.date))])].sort().reverse();
  let index = 0;
  let card;
  function draw() {
    const start = weeks[index];
    const end = new Date(start + 'T12:00:00');
    end.setDate(end.getDate() + 6);
    const finish = localDate(end);
    const sessions = withSets.filter(item => item.date >= start && item.date <= finish)
      .sort((a, b) => b.date.localeCompare(a.date));
    const moves = new Map();
    const parts = {};
    let sets = 0, gains = 0;
    for (const item of sessions) {
      const ids = new Set(item.sets.map(set => set.exerciseId));
      sets += item.sets.length;
      for (const id of ids) {
        const ex = state.exercises.find(ex => ex.id === id);
        const current = item.sets.filter(set => set.exerciseId === id);
        parts[ex.part] = (parts[ex.part] ?? 0) + current.length;
        if (item.light) continue;
        const before = previousSetsFor(ex, item.date);
        const { changes } = compareSets(ex, current, before);
        changes.forEach((gain, i) => {
          if (!(gain > 0)) return;
          gains++;
          if (moves.has(id) && moves.get(id).gain >= gain) return;
          moves.set(id, { ex, gain, i, date: item.date, set: current[i], old: value(ex, before[i]) });
        });
      }
    }
    const next = bodyMapCard(parts, sessions);
    if (index) next.querySelector('.k').textContent = 'この週の部位（セット数）';
    const report = element('section', '', 'week-report');
    const heading = element('div', '', 'report-heading');
    function arrow(step, name) {
      const button = action(step > 0 ? '‹' : '›', () => { index += step; draw(); }, 'pill');
      button.setAttribute('aria-label', name);
      button.disabled = !weeks[index + step];
      return button;
    }
    heading.append(arrow(1, '前の記録週'), element('b',
      (index ? start.slice(0, 4) + '年 ' : '今週　') + shortDate(start) + ' – ' + shortDate(finish)),
      arrow(-1, '次の記録週'));
    const stats = element('div', '', 'report-stats');
    for (const [amount, label] of [[new Set(sessions.map(s => s.date)).size, '実施日数'],
      [sets, 'セット'], [gains, '前回超え']]) {
      const stat = element('div');
      stat.append(element('strong', String(amount), 'num'), element('span', label));
      stats.append(stat);
    }
    report.append(heading, stats);
    if (moves.size) {
      for (const { ex, gain, i, date, set, old } of moves.values()) {
        const row = action('', () => openTrend(ex.id, i + 1, date), 'pill gain-row');
        const name = element('div');
        const unit = ex.type === 'time' ? '秒' : '回';
        name.append(element('b', ex.name), element('small',
          shortDate(date) + ' ・ ' + (i + 1) + 'セット目　' + old + ' → ' + value(ex, set) + unit));
        const badge = element('b', '+' + gain, 'num');
        badge.append(element('small', unit));
        row.append(name, badge, element('span', '›'));
        report.append(row);
      }
    }
    next.prepend(report);
    if (card) card.replaceWith(next);
    card = next;
  }
  draw();
  return card;
}

function appendProgress(parent, ex, today) {
  const comparison = exerciseProgressComparison(state, ex.id, today);
  if (comparison) {
    const { fromDate, toDate, fromValue, toValue, loadLabel, kind } = comparison;
    const label = kind === 'month' ? '約1か月の比較' : kind === 'since' ? '同負荷の初回から' : '初回';
    const range = fromDate ? shortDate(fromDate) + ' → ' + shortDate(toDate) : shortDate(toDate);
    parent.append(element('p', label + ' ・ ' + loadLabel + ' ・ ' + range, 'period-comparison'),
      element('strong', (fromDate ? fromValue + ' → ' : '') + toValue + unit(ex), 'period-values'));
  }
  const transfer = latestLoadTransfer(state, ex.id, today);
  if (transfer) parent.append(element('p', transferText(ex, transfer), 'transfer'));
}

function renderPhase(today) {
  const plan = loadPlan();
  const phase = phaseProgress(plan, today);
  if (!phase) {
    view.append(element('p', '計画未着 ・ 暫定メニュー', 'k'));
    return;
  }
  const section = element('section', '', 'phase-plan');
  const { currentWeek, totalWeeks, status, periodLabel } = phase;
  const rail = element('div', '', 'rail');
  for (let i = 1; i <= Math.min(totalWeeks, 52); i++) {
    rail.append(element('i', '', i === currentWeek && status === 'active' ? 'now' : i <= currentWeek ? 'past' : ''));
  }
  section.append(element('small', periodLabel + '　' + (planStatus(status) ?? currentWeek + ' / ' + totalWeeks + ' 週')),
    element('h2', plan.phase.goal), rail, element('p', plan.phase.stages?.join('　') ?? ''));
  view.append(section);
}

function renderRecords() {
  const today = localDate(new Date());
  const heading = element('div', '', 'rhead');
  heading.append(element('h1', '進捗', 'h1'));
  if (recordsView === 'day') heading.append(action('＋ 過去の日', pastDay, 'pill add'));
  view.append(heading);
  renderPhase(today);

  const segments = element('div', '', 'seg');
  const pill = element('i', '', 'knob');
  pill.setAttribute('aria-hidden', 'true');
  segments.append(pill);
  slidePill('records', pill, ['day', 'exercise', 'analysis'].indexOf(recordsView));
  for (const [kind, label] of [['day', '履歴'], ['exercise', '種目別'], ['analysis', '分析']]) {
    const button = action(label, () => {
      try {
        localStorage.setItem('kintore:recordsView', JSON.stringify(kind));
      } catch {
        toast('保存できませんでした。もう一度押してください');
        return;
      }
      recordsView = kind;
      view.scrollTop = 0;
      render();
    }, kind === recordsView ? 'on' : '');
    button.dataset.view = kind;
    button.setAttribute('aria-pressed', String(kind === recordsView));
    segments.append(button);
  }
  view.append(segments);
  const dates = [...new Set([
    ...state.sessions.filter(session => session.sets.length).map(session => session.date),
    ...state.skips.map(skip => skip.date), ...state.body.map(entry => entry.date)
  ])].sort((a, b) => b.localeCompare(a));
  const seen = new Set(state.sessions.flatMap(session => session.sets.map(set => set.exerciseId)));
  const exercises = state.exercises.filter(ex => seen.has(ex.id));
  if (recordsView === 'day' && dates.length) return renderHistory(dates, exercises);
  if (recordsView === 'exercise') {
    renderTrend(exercises);
    weeklyGauges(today);
    return;
  }
  weeklyGauges(today);
  if (!exercises.length && !state.body.length) {
    const empty = element('div', '', 'empty');
    empty.append(emptyIllustration(), element('b', 'まだ記録がありません'));
    view.append(empty);
    if (dates.length) renderCalendar(today, dates);
    return;
  }

  function stat(parent, title, amount, unit = '', className = 'num', columnClass = '') {
    const column = element('div', '', columnClass);
    const number = element('p');
    number.append(element('span', String(amount), className));
    if (unit) number.append(element('small', unit));
    column.append(element('small', title), number);
    parent.append(column);
  }

  if (exercises.length) view.append(weeklyReport(today));
  renderCalendar(today, dates);
  for (const ex of exercises) {
    const entries = setHistory(state, ex.id);
    const latest = entries.at(-1);
    const sets = state.sessions.filter(session => session.date === latest.date)
      .flatMap(session => session.sets.filter(set => set.exerciseId === ex.id));
    const card = action('', () => go('detail', { id: ex.id, from: 'records' }), 'xc');
    card.dataset.exerciseId = ex.id;
    const header = element('div', '', 'xh');
    header.append(partBadge(ex.part), element('b', ex.name), element('span', '›', 'chev'));
    const stats = element('div', '', 'xs');
    if (ex.type === 'weight') stat(stats, '負荷', latest.load, 'kg');
    else stat(stats, '負荷', ex.type === 'band' ? loadText(ex, sets[0]) : '自重', '', 'jp');
    stat(stats, '1セット目', latest.value, ex.type === 'time' ? '秒' : '回');
    stat(stats, '次のライン', line(state, ex.id, today).value ?? '—', '', 'num', 'ln2');

    const upPoints = loadUpPoints(state, ex.id);
    const previous = element('p', '前回 ', 'xp');
    appendSetHistory(previous, ex, sets);
    const days = (Date.parse(today) - Date.parse(latest.date)) / 86400000;
    previous.append(document.createTextNode(' ・ ' +
      (days === 0 ? '今日' : days === 1 ? '昨日' : days + '日前')));
    const clears = clearCount(state, ex.id);
    if (clears) previous.append(document.createTextNode(' ・ 突破 ' + clears + '回'));
    const delta = recordDelta(entries);
    if (delta !== null && delta !== 0) {
      previous.append(element('em', (delta > 0 ? '+' : '−') + Math.abs(delta) +
        (ex.type === 'time' ? '秒' : '回')));
    }
    if (upPoints.some(point => point.date === latest.date)) {
      previous.append(document.createTextNode(' ・ 負荷アップ'));
    }
    card.append(header, stats, recordSpark(entries, upPoints), previous);
    appendProgress(card, ex, today);
    view.append(card);
  }

  if (state.body.length) {
    const entries = [...state.body].sort((a, b) => a.date.localeCompare(b.date));
    const average = bodyAvg7(state.body, today, 'kg');
    const card = action('', () => go('detail', { id: 'body', from: 'records' }), 'xc');
    card.dataset.exerciseId = 'body';
    const header = element('div', '', 'xh');
    header.style.gridTemplateColumns = '1fr 14px';
    header.append(element('b', '体重'), element('span', '›', 'chev'));
    const stats = element('div', '', 'xs');
    stats.style.gridTemplateColumns = '1fr 1fr';
    stat(stats, '最新', entries.at(-1).kg.toFixed(1), 'kg');
    stat(stats, '7日平均', average === null ? '—' : average.toFixed(1));
    card.append(header, stats, recordSpark(entries.map(entry => ({
      date: entry.date, value: entry.kg
    }))));
    view.append(card);
  }

  const section = element('div', '', 'sec');
  section.append(element('p', '12週間', 'k'));
  section.append(rhythmGraph(today, weeklyTarget()));
  view.append(section);
}

function renderDetail() {
  const today = localDate(new Date());
  const body = screen.id === 'body';
  const ex = state.exercises.find(ex => ex.id === screen.id);
  const previous = action(screen.from === 'today' ? '‹ 今日' : screen.from === 'coach' ? '‹ コーチ' : '‹ 進捗', back, 'back');
  const daily = screen.from === 'today' && !body
    ? (training?.date === today && training.daily || dailyMenu(today)) : null;
  const item = daily?.exercises.find(move => move.exerciseId === screen.id);
  const move = item ? currentMove(item) : ex;
  view.append(body ? previous : withFormButton(previous, move, 'フォーム'), element('h1', body ? '体重' : ex.name, 'exname'));
  if (item && (move.focus?.trim() || move.cue)) {
    const tips = element('div', '', 'move-tips');
    if (move.focus?.trim()) tips.append(element('b', move.focus));
    if (move.cue) tips.append(element('p', move.cue));
    view.append(tips);
  }
  const entries = body
    ? [...state.body].sort((a, b) => a.date.localeCompare(b.date))
    : setHistory(state, ex.id);
  if (entries.length) {
    view.append(growthChart(entries, ex, today));
  } else {
    view.append(element('p', '記録が増えると、ここに階段ができる', 'stairs k'));
  }

  const stats = element('div', '', 'stat');
  function stat(title, amount, suffix = '') {
    const item = element('div');
    item.append(element('p', title, 'k'), element('span', String(amount), 'num'));
    if (suffix) item.append(element('span', suffix, 'k'));
    stats.append(item);
  }
  if (body) {
    const latest = entries.at(-1);
    const average = bodyAvg7(state.body, today, 'kg');
    const date = new Date(today + 'T12:00:00');
    date.setDate(date.getDate() - 28);
    const previous = bodyAvg7(state.body, localDate(date), 'kg');
    const diff = average === null || previous === null ? null : average - previous;
    stat('最新', latest ? latest.kg.toFixed(1) : '—');
    stat('7日平均', average === null ? '—' : average.toFixed(1));
    stat('4週間前との差', diff === null ? '—' : (diff > 0 ? '+' : '') + diff.toFixed(1));
  } else {
    const latest = entries.at(-1);
    const sets = state.sessions.flatMap(session => session.sets)
      .filter(set => set.exerciseId === ex.id && load(state, ex, set) === latest?.load);
    stat('自己ベスト', sets.length ? Math.max(...sets.map(set => value(ex, set))) : '—',
      ex.type === 'time' ? ' 秒' : ' 回');
    stat('前回', latest?.value ?? '—');
    stat('ライン', line(state, ex.id, today).value ?? '—');
  }
  view.append(stats);
  if (body) {
    const list = element('div', '', 'hist');
    for (const entry of [...entries].reverse()) {
      const row = action('', () => editBody(entry), 'bl');
      row.dataset.date = entry.date;
      const number = element('span', entry.kg.toFixed(1), 'num');
      number.append(element('small', ' kg', 'k'));
      row.append(element('span', dayLabel(entry.date), 'd'), number, element('span', '›', 'chev'));
      list.append(row);
    }
    view.append(list);
  } else {
    const hist = element('div', '', 'hist');
    const dates = [...new Set(state.sessions.filter(session =>
      session.sets.some(set => set.exerciseId === ex.id)).map(session => session.date))]
      .sort((a, b) => b.localeCompare(a));
    for (const date of dates) {
      const sets = state.sessions.filter(session => session.date === date)
        .flatMap(session => session.sets.filter(set => set.exerciseId === ex.id));
      const row = action('', () => exerciseDay(ex, date), 'r');
      row.dataset.date = date;
      const numbers = element('span', '', 'v');
      appendSetHistory(numbers, ex, sets,
        firstSetResult(state, ex.id, date, sets[0]).kind === 'clear');
      numbers.append(element('small', sets.length + 'セット'));
      row.append(element('span', dayLabel(date), 'd'), numbers);
      hist.append(row);
    }
    view.append(hist);
  }
}

function dayLabel(date) {
  const day = new Date(date + 'T12:00:00');
  return (day.getMonth() + 1) + '月' + day.getDate() + '日 ' + '日月火水木金土'[day.getDay()];
}

function exerciseDay(ex, date) {
  const title = dayLabel(date) + ' ' + ex.name;
  const { sheet, content } = homeSheet(title);
  let undoTimeout;
  sheet.addEventListener('close', () => {
    clearTimeout(undoTimeout);
    stopCounter();
  }, { once: true });

  function draw(notice) {
    clearTimeout(undoTimeout);
    stopCounter();
    sheet.setAttribute('aria-label', title);
    sheet.querySelector('h2').textContent = title;
    content.replaceChildren();
    if (notice) {
      const row = element('div', '', 'restore');
      row.append(element('span', notice.message),
        action('元に戻す', notice.undo, 'pill'));
      content.append(row);
      undoTimeout = setTimeout(() => row.remove(), 4000);
    }
    const sets = state.sessions.filter(session => session.date === date)
      .flatMap(session => session.sets.filter(set => set.exerciseId === ex.id)
        .map(set => ({ session, set })));
    sets.forEach(({ session, set }, index) => {
      const row = action('', () => {
        clearTimeout(undoTimeout);
        editSet(session, set, index, { sheet, content, back: draw });
      }, 'row');
      const number = setValue(ex, set);
      if (ex.type === 'time') number.append(element('small', '秒'));
      number.append(document.createTextNode(' ›'));
      row.append(element('span', (index + 1) + 'セット目'), number);
      content.append(row);
    });
  }

  draw();
}

function growthChart(entries, ex, today) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', ex ? '0 0 316 175' : '0 0 316 190');
  svg.setAttribute('class', ex ? 'stairs chart' : 'stairs');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', ex ? ex.name + ' 日ごとの記録' : '体重と7日平均');
  function add(tag, attrs, text) {
    const node = document.createElementNS(svg.namespaceURI, tag);
    for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, String(val));
    if (text !== undefined) node.textContent = text;
    svg.append(node);
    return node;
  }
  const body = !ex;
  const points = entries.map(entry => ({
    ...entry, value: body ? entry.kg : entry.value
  }));
  const averages = body ? points.map(point => ({
    date: point.date, value: bodyAvg7(state.body, point.date, 'kg')
  })) : [];
  const values = body ? [...points, ...averages].map(point => point.value) :
    points.flatMap(point => [point.value, ...point.others]);
  const min = body ? Math.floor(Math.min(...values) - 1) : Math.min(...values);
  const max = body ? Math.ceil(Math.max(...values) + 1) : Math.max(...values);
  const left = body ? 0 : Math.max(32, String(max).length * 8 + 8, String(min).length * 8 + 8);
  const dateNumber = date => new Date(date + 'T12:00:00').getTime();
  const first = dateNumber(points[0].date);
  const last = dateNumber(points.at(-1).date);
  const x = point => first === last ? (body ? 158 : 172) :
    left + (dateNumber(point.date) - first) / (last - first) * (body ? 316 : 312 - left);
  const y = point => min === max ? (body ? 95 : 87) :
    (body ? 160 : 136) - (point.value - min) / (max - min) * (body ? 130 : 98);
  for (const height of body ? [30, 95, 160] : [38, 136]) {
    add('line', { x1: body ? 0 : left - 6, y1: height, x2: 316, y2: height, stroke: 'var(--hair)' });
  }
  if (body) {
    for (const point of points) {
      add('circle', { cx: x(point), cy: y(point), r: 4, fill: 'var(--mute-ai)' });
    }
    if (averages.length > 1) {
      add('polyline', { points: averages.map(point => x(point) + ',' + y(point)).join(' '),
        fill: 'none', stroke: 'var(--ai)', 'stroke-width': 3 });
    }
  } else {
    if (min === max) add('text', { x: 0, y: 91 }, max);
    else {
      add('text', { x: 0, y: 42 }, max);
      add('text', { x: 0, y: 140 }, min);
    }
    for (const point of points) {
      for (const amount of point.others) {
        add('circle', { class: 'other', cx: x(point), cy: y({ value: amount }),
          r: 3, fill: '#B5BECC' });
      }
    }
    const currentLoad = points.at(-1).load;
    let start = 0;
    while (start < points.length) {
      let end = start;
      while (end + 1 < points.length && points[end + 1].load === points[start].load) end++;
      const current = points[start].load === currentLoad;
      const color = current ? 'var(--shu)' : 'var(--ai)';
      if (end > start) {
        let path = 'M' + x(points[start]) + ' ' + y(points[start]);
        for (let i = start + 1; i <= end; i++) {
          path += ' L' + x(points[i]) + ' ' + y(points[i]);
        }
        add('path', { d: path, class: current ? 'now' : 'old', fill: 'none',
          stroke: color, 'stroke-width': 2.5 });
      }
      for (let i = start; i <= end; i++) {
        add('circle', { class: 'first', cx: x(points[i]), cy: y(points[i]), r: 4, fill: color });
      }
      if (start > 0) {
        const name = ex.type === 'band'
          ? state.bands.find(band => band.order === points[start].load)?.name ?? 'なし'
          : ex.type === 'weight' ? points[start].load + 'kg' : ex.name;
        const label = add('text', { x: x(points[start]), y: Math.min(155, y(points[start]) + 18),
          'text-anchor': x(points[start]) > 250 ? 'end' : 'start' }, name + 'へ');
        label.style.fontFamily = 'var(--ja)';
        label.style.fontWeight = '700';
        label.style.fill = 'var(--shu)';
      }
      start = end + 1;
    }
  }
  for (const [point, position, anchor] of [
    [points[0], body ? 0 : 22, 'start'], [points.at(-1), 316, 'end']
  ]) {
    if (points.length === 1 && anchor === 'end') continue;
    add('text', { x: position, y: body ? 182 : 172, 'font-size': 12, fill: 'var(--mute)',
      'font-family': 'Barlow Condensed', 'text-anchor': anchor },
    point.date.replaceAll('-', '/'));
  }
  return svg;
}

function shortDate(date) {
  return date.split('-').slice(1).map(Number).join('/');
}

function pastDay() {
  const { sheet, content } = homeSheet('＋ 過去の日を記録');
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const label = element('label', '', 'stack');
  const input = element('input');
  input.type = 'date';
  input.max = localDate(yesterday);
  input.value = input.max;
  label.append(element('span', '日付'), input);
  const decide = action('決定', () => {
    if (!input.value || input.value > input.max) return;
    recordDay(input.value, { sheet, content });
  }, 'go sm');
  input.addEventListener('input', () => {
    decide.disabled = !input.value || input.value > input.max;
  });
  content.append(label, decide);
}

function recordDay(date, context) {
  const title = dayLabel(date);
  const { sheet, content } = context ?? homeSheet(title);
  let undoTimeout;
  sheet.addEventListener('close', () => {
    clearTimeout(undoTimeout);
    stopCounter();
  }, { once: true });

  function edit(session, set, index) {
    clearTimeout(undoTimeout);
    editSet(session, set, index, { sheet, content, back: draw });
  }

  function add(ex) {
    let session = state.sessions.find(session => session.date === date);
    const previous = session?.sets.filter(set => set.exerciseId === ex.id).at(-1);
    const set = { ...(previous ?? prefill(state, ex.id, date)[0]) };
    const created = !session;
    if (!session) {
      session = { id: uid('s'), date, light: false, note: '', sets: [] };
      state.sessions.push(session);
    }
    session.sets.push(set);
    if (!save()) {
      session.sets.pop();
      if (created) state.sessions.splice(state.sessions.indexOf(session), 1);
      return;
    }
    render();
    edit(session, set, session.sets.filter(item => item.exerciseId === ex.id).length - 1);
  }

  function draw(notice) {
    clearTimeout(undoTimeout);
    stopCounter();
    sheet.setAttribute('aria-label', title);
    sheet.querySelector('h2').textContent = title;
    content.replaceChildren();
    if (notice) {
      const row = element('div', '', 'restore');
      row.append(element('span', notice.message), action('元に戻す', notice.undo, 'pill'));
      content.append(row);
      undoTimeout = setTimeout(() => row.remove(), 4000);
    }
    const sessions = state.sessions.filter(session => session.date === date);
    const ids = [...new Set(sessions.flatMap(session => session.sets.map(set => set.exerciseId)))];
    if (!ids.length) content.append(element('p', 'トレーニングの記録なし', 'dim'));
    const today = localDate(new Date());
    const reusable = ids.filter(id => state.exercises.some(ex => ex.id === id && !ex.archived));
    if (date < today && reusable.length && training?.date !== today) {
      const setCounts = Object.fromEntries(reusable.map(id => [id, sessions.reduce((n, session) =>
        n + session.sets.filter(set => set.exerciseId === id).length, 0)]));
      const reuse = element('div', '', 'reuse-plan');
      reuse.append(action('今日のメニューに使う', () => {
        if (!saveMenu({ kind: 'custom', exerciseIds: reusable, setCounts, sourceDate: date, copiedOn: today })) return;
        window.addEventListener('popstate', returnHome, { once: true });
        sheet.close();
      }, 'pill'), action('メニュー保存', () => {
        window.addEventListener('popstate', () => bookmarkWorkout(sessions), { once: true });
        sheet.close();
      }, 'pill bookmark'));
      content.append(reuse);
    }
    for (const id of ids) {
      const ex = state.exercises.find(ex => ex.id === id);
      const group = element('div', '', 'stack');
      group.append(element('h3', ex.name));
      const sets = sessions.flatMap(session => session.sets
        .filter(set => set.exerciseId === id).map(set => ({ session, set })));
      sets.forEach(({ session, set }, index) => {
        const row = action('', () => edit(session, set, index), 'row');
        const number = setValue(ex, set);
        if (ex.type === 'time') number.append(element('small', '秒'));
        number.append(document.createTextNode(' ›'));
        row.append(element('span', (index + 1) + 'セット目'), number);
        group.append(row);
      });
      group.append(action('＋ セット', () => add(ex), 'pill'));
      content.append(group);
    }
    content.append(action('＋ 種目を足す', () => {
      clearTimeout(undoTimeout);
      content.replaceChildren();
      sheet.setAttribute('aria-label', '種目を足す');
      sheet.querySelector('h2').textContent = '種目を足す';
      const available = state.exercises.filter(ex => !ex.archived);
      if (!available.length) {
        content.append(action('一覧から種目を登録', () => {
            window.addEventListener('popstate', () => showLibrary(false, { onAdded() {
              window.addEventListener('popstate', () => recordDay(date), { once: true });
            } }), { once: true });
            sheet.close();
          }, 'go sm'));
      }
      for (const ex of available) {
        const row = action('', () => add(ex), 'row');
        row.append(element('span', ex.name), element('small', '›'));
        content.append(row);
      }
    }, 'pill'));
    const skip = state.skips.find(skip => skip.date === date);
    const body = state.body.find(entry => entry.date === date);
    function openEditor(editor) {
      window.addEventListener('popstate', () => editor(date), { once: true });
      sheet.close();
    }
    content.append(
      action(body ? '体重 ' + body.kg.toFixed(1) + 'kg　›' : '＋ 体重を記録', () => openEditor(recordBody), 'row'),
      action(skip ? '休み（' + skip.reason + '）　›' : '＋ 休みを記録', () => openEditor(recordRest), 'row'));
    if (!sessions.length) return;
    const label = element('label', '', 'stack');
    const note = element('textarea');
    note.value = sessions[0]?.note ?? '';
    note.addEventListener('input', () => {
      clearTimeout(undoTimeout);
      content.querySelector('.restore')?.remove();
      const previous = sessions[0].note;
      sessions[0].note = note.value;
      if (!save()) {
        sessions[0].note = previous;
        return;
      }
      render();
    });
    label.append(element('span', 'メモ'), note);
    content.append(label, action('この日の筋トレを削除', async () => {
      clearTimeout(undoTimeout);
      if (!await confirmDialog('この日の筋トレとメモを削除します。体重と休みの記録は残ります。よろしいですか？')) return;
      const previous = state.sessions;
      state.sessions = state.sessions.filter(session => session.date !== date);
      if (!save()) {
        state.sessions = previous;
        return;
      }
      render();
      draw();
    }, 'danger'));
  }

  draw();
}

function editBody(entry) {
  const { sheet, content } = homeSheet(dayLabel(entry.date) + ' 体重');
  let kg = entry.kg;
  const big = element('div', '', 'big');
  big.append(directNumber(kg, 0, 500, true, '体重 kg', next => { kg = next; }),
    element('small', 'kg'));
  content.append(big, action('保存', () => {
    const previous = entry.kg;
    entry.kg = kg;
    if (!save()) {
      entry.kg = previous;
      return;
    }
    render();
    sheet.close();
  }, 'go sm'), removeDailyEntry('body', entry, sheet));
}

function removeDailyEntry(key, entry, sheet) {
  const name = key === 'body' ? '体重' : '休み';
  return action('この日の' + name + 'を消す', () => {
    const list = state[key];
    const position = list.indexOf(entry);
    if (position < 0) return;
    list.splice(position, 1);
    if (!save()) {
      list.splice(position, 0, entry);
      return;
    }
    render();
    sheet.close();
    function undo() {
      if (list !== state[key] || list.some(item => item.date === entry.date)) {
        toast('記録が更新されたため元に戻せませんでした');
        return;
      }
      list.splice(position, 0, entry);
      if (!save()) {
        list.splice(position, 1);
        toast('復元できませんでした', undo);
        return;
      }
      render();
    }
    toast('この日の' + name + 'を消しました', undo);
  }, 'danger');
}

function saveDailyEntry(key, entry) {
  const previous = state[key];
  const index = previous.findIndex(item => item.date === entry.date);
  state[key] = [...previous];
  if (index === -1) state[key].push(entry);
  else state[key][index] = { ...previous[index], ...entry };
  if (save()) return true;
  state[key] = previous;
  return false;
}

function recordRest(date = localDate(new Date())) {
  const { sheet, content } = homeSheet(date === localDate(new Date()) ? '今日は休む' : dayLabel(date) + 'の休み');
  const skip = state.skips.find(item => item.date === date);
  for (const reason of ['風邪', '疲れ', '予定', 'その他']) {
    const button = action(reason, () => {
      if (!saveDailyEntry('skips', { date, reason })) return;
      sheet.close();
      toast('休みを記録しました');
      render();
    }, 'rest-reason');
    button.setAttribute('aria-pressed', String(skip?.reason === reason));
    content.append(button);
  }
  if (skip) content.append(removeDailyEntry('skips', skip, sheet));
}

function recordBody(date = localDate(new Date())) {
  const entries = state.body.filter(entry => entry.date <= date).sort((a, b) => b.date.localeCompare(a.date));
  const latest = entries[0];
  const lastWaist = entries.find(entry => entry.waist !== null);
  const existing = latest?.date === date ? latest : null;
  let kg = existing?.kg ?? (latest ? Math.round(latest.kg * 10) / 10 : '');
  let waist = existing?.waist ?? (lastWaist ? Math.round(lastWaist.waist * 10) / 10 : '');
  let none = !existing || existing.waist === null;
  const { sheet, content } = homeSheet(date === localDate(new Date()) ? '体重を記録' : dayLabel(date) + 'の体重');

  function valid(number) {
    return Number.isFinite(Number(number)) && Number(number) > 0 && Number(number) <= 500;
  }

  const saveButton = action('保存', () => {
    if (!valid(kg) || (!none && !valid(waist))) return;
    if (!saveDailyEntry('body', { date, kg: Number(kg), waist: none ? null : Number(waist) })) return;
    sheet.close();
    render();
  }, 'go');

  function updateSave() {
    saveButton.disabled = !valid(kg) || (!none && !valid(waist));
  }

  function decimalField(title, amount, onInput) {
    const label = element('label', '', 'stack');
    const input = element('input');
    input.inputMode = 'decimal';
    input.value = String(amount);
    input.addEventListener('input', () => {
      onInput(input.value);
      updateSave();
    });
    label.append(element('span', title), input);
    return label;
  }

  function draw() {
    content.replaceChildren();
    content.append(latest
      ? stepper('体重', Number(kg), 0, 500, 0.1, (next, direct) => {
        kg = Math.round(next * 10) / 10;
        if (direct) updateSave();
        else draw();
      }, 'kg')
      : decimalField('体重 kg', kg, next => { kg = next; }));
    const toggle = action(none ? '＋ ウエストも記録する' : 'ウエストは記録しない', () => {
      none = !none;
      draw();
    }, `chip${none ? ' on' : ''}`);
    toggle.setAttribute('aria-expanded', String(!none));

    if (!none) {
      content.append(lastWaist
        ? stepper('ウエスト', Number(waist), 0, Infinity, 0.5, next => {
          waist = Math.round(next * 10) / 10;
          draw();
        }, 'cm')
        : decimalField('ウエスト cm', waist, next => { waist = next; }));
    }
    content.append(toggle, saveButton);
    if (existing) content.append(removeDailyEntry('body', existing, sheet));
    updateSave();
  }

  draw();
}

const parts = ['胸', '背中', '脚', '肩', '腕', '体幹', '全身'];
const exerciseTypes = [
  ['reps', '自重'],
  ['band', 'バンド'],
  ['time', '時間'],
  ['weight', '重り']
];

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function action(text, onClick, className = '') {
  const button = element('button', text, className);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function renderExercises() {
  view.append(action(screen.from === 'today' ? '‹ 今日' : '‹ 設定', back, 'back'));
  const head = element('div', '', 'rhead');
  head.append(element('h1', '種目', 'h1'), action('一覧から追加', () => showLibrary(false), 'pill'));
  view.append(head);
  const today = localDate(new Date());
  const active = training?.date === today;
  const exclusions = exerciseExclusions(state, today);
  const { avoidParts } = exclusions;
  if (avoidParts.length) view.append(element('p', avoidParts.join('・') + 'を除外しています。', 'why'));
  const added = new Set(active ? training.entries.map(item => item.id) : []);
  const chosen = new Set();
  const toggles = new Map();
  const start = action('', () => {
    const ids = [...chosen];
    if (!ids.length) return;
    if (active) {
      training.index = training.entries.length;
      training.entries.push(...ids.map(id => trainingEntry(id)));
      go('train');
    } else {
      if (!saveMenu({ kind: 'custom', exerciseIds: ids })) return;
      startWorkout();
    }
  }, 'go sm');
  const create = action('＋ 新しい種目', () => editExercise(), 'go sm');
  const chosenList = element('div', '', 'chosen-list');
  function update() {
    const ids = [...chosen];
    for (const [id, toggle] of toggles) {
      const index = ids.indexOf(id);
      toggle.setAttribute('aria-pressed', String(index >= 0));
      toggle.textContent = added.has(id) ? '✓' : index < 0 ? '+' : String(index + 1);
    }
    dock.replaceChildren();
    if (!ids.length) {
      dock.append(create);
      return;
    }
    chosenList.replaceChildren();
    for (const id of ids) {
      const ex = state.exercises.find(item => item.id === id);
      const chip = action(ex.name + ' ×', () => { chosen.delete(id); update(); }, 'pill');
      chip.setAttribute('aria-label', ex.name + 'を選択から外す');
      chosenList.append(chip);
    }
    start.textContent = ids.length + (active ? '種目を追加' : '種目で始める');
    dock.append(chosenList, start);
    chosenList.scrollLeft = chosenList.scrollWidth;
  }
  const templates = element('div', '', 'saved-routines');
  for (const template of state.templates) {
    const ids = menuExercises(state, { kind: 'template', templateId: template.id }, today);
    const card = element('div', '', 'saved-routine');
    const edit = action('', () => editTemplate(template), 'ex');
    edit.append(element('b', template.name), element('small',
      ids.map(id => state.exercises.find(ex => ex.id === id).name).join(' ・ ')));
    card.append(edit);
    if (!active && ids.some(id => availableExercise(state.exercises.find(ex => ex.id === id), exclusions))) {
      const play = action('▶', () => {
        if (saveMenu({ kind: 'template', templateId: template.id })) startWorkout();
      }, 'pill');
      play.setAttribute('aria-label', template.name + 'で始める');
      card.append(play);
    }
    templates.append(card);
  }
  if (templates.children.length) view.append(templates);
  const groups = [];
  const exercises = state.exercises.filter(ex => !ex.archived);
  if (exercises.length >= 6) {
    const box = element('div', '', 'record-tools exercise-search');
    const query = element('input');
    query.type = 'search';
    query.placeholder = '種目・部位で検索';
    query.setAttribute('aria-label', query.placeholder);
    const empty = element('p', '該当する種目がありません', 'record-tip');
    empty.hidden = true;
    query.oninput = () => {
      const key = searchKey(query.value);
      for (const group of groups) {
        for (const row of group.querySelectorAll('.build-row')) {
          row.hidden = !row.dataset.key.includes(key);
        }
        group.hidden = !group.querySelector('.build-row:not([hidden])');
      }
      empty.hidden = groups.some(group => !group.hidden);
    };
    box.append(query);
    view.append(box, empty);
  }
  for (const part of parts) {
    const items = exercises.filter(ex => ex.part === part);
    if (!items.length) continue;
    const group = element('section', '', 'build-group');
    group.append(element('h2', part, 'group'));
    for (const ex of items) {
      const row = element('div', '', 'build-row');
      const type = exerciseTypes.find(([type]) => type === ex.type)[1];
      row.dataset.key = searchKey(ex.name + part + type);
      const button = action('', () => editExercise(ex), 'ex');
      button.dataset.exerciseId = ex.id;
      const name = element('span', ex.name);
      name.append(element('small', type));
      button.append(partBadge(part), name);
      const toggle = action('', () => {
        if (chosen.has(ex.id)) chosen.delete(ex.id);
        else chosen.add(ex.id);
        update();
      }, 'pill pick-move');
      toggle.setAttribute('aria-label', ex.name + (added.has(ex.id) ? 'は追加済み' : 'を選択'));
      toggle.disabled = added.has(ex.id) || !availableExercise(ex, exclusions);
      toggles.set(ex.id, toggle);
      row.append(button);
      const demo = formButton(ex);
      if (demo) row.append(demo);
      row.append(toggle);
      group.append(row);
    }
    groups.push(group);
    view.append(group);
  }
  view.append(action('＋ テンプレート', () => editTemplate(), 'pill new-template'));
  const deleted = state.exercises.filter(ex => ex.archived);
  if (deleted.length) {
    view.append(element('h2', '削除した種目', 'group'));
    for (const ex of deleted) {
      const row = element('div', '', 'restore');
      row.dataset.exerciseId = ex.id;
      row.append(element('span', ex.name), action('元に戻す', () => {
        ex.archived = false;
        save();
        render();
      }, 'pill'));
      view.append(row);
    }
  }
  update();
}

function settingsSection(title) {
  const section = element('section', '', 'settings-section stack');
  section.append(element('h2', title));
  view.append(section);
  return section;
}

function settingsEditor(title) {
  dock.className = 'press';
  dock.replaceChildren(action('キャンセル', back));
  view.replaceChildren(element('h1', title));
  const form = element('form', '', 'settings-section stack');
  form.addEventListener('submit', event => event.preventDefault());
  view.append(form);
  return form;
}

function textField(parent, title, value, onInput) {
  const label = element('label', '', 'stack');
  const input = element('input');
  input.type = 'text';
  input.value = value;
  input.addEventListener('input', () => onInput(input.value));
  label.append(element('span', title), input);
  parent.append(label);
  return input;
}

function choices(parent, title, options, selected, onSelect) {
  const group = element('fieldset', '', 'stack');
  const buttons = element('div', '', options === preferences ? 'chips preference-options' : 'chips');
  group.append(element('legend', title), buttons);
  for (const [value, text] of options) {
    const button = action(text, () => onSelect(value),
      `chip${value === selected ? ' on' : ''}`);
    button.setAttribute('aria-pressed', String(value === selected));
    buttons.append(button);
  }
  parent.append(group);
}

function directNumber(amount, min, max, decimal, label, onChange) {
  const button = action(String(amount), () => {
    const input = element('input');
    input.inputMode = decimal ? 'decimal' : 'numeric';
    input.setAttribute('aria-label', label);
    input.value = button.firstChild.textContent;
    const previous = input.value;
    let finished = false;
    function finish(cancel = false) {
      if (finished) return;
      finished = true;
      const parsed = Number(input.value);
      const valid = input.value.trim() !== '' && Number.isFinite(parsed);
      const number = cancel || !valid ? Number(previous) :
        Math.round(Math.max(min, Math.min(max, parsed)) * (decimal ? 10 : 1)) / (decimal ? 10 : 1);
      button.firstChild.textContent = String(number);
      input.replaceWith(button);
      if (!cancel && valid) onChange(number, true);
    }
    input.addEventListener('blur', () => finish());
    input.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(event.key === 'Escape');
        button.focus();
      }
    });
    button.replaceWith(input);
    input.focus();
    input.select();
  }, 'num val');
  button.setAttribute('aria-label', label);
  return button;
}

function stepper(title, value, min, max, step, onChange, unit = '') {
  const group = element('div', '', 'stack');
  const row = element('div', '', 'stepper');
  const minus = action('−', () => onChange(Math.max(min, value - step)), 'pm');
  const plus = action('＋', () => onChange(Math.min(max, value + step)), 'pm');
  minus.disabled = value <= min;
  plus.disabled = value >= max;
  minus.setAttribute('aria-label', `${title}を減らす`);
  plus.setAttribute('aria-label', `${title}を増やす`);
  const output = unit === 'kg'
    ? directNumber(value, min, Math.min(max, 500), true, title, (next, direct) => {
      value = next;
      minus.disabled = value <= min;
      plus.disabled = value >= max;
      onChange(next, direct);
    })
    : element('output', String(value), 'num val');
  output.setAttribute('aria-label', title);
  if (unit) output.append(element('small', unit));
  row.append(minus, output, plus);
  group.append(element('span', title), row);
  return group;
}

function moveItem(items, index, offset) {
  [items[index], items[index + offset]] = [items[index + offset], items[index]];
}

function installGuide() {
  const { sheet, content } = homeSheet('ホーム画面に追加');
  sheet.classList.add('install-guide');
  const icon = element('img');
  icon.src = './icon-192.png';
  icon.alt = '';
  const intro = element('div', '', 'install-intro');
  intro.append(icon, element('b', '筋トレ記録'));
  content.append(intro);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const steps = ios ?
    ['Safariでこのページを開く', '共有メニューから「ホーム画面に追加」を選ぶ', '右上の「追加」をタップ'] :
    /Android/.test(navigator.userAgent) ?
      ['Chromeでこのページを開く', '右上の「︙」から「ホーム画面に追加」を選ぶ', '「インストール」か「追加」をタップ'] :
      ['ChromeまたはEdgeでこのページを開く', 'アドレスバーのインストールアイコン、またはブラウザのメニューからアプリをインストール'];
  function manual() {
    const list = element('ol');
    for (const step of steps) list.append(element('li', step));
    content.append(list, element('small', 'ブラウザや端末によって、項目名や追加方法が変わります。'));
  }
  if (!installEvent) return manual();
  const button = action('インストール', async () => {
    const event = installEvent;
    installEvent = null;
    button.remove();
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === 'accepted') {
        if (sheet.open) sheet.close();
        return;
      }
    } catch { /* A browser may have consumed the prompt already. */ }
    if (sheet.open) manual();
  }, 'go');
  content.append(button);
}

function renderSettings() {
  dock.replaceChildren();
  view.replaceChildren(element('h1', '設定'));

  view.append(action('種目・テンプレート管理', () => go('exercises'), 'manage'));
  const section = settingsSection('コーチ設定');
  const coach = state.settings.coach ?? {};
  function update(change) {
    const previous = state.settings.coach;
    state.settings.coach = { ...coach, ...change };
    if (!save()) state.settings.coach = previous;
    render();
  }
  section.append(stepper('週の日数', coach.daysPerWeek ?? 3, 1, 7, 1, daysPerWeek => update({ daysPerWeek }), '日'),
    stepper('1回の分数', coach.minutes ?? 30, 1, 1440, 5, minutes => update({ minutes }), '分'),
    element('h3', '優先部位'), partOptions(coach.priorityParts ?? [], priorityParts => update({ priorityParts })));
  const today = localDate(new Date());
  const { avoidParts, jointExercises } = exerciseExclusions(state, today);
  section.append(element('p', '除外中の部位　' + (avoidParts.join('・') || 'なし')));
  if (avoidParts.length) section.append(action('除外を解除', () => {
    if (saveReport(lastReport(today), { discomfort: [] })) render();
  }));

  const avoided = state.exercises.filter(ex => !ex.archived && ex.preference === 'avoid');
  if (jointExercises.length || avoided.length) section.append(element('h3', '除外中の種目'));
  for (const id of jointExercises) {
    const ex = state.exercises.find(ex => ex.id === id);
    section.append(action(ex.name + '（関節の違和感）を解除', () => {
      if (saveReport(lastReport(today), { jointExercises: jointExercises.filter(other => other !== id) })) render();
    }));
  }
  for (const ex of avoided) {
    section.append(action(ex.name + '（相性）を解除', () => {
      if (savePreference(ex, undefined)) render();
    }));
  }

  const general = settingsSection('一般');
  const sound = action('BREAK! 効果音', () => {
    try {
      if (!toggleSound()) return toast('この端末では効果音を使えません');
      render();
    } catch { toast('効果音の設定を保存できませんでした'); }
  });
  sound.className = 'sound-switch';
  sound.append(element('span', soundEnabled() ? 'ON' : 'OFF'));
  sound.setAttribute('aria-pressed', String(soundEnabled()));
  if (!installed && !navigator.standalone && !window.matchMedia?.('(display-mode: standalone)').matches) {
    general.append(action('ホーム画面に追加', installGuide, 'install-entry'));
  }
  general.append(sound, action('BREAK! を体験', previewBreak, 'preview-break'));
  general.append(
    stepper('休憩秒数', state.settings.restSec, 30, 300, 15, value => {
      state.settings.restSec = value;
      save();
      render();
    }, '秒')
  );

  const bands = settingsSection('バンド');
  bands.append(action('＋ バンド', () => editBand()));
  // 表示順は配列の並び。order は強度の値なので並べ替えでも削除でも変えない。
  state.bands.forEach((band, index) => {
    const row = element('div', '', 'head');
    const edit = action('', () => editBand(band), 'settings-item');
    edit.append(element('span', band.name, 'name'));
    if (band.note) edit.append(element('span', band.note, 'dim'));
    const controls = element('div', '', 'actions');
    for (const [offset, text] of [[-1, '↑'], [1, '↓']]) {
      const button = action(text, () => {
        const previous = state.bands;
        state.bands = moveBand(previous, index, offset);
        if (!save()) state.bands = previous;
        render();
      });
      button.disabled = index + offset < 0 || index + offset >= state.bands.length;
      button.setAttribute('aria-label', `${band.name}を${offset < 0 ? '上' : '下'}へ`);
      controls.append(button);
    }
    row.append(edit, controls);
    bands.append(row);
  });

  const backup = settingsSection('バックアップ');
  const file = element('input');
  file.type = 'file';
  file.hidden = true;
  file.addEventListener('change', () => importBackupFile(file));
  backup.append(
    action('書き出し', () => {
      const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = element('a');
      link.href = url;
      link.download = `kintore-${localDate(new Date())}.json`;
      backup.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }),
    action('読み込み', () => file.click()),
    file
  );

  renderGithubSettings();

  const consult = settingsSection('AIに相談');
  consult.append(element('p', '直近4週間の記録をコピーしてChatGPTを開きます。送信前に内容を確認できます。', 'dim'));
  consult.append(action('AIに相談', async () => {
    try {
      await navigator.clipboard.writeText(consultText(state, localDate(new Date())));
    } catch {
      toast('コピーできませんでした');
      return;
    }
    toast('コピーしました。ChatGPT に貼り付けて送ってください');
    window.open('https://chatgpt.com/', '_blank');
  }));
}

async function importBackupFile(file) {
  const selected = file.files[0];
  if (!selected) return;
  let imported;
  try {
    imported = parseImport(await selected.text());
  } catch (error) {
    toast(error.message);
    file.value = '';
    return;
  }
  const confirmed = await confirmDialog('今の記録を読み込んだ内容で置き換えます。よろしいですか？');
  file.value = '';
  if (!confirmed) return;
  applyImport(imported);
}

// 読み込みに失敗した起動時の復旧画面。取り込みは通常の復元機能（applyImport）を使う。
function renderRecovery() {
  view.append(
    element('h1', '記録を読み込めませんでした'),
    element('p', '壊れたデータは端末に退避してあります。復旧方法を選んでください。' +
      '選ぶまで、今の記録は上書きされません。', 'lines')
  );
  const file = element('input');
  file.type = 'file';
  file.hidden = true;
  file.addEventListener('change', () => importBackupFile(file));
  const retry = action('退避した原文をもう一度読み込む', async () => {
    const raw = localStorage.getItem('kintore:data:broken') ?? localStorage.getItem('kintore:data');
    let imported;
    try {
      imported = parseImport(raw);
    } catch (error) {
      toast(error.message);
      return;
    }
    if (await confirmDialog('退避した原文の内容で記録を置き換えます。よろしいですか？')) {
      applyImport(imported);
    }
  }, 'go');
  const fromGithub = action('GitHub から復元する', restoreGithub);
  fromGithub.disabled = !configured();
  dock.append(
    retry, fromGithub,
    action('バックアップファイルから読み込む', () => file.click()),
    action('空の状態で始める', async () => {
      if (!await confirmDialog('空の状態で始めます。壊れた原文は端末に退避したままです。よろしいですか？')) return;
      recovering = false;
      loadTraining();
      showScreen({ mode: 'today', depth: 0 });
    }),
    file
  );
}

function renderGithubSettings() {
  const section = settingsSection('GitHub 保存');
  const form = element('form', '', 'stack');
  const draft = { owner: github.owner, repo: github.repo, token: github.token };
  for (const key of ['owner', 'repo', 'token']) {
    const input = textField(form, key, draft[key], value => { draft[key] = value; });
    if (key === 'token') input.type = 'password';
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    clearTimeout(syncTimeout);
    syncVersion++;
    github = {
      owner: draft.owner.trim(),
      repo: draft.repo.trim(),
      token: draft.token.trim(),
      lastSyncAt: github.lastSyncAt,
      dirty: github.dirty
    };
    if (configured()) github.dirty = true;
    saveGithub();
    feedbackCheckedAt = null;
    fetchFeedback();
    render();
    if (configured()) pushData();
  });
  const saveButton = element('button', '保存', 'go');
  saveButton.type = 'submit';
  form.append(saveButton);
  const link = element('a', 'トークンの作り方');
  link.href = 'https://github.com/settings/personal-access-tokens/new';
  link.className = 'settings-item';
  link.style.minHeight = '48px';
  link.style.color = 'var(--shu-ai)';
  const status = element('p', syncStatus(), 'dim');
  status.dataset.syncStatus = '';
  const buttons = element('div', '', 'actions');
  const push = action('今すぐ保存', pushData);
  const restore = action('GitHub から復元', restoreGithub);
  push.disabled = restore.disabled = !configured();
  buttons.append(push, restore);
  const details = element('details', '', 'sync-details');
  details.append(element('summary', configured() ? '連携先を変更' : 'GitHub と連携する'),
    form, link, element('p', 'データ用リポジトリ1つに、Contents の Read and Write 権限を設定します。', 'dim'));
  if (configured()) section.append(status, buttons);
  else section.append(element('p', '記録はこのブラウザに保存されます。GitHub への自動保存は任意です。', 'dim'));
  section.append(details);
}

function editExercise(existing, navigate = true) {
  if (navigate) {
    go('exercise-editor', { id: existing?.id });
    return;
  }
  const draft = existing ? { ...existing } : {
    id: uid('e'),
    name: '',
    type: 'reps',
    part: '胸',
    nextId: null,
    archived: false
  };

  function draw() {
    const form = settingsEditor('種目');
    const saveButton = action('保存', () => {
      draft.name = draft.name.trim();
      if (!draft.name) return;
      if (!existing && screen.addToMenu) {
        const exerciseIds = [...(screen.selected ?? menuExercises(state, menu, localDate(new Date()))), draft.id];
        if (!saveMenu({ kind: 'custom', exerciseIds })) return;
      }
      if (existing) Object.assign(existing, draft);
      else state.exercises.push(draft);
      save();
      back();
    }, 'go');
    saveButton.disabled = !draft.name.trim();
    textField(form, '名前', draft.name, value => {
      draft.name = value;
      saveButton.disabled = !value.trim();
    });
    choices(form, '相性', preferences, draft.preference, preference => {
      if (existing && !savePreference(existing, preference)) return;
      setPreference(draft, preference);
      draw();
    });
    choices(form, 'タイプ', exerciseTypes, draft.type, type => {
      draft.type = type;
      draw();
    });
    choices(form, '部位', parts.map(part => [part, part]), draft.part, part => {
      draft.part = part;
      draw();
    });
    const label = element('label', '', 'stack');
    const select = element('select');
    const none = element('option', 'なし');
    none.value = '';
    select.append(none);
    for (const ex of state.exercises) {
      if (ex.archived || ex.id === draft.id) continue;
      const option = element('option', ex.name);
      option.value = ex.id;
      select.append(option);
    }
    select.value = draft.nextId ?? '';
    select.addEventListener('change', () => {
      draft.nextId = select.value || null;
    });
    label.append(element('span', '次の段階'), select);
    form.append(label);
    if (existing) {
      const controls = element('div', '', 'actions');
      const index = state.exercises.indexOf(existing);
      for (const [offset, text] of [[-1, '↑'], [1, '↓']]) {
        const button = action(text, () => {
          moveItem(state.exercises, index, offset);
          save();
          draw();
        });
        button.disabled = index + offset < 0 || index + offset >= state.exercises.length;
        button.setAttribute('aria-label', `${existing.name}を${offset < 0 ? '上' : '下'}へ`);
        controls.append(button);
      }
      form.append(controls);
    }
    dock.prepend(saveButton);
    if (existing) {
      dock.insertBefore(action('削除', async () => {
        if (!await confirmDialog('この種目を削除します。よろしいですか？')) return;
        // 過去の記録から種目を参照できるよう、削除もアーカイブとして保存する。
        existing.archived = true;
        save();
        back();
      }, 'danger'), dock.lastElementChild);
    }
  }

  draw();
}

function editBand(existing, navigate = true) {
  if (navigate) {
    go('band-editor', { id: existing?.id });
    return;
  }
  const draft = existing ? { ...existing } : {
    id: uid('b'),
    name: '',
    order: Math.max(0, ...state.bands.map(band => band.order)) + 1,
    note: ''
  };
  const form = settingsEditor('バンド');
  const saveButton = action('保存', () => {
    draft.name = draft.name.trim();
    if (!draft.name) return;
    if (existing) Object.assign(existing, draft);
    else state.bands.push(draft);
    save();
    back();
  }, 'go');
  saveButton.disabled = !draft.name.trim();
  textField(form, '名前', draft.name, value => {
    draft.name = value;
    saveButton.disabled = !value.trim();
  });
  textField(form, 'メモ', draft.note, value => { draft.note = value; });
  dock.prepend(saveButton);
  const used = existing && state.sessions.some(session =>
    session.sets.some(set => set.bandId === existing.id));
  if (existing && !used) {
    dock.insertBefore(action('削除', () => {
      state.bands = removeBand(state.bands, existing.id);
      save();
      back();
    }, 'danger'), dock.lastElementChild);
  }
}

function editTemplate(existing, navigate = true) {
  if (navigate) {
    go('template-editor', { id: existing?.id });
    return;
  }
  const draft = existing ? structuredClone(existing) : {
    id: uid('t'),
    name: '',
    exerciseIds: [],
    sets: 3
  };

  draft.setCounts = Object.fromEntries(draft.exerciseIds.map(id => [id, templateCount(draft, id)]));

  function draw() {
    const form = settingsEditor('テンプレート');
    const saveButton = action('保存', () => {
      draft.name = draft.name.trim();
      if (!draft.name || !draft.exerciseIds.length) return;
      const counts = draft.exerciseIds.map(id => templateCount(draft, id));
      if (counts.every(count => count === counts[0])) {
        draft.sets = counts[0];
        delete draft.setCounts;
        if (existing) delete existing.setCounts;
      }
      if (existing) Object.assign(existing, draft);
      else state.templates.push(draft);
      save();
      back();
    }, 'go');
    saveButton.disabled = !draft.name.trim() || !draft.exerciseIds.length;
    textField(form, '名前', draft.name, value => {
      draft.name = value;
      saveButton.disabled = !value.trim() || !draft.exerciseIds.length;
    });
    draft.exerciseIds.forEach((id, index) => {
      const name = state.exercises.find(ex => ex.id === id)?.name ?? '';
      const row = element('div', '', 'routine-edit');
      const controls = element('div', '', 'actions');
      for (const [offset, text] of [[-1, '↑'], [1, '↓']]) {
        const button = action(text, () => {
          moveItem(draft.exerciseIds, index, offset);
          draw();
        });
        button.disabled = index + offset < 0 || index + offset >= draft.exerciseIds.length;
        button.setAttribute('aria-label', `${name}を${offset < 0 ? '上' : '下'}へ`);
        controls.append(button);
      }
      const remove = action('外す', () => {
        draft.exerciseIds.splice(index, 1);
        delete draft.setCounts[id];
        draw();
      });
      remove.setAttribute('aria-label', `${name}を外す`);
      controls.append(remove);
      row.append(element('span', name, 'name'));
      const count = element('select');
      count.setAttribute('aria-label', name + 'のセット数');
      const current = templateCount(draft, id);
      for (let n = 1; n <= 10; n++) count.append(new Option(n + 'セット', n));
      if (current > 10) count.append(new Option(current + 'セット', current));
      count.value = String(current);
      count.onchange = () => { draft.setCounts[id] = Number(count.value); };
      row.append(count);
      row.append(controls);
      form.append(row);
    });
    const label = element('label', '', 'stack');
    const select = element('select');
    const placeholder = element('option', '種目を選択');
    placeholder.value = '';
    select.append(placeholder);
    for (const ex of state.exercises) {
      if (ex.archived || draft.exerciseIds.includes(ex.id)) continue;
      const option = element('option', ex.name);
      option.value = ex.id;
      select.append(option);
    }
    select.addEventListener('change', () => {
      if (!select.value) return;
      draft.exerciseIds.push(select.value);
      draw();
    });
    label.append(element('span', '種目を追加'), select);
    form.append(label);
    if (existing) form.append(action('メニューを削除', async () => {
      if (!await confirmDialog(existing.name + 'を削除しますか？')) return;
      const index = state.templates.indexOf(existing);
      state.templates.splice(index, 1);
      if (!save()) {
        state.templates.splice(index, 0, existing);
        return;
      }
      if (menu.kind === 'template' && menu.templateId === existing.id) saveMenu({ kind: 'same' });
      back();
    }, 'danger'));
    dock.prepend(saveButton);
  }

  draw();
}

function toast(text, undo) {
  clearTimeout(toastTimeout);
  toastElement.replaceChildren(document.createTextNode(text));
  if (undo) {
    toastElement.append(action('元に戻す', () => {
      clearTimeout(toastTimeout);
      toastElement.hidden = true;
      undo();
    }, 'pill'));
  }
  toastElement.hidden = false;
  toastTimeout = setTimeout(() => {
    toastElement.hidden = true;
  }, 4000);
}

/** @returns {Promise<boolean>} */
function confirmDialog(text) {
  document.querySelector('#confirm-text').textContent = text;
  dialog.returnValue = '';
  return new Promise(resolve => {
    trackSheet(dialog);
    dialog.addEventListener('close', () => {
      const confirmed = dialog.returnValue === 'confirm';
      // 確認シートの履歴を戻してから、保存後の画面遷移を行う。
      if (window.history.state?.sheet) {
        window.addEventListener('popstate', () => resolve(confirmed), { once: true });
      } else {
        resolve(confirmed);
      }
    }, { once: true });
    dialog.showModal();
  });
}

if (!recovering) loadTraining();
render();
if (github.dirty) pushData();
fetchFeedback();

// 単体テスト（app.test.js）が保存・同期・復元の中身を確かめるための口。画面からは使わない。
export const internals = {
  savePreference, saveReport, adjustEntryTargets, dailyMenu, applyTodaySwaps, save, pushData, loadData, loadTraining, applyImport, fetchFeedback, loadPlan,
  get state() { return state; },
  get github() { return github; },
  get training() { return training; },
  get recovering() { return recovering; },
  get screen() { return screen; }
};

function bodyFigure(kind, view = 'front', parts = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 96 150');
  svg.setAttribute('aria-hidden', 'true');
  svg.dataset.view = view;
  const fill = part => {
    const count = parts[part] ?? 0;
    if (kind === 'map') return count >= 10 ? '#1C2B4B' :
      count >= 6 ? '#4A5C82' : count >= 1 ? '#8FA0BF' : '#DDE2EA';
    if (kind === 'today') return count || parts['全身'] ? '#D03C22' : '#B4BDCC';
    return kind === '全身' || kind === part ? '#D03C22' : '#B4BDCC';
  };
  const back = view === 'back';
  // 片側の輪郭を反転し、前面・背面で肩と股関節の位置をそろえる。
  const limb = (part, path) => '<path data-part="' + part + '" fill="' + fill(part) + '" d="' + path + '"/>';
  const side = [
    limb('肩', 'M35 25Q24 23 22 31L20 40Q27 40 31 34Z'),
    limb('腕', 'M21 41L29 37Q30 44 25 53L18 55Z M18 56L25 54Q24 63 16 74L12 72Q13 62 18 56Z'),
    '<path fill="#B4BDCC" d="M12 73L16 75L15 82L10 85L9 79Z M36 135L42 135L42 144L30 144L30 141Z"/>',
    limb('脚', back
      ? 'M33 70Q41 65 47 71V81Q41 87 32 82Z M32 83Q39 88 47 83L43 104L36 105Q32 96 32 83Z M36 107L43 106Q46 114 42 124L42 135H36L34 117Z'
      : 'M33 70L47 80L44 103Q42 108 36 104Q30 91 33 70Z M36 106Q39 109 44 107L44 118L42 135H36L34 118Z'),
    back ? limb('体幹', 'M35 53L47 61V69Q41 65 34 68Z') :
      limb('胸', 'M36 26L47 29V43Q39 47 31 40L31 35Z') +
      limb('体幹', 'M32 43L39 46L40 66L46 76L34 68Z M40 46L47 45V51H41Z M41 52H47V58H41Z M41 59H47V74L41 65Z')
  ].join('');
  svg.innerHTML = '<circle cx="48" cy="11" r="8" fill="#DDE2EA"/>' +
    '<path fill="#B4BDCC" d="M40 11Q41 19 44 20L43 22L36 25L48 28L60 25L53 22L52 20Q55 19 56 11Z"/>' +
    '<g stroke="#fff" stroke-linejoin="round" stroke-width=".65">' +
    (back ? limb('背中', 'M36 26L47 29V60L34 51L30 36Z M60 26L49 29V60L62 51L66 36Z') : '') +
    side + '<g transform="translate(96 0) scale(-1 1)">' + side + '</g></g>';
  return svg;
}

function partBadge(part) {
  const badge = element('span', '', 'pi');
  badge.setAttribute('aria-hidden', 'true');
  badge.append(bodyFigure(part, part === '背中' ? 'back' : 'front'));
  return badge;
}

function bodyMapCard(parts, sessions) {
  const card = element('div', '', 'bm2');
  card.append(element('p', '今週の部位（セット数）', 'k'));
  const map = element('div', '', 'figs');
  map.append(bodyFigure('map', 'front', parts), bodyFigure('map', 'back', parts));
  const legend = element('div', '', 'lg');
  const order = ['胸', '背中', '脚', '肩', '腕', '体幹'];
  order.sort((a, b) => (parts[b] ?? 0) - (parts[a] ?? 0));
  if (parts['全身']) order.push('全身');
  const max = Math.max(1, parts[order[0]] ?? 0, parts['全身'] ?? 0);
  function open(part) {
    const { sheet, content } = homeSheet(part + ' ・ ' + (parts[part] ?? 0) + 'セット');
    const totals = new Map();
    for (const session of sessions) {
      for (const set of session.sets) totals.set(set.exerciseId, (totals.get(set.exerciseId) ?? 0) + 1);
    }
    for (const [id, n] of totals) {
      const ex = state.exercises.find(item => item.id === id);
      if (ex.part !== part) continue;
      const row = action('', () => {
        const date = sessions.find(day => day.sets.some(set => set.exerciseId === id)).date;
        window.addEventListener('popstate', () => openTrend(id, 0, date), { once: true });
        sheet.close();
      }, 'row');
      row.append(element('span', ex.name), element('b', n + 'セット ›'));
      content.append(row);
    }
    content.append(action('＋ ' + part + 'の種目', () => {
      window.addEventListener('popstate', () => showLibrary(false, { part }), { once: true });
      sheet.close();
    }, 'addrow'));
  }
  map.addEventListener('click', e => {
    const part = e.target.dataset.part;
    if (part) open(part);
  });
  for (const part of order) {
    const count = parts[part] ?? 0;
    const item = action(part, () => open(part), 'pill' + (count ? '' : ' z'));
    item.setAttribute('aria-label', part + ' ' + count + 'セット');
    const bar = element('i');
    bar.style.setProperty('--share', (100 * count / max) + '%');
    item.append(bar, element('b', String(count)));
    legend.append(item);
  }
  card.append(map, legend);
  return card;
}

function coachAvatar() {
  const avatar = element('span', '', 'av mark');
  avatar.setAttribute('aria-hidden', 'true');
  avatar.innerHTML = `<svg viewBox="0 0 192 192"><rect width="192" height="192" fill="#2F4C8F"/><path d="M62 96h68" stroke="#fff" stroke-width="14" stroke-linecap="round"/><rect x="44" y="62" width="20" height="68" rx="8" fill="#FF6A4D"/><rect x="128" y="62" width="20" height="68" rx="8" fill="#FF6A4D"/><rect x="30" y="76" width="12" height="40" rx="6" fill="#FF6A4D"/><rect x="150" y="76" width="12" height="40" rx="6" fill="#FF6A4D"/></svg>`;
  return avatar;
}

function emptyIllustration(coach = false) {
  const illustration = element('div', '', 'illo');
  illustration.setAttribute('aria-hidden', 'true');
  illustration.innerHTML = `<svg viewBox="0 0 150 110"><path d="M20 92h110"/>
    <circle cx="58" cy="30" r="9"/>
    <path d="M58 39v26l-14 27M58 65l14 27M58 46l26 8M58 46l-20 14"/>
    <path d="M84 54c14 2 24 10 28 22" stroke="#D03C22"/>
    <path d="M38 60c-6 10-6 22 0 32" stroke="#D03C22"/>
    ${coach ? '<path d="M98 22h30a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6h-16l-8 7v-7h-6a6 6 0 0 1-6-6V28a6 6 0 0 1 6-6z"/>' : ''}</svg>`;
  return illustration;
}

function recordSpark(entries, ups = []) {
  if (entries.length < 2) return document.createDocumentFragment();
  const points = entries.slice(-12);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('viewBox', '0 0 300 44');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  function add(tag, attrs, text) {
    const node = document.createElementNS(svg.namespaceURI, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    svg.append(node);
  }
  const min = Math.min(...points.map(point => point.value));
  const max = Math.max(...points.map(point => point.value));
  const x = index => 10 + index / (points.length - 1) * 280;
  const y = point => min === max ? 27 : 36 - (point.value - min) / (max - min) * 18;
  add('line', { x1: 0, y1: 34, x2: 300, y2: 34, class: 'grid' });
  add('polyline', {
    points: points.map((point, index) => x(index) + ',' + y(point)).join(' '),
    class: 'ln3'
  });
  points.forEach((point, index) => {
    const up = ups.find(up => up.date === point.date);
    if (!up) return;
    add('line', { x1: x(index), y1: 4, x2: x(index), y2: 42, class: 'up' });
    const end = index === points.length - 1;
    add('text', { x: x(index) + (end ? -4 : 4), y: 12,
      'text-anchor': end ? 'end' : 'start' }, up.label);
  });
  add('circle', { cx: x(points.length - 1), cy: y(points.at(-1)), r: 4, class: 'pt' });
  return svg;
}

function renderCalendar(today, dates) {
  const latest = today.slice(0, 7);
  const oldest = [dates.at(-1)?.slice(0, 7) ?? latest, latest].sort()[0];
  const shown = calendarMonth && calendarMonth >= oldest && calendarMonth <= latest ? calendarMonth : latest;
  const month = monthCalendar(state, shown + '-01');
  const calendar = element('div', '', 'cal');
  const heading = element('div', '', 'mh');
  const step = offset => {
    const button = action(offset < 0 ? '‹' : '›', () => {
      calendarMonth = localDate(new Date(month.year, month.month - 1 + offset, 1, 12)).slice(0, 7);
      render();
    }, 'mv');
    button.setAttribute('aria-label', offset < 0 ? '前の月' : '次の月');
    button.disabled = offset < 0 ? shown <= oldest : shown >= latest;
    return button;
  };
  const title = element('div', '', 'mt');
  title.append(step(-1), element('b', month.year + '年' + month.month + '月'), step(1));
  heading.append(title, element('span', 'やった日 ' + month.done + ' ・ 休み ' + month.rest));
  const grid = element('div', '', 'g');
  for (const weekday of '月火水木金土日') grid.append(element('i', weekday, 'w'));
  for (let i = 0; i < month.offset; i++) grid.append(element('i'));
  const weighed = new Set(state.body.map(entry => entry.date));
  for (const day of month.days) {
    const cell = action(String(Number(day.date.slice(8))), () => recordDay(day.date),
      [day.mark, day.date === today ? 't' : ''].filter(Boolean).join(' '));
    cell.dataset.date = day.date;
    cell.disabled = day.date > today;
    if (weighed.has(day.date)) cell.dataset.body = 'true';
    cell.setAttribute('aria-label', dayLabel(day.date) +
      (day.mark === 'd' ? ' 筋トレ' : day.mark === 'r' ? ' 休み' : '') +
      (weighed.has(day.date) ? ' 体重' : ''));
    if (day.date === today) cell.setAttribute('aria-current', 'date');
    grid.append(cell);
  }
  calendar.append(heading, grid);
  if (weighed.size) calendar.append(element('p', '● 体重', 'record-tip'));
  view.append(calendar);
  const sessions = state.sessions.filter(session => session.date.startsWith(shown));
  const byPart = new Map();
  const best = new Map();
  const exercises = new Map(state.exercises.map(ex => [ex.id, ex]));
  let reps = 0, seconds = 0, count = 0;
  const daily = new Map();
  for (const session of sessions) {
    if (!daily.has(session.date)) daily.set(session.date, new Map());
    const totals = daily.get(session.date);
    for (const set of session.sets) {
      const ex = exercises.get(set.exerciseId);
      count++;
      byPart.set(ex.part, (byPart.get(ex.part) ?? 0) + 1);
      if (ex.type === 'time') seconds += set.sec;
      else reps += set.reps;
      const amount = (totals.get(ex) ?? 0) + value(ex, set);
      totals.set(ex, amount);
      best.set(ex, Math.max(best.get(ex) ?? 0, amount));
    }
  }
  if (!count) return;
  const report = element('section', '', 'trend monthly');
  report.append(element('b', month.month + '月の合計　' + count + 'セット'),
    element('p', [reps && reps + '回', seconds && seconds + '秒'].filter(Boolean).join(' ・ ')));
  for (const [part, amount] of byPart) {
    const bar = element('progress');
    bar.max = count;
    bar.value = amount;
    bar.setAttribute('aria-label', part);
    report.append(element('span', part + '　' + amount + 'セット'), bar);
  }
  report.append(element('b', '1日の合計が最も多かった記録'));
  for (const [ex, amount] of best) {
    const row = element('div', '', 'compare-head');
    row.append(element('span', ex.name), element('strong', amount + (ex.type === 'time' ? '秒' : '回')));
    report.append(row);
  }
  view.append(report);
}

function comparisonTable(ex, sets, before, labels = ['今回', '前回']) {
  const { total, previous, delta, changes } = compareSets(ex, sets, before);
  const box = element('div', '', 'comparison');
  const unit = ex.type === 'time' ? '秒' : '回';
  const loads = new Set([...sets, ...before].map(set => loadText(ex, set)));
  const shared = loads.size === 1 ? loadText(ex, sets[0]) : '';
  const bar = element('div', '', 'compare-head');
  const change = !before.length ? '初回' : delta !== null ? signed(delta) + unit :
    sets.length !== before.length ? 'セット数変更' : '負荷変更';
  bar.append(element('span', shared || (loads.size > 1 ? 'セット別の負荷' : ex.type === 'time' ? '時間' : '自重')),
    element('strong', change, delta > 0 ? 'gain' : ''));
  const scroll = element('div', '', 'matrix');
  const table = element('table');
  const width = Math.max(sets.length, before.length);
  const heading = table.insertRow();
  heading.append(element('th', unit));
  for (let i = 0; i < width; i++) heading.append(element('th', (i + 1) + 'set'));
  heading.append(element('th', '合計'));
  for (const [index, list] of [sets, before].entries()) {
    if (!list.length) continue;
    const row = table.insertRow();
    row.append(element('th', labels[index]));
    for (let i = 0; i < width; i++) {
      const cell = row.insertCell();
      cell.textContent = list[i] ? String(value(ex, list[i])) : '—';
      if (!index && changes[i] > 0) cell.className = 'gain';
      if (loads.size > 1 && list[i]) cell.append(element('small', loadText(ex, list[i])));
    }
    const amount = row.insertCell();
    amount.textContent = String(index ? previous : total);
    if (!index && currentMode === 'summary') countUp(amount);
  }
  scroll.append(table);
  box.append(bar, scroll);
  return box;
}


function recordSelect(label, options, selected, update) {
  const select = element('select');
  select.setAttribute('aria-label', label);
  for (const [id, text] of options) select.append(new Option(text, id, false, id === selected));
  select.onchange = () => {
    update(select.value);
    render();
    view.scrollTop = 0;
  };
  return select;
}

function openTrend(id, set = 0, date = '') {
  trendMetric = 'reps';
  trendSet = set;
  trendDate = date;
  trendId = id;
  trendPeriod = '';
  view.querySelector('.seg [data-view="exercise"]').click();
}

function liftedWeight(sets) {
  return Math.round(sets.reduce((total, set) => total + set.kg * set.reps, 0) * 100) / 100;
}

function renderTrend(exercises) {
  const ex = exercises.find(item => item.id === trendId) ?? exercises[0];
  if (!ex) {
    view.append(element('p', '種目の記録がありません。', 'k'));
    if (state.body.length) view.append(action('体重の推移を見る', () => go('detail', { id: 'body', from: 'records' }), 'pill'));
    return;
  }
  trendId = ex.id;
  const tools = element('div', '', 'record-tools');
  tools.append(recordSelect('種目', exercises.map(item => [item.id, item.name]), trendId, id => {
    trendId = id;
    trendMetric = 'reps';
    trendSet = 0;
    trendDate = '';
  }), recordSelect('期間', [['', '全期間'], ['4', '直近4回'], ['12', '直近12回']], trendPeriod, v => trendPeriod = v));
  if (ex.type !== 'weight') trendMetric = 'reps';
  try {
    localStorage.setItem('kintore:trendId', trendId);
    localStorage.setItem('kintore:trendPeriod', trendPeriod);
  } catch { /* Keep browsing even when preferences cannot be written. */ }
  const days = new Map();
  for (const session of state.sessions) {
    const sets = session.sets.filter(set => set.exerciseId === ex.id);
    if (sets.length) days.set(session.date, [...(days.get(session.date) ?? []), ...sets]);
  }
  const dates = [...days.keys()].sort().slice(-Number(trendPeriod));
  const width = Math.max(...dates.map(date => days.get(date).length));
  const weighted = trendMetric !== 'reps';
  const peak = trendMetric === 'kg';
  const aggregate = peak ? '最大' : '合計';
  const unit = weighted ? 'kg' : ex.type === 'time' ? '秒' : '回';
  function measure(sets) {
    if (peak) return Math.max(0, ...sets.filter(set => set.reps > 0).map(set => set.kg));
    if (weighted) return liftedWeight(sets);
    return compareSets(ex, sets, []).total;
  }
  const chart = element('section', '', 'trend set-trend');
  if (ex.type === 'weight') {
    const metrics = element('div', '', 'record-tools trend-metrics');
    for (const [key, label] of [['reps', '回数'], ['kg', '重量'], ['volume', '総重量']]) {
      const button = action(label, () => { trendMetric = key; render(); });
      button.setAttribute('aria-pressed', String(trendMetric === key));
      metrics.append(button);
    }
    chart.append(metrics);
  }
  const modes = element('div', '', 'record-tools trend-modes');
  const controls = element('div', '', 'record-tools trend-controls');
  const readout = element('div', '', 'trend-reading');
  readout.setAttribute('aria-live', 'polite');
  const older = action('‹', () => selectPoint(selected - 1));
  const newer = action('›', () => selectPoint(selected + 1));
  older.setAttribute('aria-label', '前の記録');
  newer.setAttribute('aria-label', '次の記録');
  controls.append(older, readout, newer);
  const change = element('p', '', 'trend-change');
  const plot = element('div');
  chart.append(modes, controls, change, plot);
  const scroll = element('div', '', 'matrix trend-list');
  const table = element('table');
  scroll.append(table);
  appendProgress(chart, ex, localDate(new Date()));
  view.append(tools, chart, scroll, action(ex.name + 'の詳細 ›',
    () => go('detail', { id: ex.id, from: 'records' }), 'pill trend-detail'));

  let entries, dots, selected, column, currentCell;
  const cells = new Map();
  for (let i = 0; i <= width; i++) {
    modes.append(action(i ? i + 'セット' : aggregate, () => draw(i, entries[selected].date)));
  }
  const head = table.insertRow();
  head.append(element('th', '日付'));
  for (let i = 1; i <= width; i++) head.append(element('th', i + 'set'));
  head.append(element('th', aggregate));
  for (const date of [...dates].reverse()) {
    const row = table.insertRow();
    const stamp = element('th', date.slice(5).replace('-', '/'));
    stamp.prepend(element('small', date.slice(0, 4)));
    row.append(stamp);
    const sets = days.get(date);
    const targets = [];
    cells.set(date, targets);
    for (let i = 1; i <= width + 1; i++) {
      const col = i > width ? 0 : i;
      const cell = row.insertCell();
      const set = sets[i - 1];
      if (col && !set) {
        cell.textContent = '—';
        continue;
      }
      const amount = measure(col ? [set] : sets);
      const button = action(String(amount), () => {
        draw(col, date);
        view.scrollTop = 0;
      }, 'pill point-value');
      const weight = !col ? '' : !weighted ? loadText(ex, set) :
        peak ? set.reps + '回' : set.kg + '×' + set.reps;
      if (weight) button.append(element('small', weight));
      button.setAttribute('aria-label', date + ' ' + (col ? col + 'セット目' : aggregate) + ' ' + weight + ' ' + amount + unit);
      cell.append(button);
      targets[col] = button;
    }
  }

  function draw(col, date) {
    column = col;
    [...modes.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === col)));
    const active = modes.children[col];
    modes.scrollLeft = active.offsetLeft - (modes.clientWidth - active.offsetWidth) / 2;
    entries = [];
    for (const day of dates) {
      const all = days.get(day);
      if (col && !all[col - 1]) continue;
      const sets = col ? [all[col - 1]] : all;
      entries.push({ date: day, sets, value: measure(sets),
        others: [], load: weighted ? 0 : load(state, ex, sets[0]) });
    }
    const graph = growthChart(entries, ex, localDate(new Date()));
    graph.setAttribute('aria-label', ex.name + ' ' + (col ? col + 'セット目' : aggregate + unit));
    dots = [...graph.querySelectorAll('circle.first')];
    graph.addEventListener('click', event => {
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(graph.getScreenCTM().inverse());
      const distance = dot => Math.abs(dot.cx.baseVal.value - point.x);
      selectPoint(dots.reduce((nearest, dot, i) => distance(dot) < distance(dots[nearest]) ? i : nearest, 0));
    });
    plot.replaceChildren(graph);
    const index = entries.findIndex(entry => entry.date === date);
    selectPoint(index < 0 ? entries.length - 1 : index);
  }

  function selectPoint(index) {
    if (!entries[index]) return;
    dots[selected]?.classList.remove('selected');
    selected = index;
    dots[index].classList.add('selected');
    const entry = entries[index];
    trendDate = entry.date;
    trendSet = column;
    currentCell?.removeAttribute('aria-current');
    currentCell = cells.get(entry.date)[column];
    currentCell.setAttribute('aria-current', 'true');
    const loads = [...new Set(entry.sets.map(set => loadText(ex, set)))];
    const weight = !weighted ? (loads.length > 1 ? '複数負荷' : loads[0]) :
      column ? entry.sets[0].kg + 'kg × ' + entry.sets[0].reps + '回' : '';
    const title = element('small', entry.date.replaceAll('-', '/'));
    const amount = element('b');
    amount.append(element('span', String(entry.value), 'num'), document.createTextNode(' ' + unit));
    readout.replaceChildren(title, amount);
    const before = entries[index - 1]?.sets ?? [];
    const delta = weighted ? (index ? Math.round((entry.value - entries[index - 1].value) * 100) / 100 : null)
      : compareSets(ex, entry.sets, before).delta;
    const comparison = !index ? '' : delta !== null ? signed(delta) + unit :
      entry.sets.length !== before.length ? 'セット数変更' : '負荷変更';
    change.textContent = [weight, comparison].filter(Boolean).join(' ・ ');
    change.classList.toggle('gain', delta > 0);
    older.disabled = !index;
    newer.disabled = index === entries.length - 1;
  }
  draw(trendSet <= width ? trendSet : 0, trendDate);
}

function renderHistory(dates, exercises) {
  if (!exercises.some(item => item.id === recordFilter)) recordFilter = '';
  const months = [...new Set(dates.map(date => date.slice(0, 7)))];
  if (!months.includes(recordMonth)) recordMonth = '';
  const kinds = [['all', 'すべて']];
  if (exercises.length) kinds.push(['workout', '筋トレ']);
  if (state.body.length) kinds.push(['body', '体重']);
  if (state.skips.length) kinds.push(['rest', '休み']);
  if (!kinds.some(([kind]) => kind === historyKind)) historyKind = 'all';
  const tools = element('div', '', 'record-tools history-tools');
  if (kinds.length > 2) {
    tools.append(recordSelect('記録の種類', kinds, historyKind, kind => {
      historyKind = kind;
      historyLimit = 60;
      if (kind === 'body' || kind === 'rest') recordFilter = '';
    }));
  }
  tools.append(recordSelect('月', [['', '全期間'], ...months.map(m => [m, m.replace('-', '/')])],
    recordMonth, v => { recordMonth = v; historyLimit = 60; }));
  const compact = historyKind === 'body' || historyKind === 'rest';
  if (exercises.length && !compact) tools.append(
    recordSelect('種目で絞り込む', [['', '全種目'], ...exercises.map(ex => [ex.id, ex.name])],
      recordFilter, v => { recordFilter = v; historyLimit = 60; }));
  if (historyKind === 'body') tools.append(action('推移 ›', () =>
    go('detail', { id: 'body', from: 'records' }), 'pill'));
  for (const select of tools.querySelectorAll('select')) {
    if (select.selectedIndex > 0) select.classList.add('filtered');
  }
  view.append(tools);
  function byDate(items) {
    const result = new Map();
    for (const item of items) {
      if (!result.has(item.date)) result.set(item.date, []);
      result.get(item.date).push(item);
    }
    return result;
  }
  const sessionsByDate = byDate(state.sessions);
  const skipsByDate = byDate(state.skips);
  const bodyByDate = new Map(state.body.map(entry => [entry.date, entry]));
  let previousMonth;
  let shown = 0;
  for (const date of dates) {
    if (!date.startsWith(recordMonth)) continue;
    const skips = skipsByDate.get(date) ?? [];
    const body = bodyByDate.get(date);
    if (historyKind === 'body' && !body || historyKind === 'rest' && !skips.length) continue;
    const sessions = sessionsByDate.get(date) ?? [];
    const sets = compact ? [] : sessions.flatMap(session => session.sets);
    const ids = [...new Set(sets.map(set => set.exerciseId))].filter(id => !recordFilter || id === recordFilter);
    if ((recordFilter || historyKind === 'workout') && !ids.length) continue;
    if (++shown > historyLimit) {
      view.append(action('もっと前の記録を見る', () => { historyLimit += 60; render(); }, 'pill more-days'));
      break;
    }
    const month = date.slice(0, 7);
    if (month !== previousMonth) {
      view.append(element('p', month.slice(0, 4) + '年' + Number(month.slice(5)) + '月', 'mo'));
      previousMonth = month;
    }
    const day = new Date(date + 'T12:00:00');
    const weekday = '日月火水木金土'[day.getDay()];
    if (!ids.length) {
      const row = action('', () => recordDay(date), 'rest');
      row.dataset.date = date;
      row.append(element('span', String(day.getDate()), 'num'),
        document.createTextNode(weekday + ' ・ ' + (skips.length && historyKind !== 'body'
          ? skips.map(skip => '休み（' + skip.reason + '）').join(' ・ ')
          : '体重 ' + body.kg.toFixed(1) + 'kg')));
      view.append(row);
      continue;
    }
    const row = element('section', '', 'dc');
    row.dataset.date = date;
    const heading = element('div', '', 'history-day');
    const open = action('', () => go('recap', { date }), 'open-day');
    const edit = action('', () => recordDay(date), 'edit-date');
    const stamp = element('span', '', 'dd');
    stamp.append(element('span', String(day.getDate()), 'num'), element('small', weekday));
    open.append(stamp, element('span', ids.length + '種目 ・ ' +
      sets.filter(set => ids.includes(set.exerciseId)).length + 'セット' +
      (sessions.some(session => session.light) ? ' ・ 軽め' : '') +
      (skips.length ? ' ・ 休み' : ''), 'top'));
    open.setAttribute('aria-label', dayLabel(date) + 'の記録');
    edit.setAttribute('aria-label', dayLabel(date) + 'を編集');
    edit.insertAdjacentHTML('beforeend', pencilIcon);
    heading.append(open, edit);
    row.append(heading);
    const cap = element('div', '', 'history-grid cap');
    for (const title of ['種目', '負荷', '1set', '2set', '3set']) cap.append(element('span', title));
    row.append(cap);
    for (const id of ids) {
      const ex = exercises.find(item => item.id === id);
      const list = sets.filter(set => set.exerciseId === id);
      const details = element('details');
      const summary = element('summary', '', 'history-grid');
      const same = list.every(set => loadText(ex, set) === loadText(ex, list[0]));
      summary.append(element('span', ex.name), element('small', same ?
        loadText(ex, list[0]) || (ex.type === 'time' ? '秒' : '自重') : '複数'));
      const [prev] = recent(state, id, date, 1);
      const before = prev?.sets.filter(set => set.exerciseId === id) ?? [];
      const { changes } = compareSets(ex, list, before);
      for (let i = 0; i < 3; i++) {
        const cell = element('span', list[i] ? String(value(ex, list[i])) : '—', 'set-value');
        if (changes[i] > 0) {
          cell.classList.add('gain');
          cell.setAttribute('aria-label', cell.textContent + (ex.type === 'time' ? '秒' : '回') + '、前回比 +' + changes[i]);
        }
        summary.append(cell);
      }
      summary.append(element('small', list.length > 3 ? '+' + (list.length - 3) : '', 'expand-sets'));
      details.append(summary);
      details.ontoggle = () => {
        if (!details.open || details.children.length > 1) return;
        details.append(comparisonTable(ex, list, before,
          ['今回', prev?.date.slice(5).replace('-', '/')]),
          action('推移 ›', () => openTrend(id, 0, date), 'trend-link'));
      };
      row.append(details);
    }
    const note = sessions.find(session => session.note)?.note;
    if (note) row.append(element('p', note.split(/\r?\n/)[0], 'memo'));
    view.append(row);
  }
  if (!previousMonth) view.append(element('p', '該当する記録がありません', 'record-tip'));
}
