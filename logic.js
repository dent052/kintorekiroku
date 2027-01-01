/**
 * @typedef {Object} Exercise
 * @property {string} id
 * @property {string} name
 * @property {'reps'|'band'|'time'|'weight'} type
 * @property {'胸'|'背中'|'脚'|'肩'|'腕'|'体幹'|'全身'} part
 * @property {string|null} nextId
 * @property {boolean} archived
 * @property {string} [cue]
 * @property {'prefer'|'less'|'avoid'} [preference]
 *
 * @typedef {{id: string, name: string, order: number, note: string}} Band
 * @typedef {{id: string, name: string, exerciseIds: string[], sets: number, setCounts?: Record<string,number>}} Template
 * @typedef {{exerciseId: string, reps: number|null, sec: number|null, kg: number|null, bandId: string|null}} Set
 * @typedef {{effort?: 'easy'|'just'|'hard', discomfort?: string[], jointExercises?: string[]}} Feedback
 * @typedef {{id: string, date: string, light: boolean, note: string, toCoach?: boolean, sets: Set[], planId?: string, variant?: 'standard'|'short'|'alt'|'custom', feedback?: Feedback, planned?: {exerciseId: string, target: number, bandId: string|null, kg: number|null, line?: boolean}[]}} Session
 * @typedef {{id: string, at: string, text: string}} Message
 * @typedef {{date: string, reason: '風邪'|'疲れ'|'予定'|'その他'}} Skip
 * @typedef {{date: string, kg: number, waist: number|null}} Body
 * @typedef {{restSec: number, targetDays?: number, coach?: {daysPerWeek?: number, minutes?: number, priorityParts?: string[]}}} Settings
 * @typedef {{version: 1, updatedAt: string, exercises: Exercise[], bands: Band[], templates: Template[], sessions: Session[], messages?: Message[], reflections?: Message[], skips: Skip[], body: Body[], settings: Settings}} Data
 */

/** @param {Date} d */
export function localDate(d) {
  const year = String(d.getFullYear()).padStart(4, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** @param {Exercise} ex @param {Set} set */
export function value(ex, set) {
  return ex.type === 'time' ? set.sec : set.reps;
}

/** @param {Data} data @param {Exercise} ex @param {Set} set */
export function load(data, ex, set) {
  if (ex.type === 'band') {
    return data.bands.find(band => band.id === set.bandId)?.order ?? 0;
  }
  return ex.type === 'weight' ? set.kg ?? 0 : 0;
}

/** @param {Data} data @returns {Session[]} */
export function recent(data, exerciseId, today, n) {
  return data.sessions
    .filter(session =>
      session.date < today &&
      session.light === false &&
      session.sets.some(set => set.exerciseId === exerciseId)
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, n);
}

/** @param {Data} data @param {Exercise} ex @param {Session} session */
export function top(data, ex, session) {
  const sets = session.sets.filter(set => set.exerciseId === ex.id);
  const maxLoad = Math.max(...sets.map(set => load(data, ex, set)));
  return {
    load: maxLoad,
    value: Math.max(...sets
      .filter(set => load(data, ex, set) === maxLoad)
      .map(set => value(ex, set)))
  };
}

function nextBand(data, currentLoad) {
  return data.bands
    .filter(band => band.order > currentLoad)
    .sort((a, b) => a.order - b.order)[0];
}

/** @param {Data} data @param {Exercise} ex @param {Session} session */
export function firstSet(data, ex, session) {
  return session.sets.find(set => set.exerciseId === ex.id);
}

function lineHistoryValues(data, ex, today, limit) {
  const records = firstRecords(data, ex, today).filter(r => r.date < today).reverse();
  const latest = records[0]?.set;
  return {
    load: latest ? load(data, ex, latest) : 0,
    values: records.filter(r => sameLoad(ex, r.set, latest)).slice(0, limit).map(r => r.value)
  };
}

/** @param {Data} data */
export function history(data, exerciseId, today) {
  return lineHistoryValues(data, data.exercises.find(ex => ex.id === exerciseId), today, 3);
}

/** @param {Data} data */
export function line(data, exerciseId, today) {
  const ex = data.exercises.find(ex => ex.id === exerciseId);
  const { load: currentLoad, values } = lineHistoryValues(data, ex, today, 6);
  if (!values.length) return { kind: 'base' };

  if (values[0] >= (ex.type === 'time' ? 60 : 20)) {
    const next = data.exercises.find(entry => entry.id === ex.nextId);
    if (next && availableExercise(next, exerciseExclusions(data, today))) return { kind: 'up', next: next.name };
    const band = ex.type === 'band' ? nextBand(data, currentLoad) : undefined;
    if (band) return { kind: 'up', next: band.name };
    if (ex.type === 'weight') return { kind: 'up', next: `${currentLoad + 1}kg` };
  }

  const sorted = values.slice(0, 3).sort((a, b) => a - b);
  const target = sorted[Math.floor(sorted.length / 2)] + (ex.type === 'time' ? 5 : 1);
  if (values.length === 6 &&
      Math.max(...values.slice(0, 3)) <= Math.max(...values.slice(3))) {
    return { kind: 'flat', value: target };
  }
  if (values.length >= 3 && values[0] < values[1] && values[1] < values[2]) {
    return { kind: 'down', value: target };
  }
  return { kind: 'line', value: target };
}

export function lineResult(l, firstValue) {
  if (l.kind === 'base') return { kind: 'base' };
  if (l.kind === 'up') return { kind: 'newload' };
  return firstValue >= l.value
    ? { kind: 'clear' }
    : { kind: 'short', diff: l.value - firstValue };
}

// 同日の複数セッションでも、実際にこのセットを記録した時の目標を使う。
export function recordedTarget(data, date, set) {
  const session = data.sessions.find(s => s.date === date && s.sets.includes(set));
  return session?.planned?.find(p => p.exerciseId === set.exerciseId);
}

function targetResult(ex, load, target, set) {
  if (!sameLoad(ex, load, set)) return { kind: 'newload' };
  return lineResult({ kind: 'line', value: target }, value(ex, set));
}

/** @param {Data} data @param {Set} set */
export function firstSetResult(data, exerciseId, date, set, planned = recordedTarget(data, date, set)) {
  const ex = data.exercises.find(ex => ex.id === exerciseId);
  if (planned) return targetResult(ex, planned, planned.target, set);
  const target = line(data, exerciseId, date);
  const h = history(data, exerciseId, date);
  if (h.values.length && load(data, ex, set) !== h.load) return { kind: 'newload' };
  if (target.kind === 'up') {
    return { kind: 'previous', diff: value(ex, set) - h.values[0], next: target.next };
  }
  return lineResult(target, value(ex, set));
}

/** @param {Exercise} ex */
export function lineText(l, ex) {
  if (l.kind === 'base') return '初回';
  if (l.kind === 'up') return `${ex.type === 'time' ? '60秒' : '20回'}を超えた。次は${l.next}で。`;
  if (l.kind === 'flat') return '3回、横ばい。負荷を変えるか、1日休むタイミング';
  if (l.kind === 'down') return '下がり続けている。今日は軽めでいい';
  return `ライン ${l.value}${ex.type === 'time' ? '秒' : ''}`;
}

/** @param {Data} data @returns {Set[]} */
export function prefill(data, exerciseId, today) {
  const ex = data.exercises.find(ex => ex.id === exerciseId);
  const [session] = recent(data, exerciseId, today, 1);
  if (!session) {
    return [{
      exerciseId,
      reps: ex.type === 'time' ? null : 10,
      sec: ex.type === 'time' ? 30 : null,
      kg: ex.type === 'weight' ? 5 : null,
      bandId: ex.type === 'band'
        ? [...data.bands].sort((a, b) => a.order - b.order)[0]?.id ?? null
        : null
    }];
  }

  const sets = session.sets
    .filter(set => set.exerciseId === exerciseId)
    .map(set => ({ ...set }));
  return sets;
}

/** @param {Set[]} prefilled @returns {Set[]} */
export function rows(prefilled, count) {
  return Array.from({ length: count }, (_, i) => ({
    ...prefilled[Math.min(i, prefilled.length - 1)]
  }));
}

/** @param {Data} data @param {Set} set */
export function personalBest(data, set, date) {
  const ex = data.exercises.find(ex => ex.id === set.exerciseId);
  const sameLoad = data.sessions
    .filter(session => session.date <= date)
    .flatMap(session => session.sets)
    .filter(entry => entry.exerciseId === set.exerciseId &&
      load(data, ex, entry) === load(data, ex, set));
  if (!sameLoad.length) return null;
  const maximum = Math.max(...sameLoad.map(entry => value(ex, entry)));
  return value(ex, set) > maximum ? maximum : null;
}

/** @param {Data} data @param {Set} set */
export function prKind(data, set, sessionId) {
  const ex = data.exercises.find(ex => ex.id === set.exerciseId);
  const previous = data.sessions
    .filter(session => session.id !== sessionId)
    .flatMap(session => session.sets)
    .filter(entry => entry.exerciseId === set.exerciseId);
  if (previous.length === 0) return null;

  const currentLoad = load(data, ex, set);
  if (previous.every(entry => load(data, ex, entry) < currentLoad)) return 'load';
  const sameLoad = previous.filter(entry => load(data, ex, entry) === currentLoad);
  if (sameLoad.length > 0 && sameLoad.every(entry => value(ex, entry) < value(ex, set))) {
    return 'pr';
  }
  return null;
}

/** @param {Data} data */
export function isStageUp(data, exerciseId, sessionId) {
  const session = data.sessions.find(session => session.id === sessionId);
  return data.exercises.some(ex => ex.nextId === exerciseId) &&
    !data.sessions.some(previous =>
      previous.date < session.date &&
      previous.sets.some(set => set.exerciseId === exerciseId)
    );
}

/** @param {Data} data */
export function sessionEvents(data, sessionId) {
  const session = data.sessions.find(session => session.id === sessionId);
  const exerciseIds = [...new Set(session.sets.map(set => set.exerciseId))];
  const events = [];
  for (const exerciseId of exerciseIds) {
    const ex = data.exercises.find(ex => ex.id === exerciseId);
    if (isStageUp(data, exerciseId, sessionId)) {
      events.push({ exerciseId, kind: 'stage', text: `${ex.name} に進んだ` });
      continue;
    }

    const sets = session.sets.filter(set => set.exerciseId === exerciseId);
    const kinds = sets.map(set => prKind(data, set, sessionId));
    if (kinds.includes('load')) {
      const previous = data.sessions
        .filter(previous => previous.id !== sessionId)
        .flatMap(previous => previous.sets)
        .filter(set => set.exerciseId === exerciseId);
      const oldLoad = Math.max(...previous.map(set => load(data, ex, set)));
      const newLoad = Math.max(...sets.map(set => load(data, ex, set)));
      const bandName = order => data.bands.find(band => band.order === order)?.name ?? 'なし';
      const change = ex.type === 'band'
        ? `${bandName(oldLoad)}→${bandName(newLoad)}`
        : `${oldLoad}→${newLoad}kg`;
      events.push({ exerciseId, kind: 'load', text: `${ex.name} ${change}` });
    } else if (kinds.includes('pr')) {
      const best = Math.max(...sets
        .filter((set, i) => kinds[i] === 'pr')
        .map(set => value(ex, set)));
      events.push({
        exerciseId,
        kind: 'pr',
        text: `${ex.name} 自己ベスト ${best}${ex.type === 'time' ? '秒' : '回'}`
      });
    }
  }
  return events;
}

/** @param {Data} data @returns {Object<string, number>} */
export function totals(data) {
  const result = {};
  for (const session of data.sessions) {
    for (const set of session.sets) {
      const ex = data.exercises.find(ex => ex.id === set.exerciseId);
      result[ex.id] = (result[ex.id] ?? 0) + value(ex, set);
    }
  }
  return result;
}

function dateOffset(date, days) {
  const [year, month, day] = date.split('-').map(Number);
  return localDate(new Date(year, month - 1, day + days, 12));
}

/** @param {string} date */
export function weekStart(date) {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(year, month - 1, day, 12).getDay();
  return dateOffset(date, -((weekday + 6) % 7));
}

function inRange(entries, start, end) {
  return entries.filter(entry => entry.date >= start && entry.date <= end);
}

function marksInRange(data, start, end) {
  const marks = {};
  for (const skip of inRange(data.skips, start, end)) {
    marks[skip.date] = 'rest';
  }
  for (const session of inRange(data.sessions, start, end)) {
    if (marks[session.date] !== 'done') {
      marks[session.date] = session.light ? 'light' : 'done';
    }
  }
  return marks;
}

/** @param {Data} data @param {string} today */
export function weekStats(data, today) {
  const start = weekStart(today);
  const end = dateOffset(start, 6);
  const sessions = inRange(data.sessions, start, end);
  const days = new Set(sessions.map(session => session.date)).size;

  const partSets = countPartSets(data, sessions);
  return {
    days, partSets,
    marks: marksInRange(data, start, end)
  };
}

/** @param {Data} data @param {string} today */
export function calendar(data, today, weeks = 12) {
  const start = weekStart(today);
  return marksInRange(data, dateOffset(start, -7 * (weeks - 1)), dateOffset(start, 6));
}

function average(entries, key) {
  const values = entries.filter(entry => entry[key] !== null);
  return values.length === 0
    ? null
    : values.reduce((sum, entry) => sum + entry[key], 0) / values.length;
}

/** @param {Body[]} body @param {string} date @param {'kg'|'waist'} key */
export function bodyAvg7(body, date, key) {
  return average(inRange(body, dateOffset(date, -6), date), key);
}

/** @param {Data} data */
export function totalDays(data) {
  return new Set(data.sessions.map(session => session.date)).size;
}

/** @param {Data} data @param {string} today */
export function feed(data, today) {
  const current = { ...data, sessions: data.sessions.filter(session => session.date <= today) };
  const [session] = [...current.sessions].sort((a, b) => b.date.localeCompare(a.date));
  if (!session) return [];

  const items = [];
  const events = sessionEvents(current, session.id);
  const sums = totals(current);
  for (const ex of data.exercises) {
    const first = firstSet(current, ex, session);
    if (first) {
      const planned = recordedTarget(current, session.date, first);
      const goal = planned?.target ?? line(current, ex.id, session.date).value;
      if (firstSetResult(current, ex.id, session.date, first).kind === 'clear') {
        items.push({
          id: `clear:${ex.id}:${session.date}`, at: session.date,
          kind: 'clear', text: `${ex.name} ${planned && !planned.line ? '目安' : 'ライン'}${goal}を突破`
        });
      }
    }
    const event = events.find(event => event.exerciseId === ex.id);
    if (event) {
      items.push({
        id: `${event.kind}:${ex.id}:${session.date}`,
        at: session.date, kind: event.kind, text: event.text
      });
    }

    const sum = sums[ex.id] ?? 0;
    const milestone = sum < 100 ? 100 : sum < 500 ? 500 : (Math.floor(sum / 1000) + 1) * 1000;
    if (milestone - sum <= milestone * 0.1) {
      const unit = ex.type === 'time' ? '秒' : '回';
      items.push({
        id: `near:${ex.id}:${milestone}`, at: session.date, kind: 'near',
        text: `累計${ex.name} ${milestone}${unit}まで あと${milestone - sum}${unit}`
      });
    }
  }

  const kinds = ['clear', 'pr', 'load', 'stage', 'near'];
  return kinds.flatMap(kind => {
    const item = items.find(item => item.kind === kind);
    return item ? [item] : [];
  }).sort((a, b) => b.at.localeCompare(a.at));
}

export function mergeFeed(own, posts, seen) {
  const unreadReply = item => item.kind === 'reply' && !seen.includes(item.id);
  return [...own.map(item => ({ ...item, at: item.at.slice(0, 10) })), ...posts]
    .sort((a, b) => Number(unreadReply(b)) - Number(unreadReply(a)) ||
      b.at.localeCompare(a.at));
}

const coachKinds = ['reply', 'nudge', 'weekly', 'finding', 'reading'];

function coachTimestamp(at) {
  return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(at) ? at + 'T00:00:00' : at);
}

export function unreadPosts(posts, seen) {
  return posts.filter(post => coachKinds.includes(post.kind) && !seen.includes(post.id));
}

/** @param {Data} data */
export function coachTimeline(data, posts) {
  const messages = Array.isArray(data.messages) ? data.messages : [];
  return [
    ...posts.filter(post => coachKinds.includes(post.kind)),
    ...messages.map(message => ({ ...message, kind: 'message' })),
    ...(data.reflections ?? []).map(item => ({ ...item, kind: 'reflection' })),
    ...data.sessions.filter(session => session.toCoach === true && session.note.trim())
      .map(session => ({ id: session.id, at: session.date, kind: 'memo', text: session.note }))
  ].sort((a, b) => coachTimestamp(b.at) - coachTimestamp(a.at));
}

/** 新しい順。投稿時刻や既読状態は返信の有無に関係しない。 */
export function unrepliedCoachItems(data, posts) {
  const answered = new Set(posts.flatMap(post =>
    post.kind === 'reply' && Array.isArray(post.ref) ? post.ref.filter(isText) : []));
  return coachTimeline(data, []).filter(item =>
    (item.kind === 'message' || item.kind === 'memo') && !answered.has(item.id));
}

/** @param {string} at @param {Date} now */
export function coachTimeLabel(at, now) {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(at);
  const date = new Date(coachTimestamp(at));
  const elapsed = now.getTime() - date.getTime();
  if (!dateOnly && elapsed >= 0 && elapsed < 60000) return 'いま';
  const day = localDate(date);
  const yesterday = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const label = day === localDate(now) ? '今日' : day === yesterday ? '昨日' :
    Number(day.slice(5, 7)) + '月' + Number(day.slice(8, 10)) + '日';
  if (dateOnly || (label !== '今日' && label !== '昨日')) return label;
  return label + ' ' + date.getHours() + ':' + String(date.getMinutes()).padStart(2, '0');
}

/** @param {Date} now */
export function coachWaitingNote(timeline, now) {
  const own = timeline.find(item => item.kind === 'message' || item.kind === 'memo');
  if (!own || timeline.some(item => coachKinds.includes(item.kind) &&
      coachTimestamp(item.at) > coachTimestamp(own.at))) return null;
  const morning = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 7, 22);
  const when = now < morning ? '今日' : '明日';
  return { id: own.id, text: '返事は' + when + 'の朝 7:22 ごろ届きます' };
}

/** @param {Data} data @param {string} today */
export function consultText(data, today) {
  const start = dateOffset(today, -27);
  const sorted = entries => inRange(entries, start, today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const shortDate = date => date.slice(5).split('-').map(Number).join('/');
  const sections = [
    '自宅で自重とバンド中心に筋トレしています。以下の記録を見て、①伸びている点 ②停滞・偏り ③来週の具体的なメニュー提案 を短く教えてください。'
  ];
  const sessions = sorted(data.sessions);
  if (sessions.length > 0) {
    const lines = ['【記録】'];
    for (const session of sessions) {
      lines.push(`${shortDate(session.date)}${session.light ? ' 軽め' : ''}`);
      const ids = [...new Set(session.sets.map(set => set.exerciseId))];
      for (const id of ids) {
        const ex = data.exercises.find(ex => ex.id === id);
        const sets = session.sets.filter(set => set.exerciseId === id);
        const groups = [];
        for (const set of sets) {
          const prefix = ex.type === 'band'
            ? data.bands.find(band => band.id === set.bandId)?.name ?? 'なし'
            : ex.type === 'weight' ? `${set.kg ?? 0}kg` : '';
          const previous = groups[groups.length - 1];
          if (previous && previous.prefix === prefix) {
            previous.values.push(value(ex, set));
          } else {
            groups.push({ prefix, values: [value(ex, set)] });
          }
        }
        const values = groups.map(group =>
          `${group.prefix ? `${group.prefix} ` : ''}${group.values.join('・')}`).join(' / ');
        lines.push(`  ${ex.name}: ${values}${ex.type === 'time' ? '秒' : '回'}`);
      }
      if (session.note) lines.push(`  メモ: ${session.note}`);
    }
    sections.push(lines.join('\n'));
  }

  const skips = sorted(data.skips);
  if (skips.length > 0) {
    sections.push(['【休み】', ...skips.map(skip =>
      `${shortDate(skip.date)} ${skip.reason}`)].join('\n'));
  }

  const body = sorted(data.body);
  if (body.length > 0) {
    sections.push(['【体】', ...body.map(entry =>
      `${shortDate(entry.date)} ${entry.kg.toFixed(1)}kg${entry.waist === null ? '' : ` ウエスト${entry.waist.toFixed(1)}cm`}`
    )].join('\n'));
  }

  sections.push('【負荷アップの目安】\n1セット目が20回（時間は60秒）を超えたら負荷を上げる');
  return sections.join('\n\n');
}

const exerciseTypes = ['reps', 'band', 'time', 'weight'];
const exerciseParts = ['胸', '背中', '脚', '肩', '腕', '体幹', '全身'];
const skipReasons = ['風邪', '疲れ', '予定', 'その他'];

const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const isText = x => typeof x === 'string';
const isNumber = x => typeof x === 'number' && Number.isFinite(x);
const positiveInt = n => Number.isSafeInteger(n) && n > 0;
const variants = ['standard', 'short', 'alt'];

function cleanParts(parts) {
  if (!Array.isArray(parts)) return undefined;
  const valid = [...new Set(parts.filter(part => exerciseParts.includes(part)))];
  // 壊れた回答だけの配列を「違和感なし」に変換しない。
  return valid.length || !parts.length ? valid : undefined;
}

function normalizeCoachFields({ exercises, sessions, settings }) {
  for (const ex of exercises) {
    if (!isText(ex.cue)) delete ex.cue;
    if (!['prefer', 'less', 'avoid'].includes(ex.preference)) delete ex.preference;
  }
  const coach = settings.coach;
  delete settings.coach;
  if (isObject(coach)) {
    const clean = {};
    if (positiveInt(coach.daysPerWeek) && coach.daysPerWeek <= 7) clean.daysPerWeek = coach.daysPerWeek;
    if (positiveInt(coach.minutes) && coach.minutes <= 24 * 60) clean.minutes = coach.minutes;
    const parts = cleanParts(coach.priorityParts);
    if (parts) clean.priorityParts = parts;
    if (Object.keys(clean).length) settings.coach = clean;
  }
  const exerciseIds = new Set(exercises.map(ex => ex.id));
  for (const session of sessions) {
    if (!isText(session.planId)) delete session.planId;
    if (![...variants, 'custom'].includes(session.variant)) delete session.variant;
    const planned = session.planned;
    delete session.planned;
    if (Array.isArray(planned)) {
      const valid = planned.flatMap(item => {
        if (!isObject(item) || !positiveInt(item.target)) return [];
        const ex = exercises.find(e => e.id === item.exerciseId);
        if (!ex || (ex.type === 'weight' && (!isNumber(item.kg) || item.kg < 0)) ||
            (ex.type === 'band' && item.bandId != null && !nonBlank(item.bandId))) return [];
        const goal = { exerciseId: ex.id, target: item.target, ...loadOf(ex, item) };
        if (item.line === true) goal.line = true;
        return [goal];
      });
      if (valid.length) session.planned = valid;
    }
    const feedback = session.feedback;
    delete session.feedback;
    if (!isObject(feedback)) continue;
    const clean = {};
    if (['easy', 'just', 'hard'].includes(feedback.effort)) clean.effort = feedback.effort;
    const parts = cleanParts(feedback.discomfort);
    if (parts) clean.discomfort = parts;
    const joints = cleanJointIds(feedback.jointExercises, exerciseIds);
    if (joints) clean.jointExercises = joints;
    if (Object.keys(clean).length) session.feedback = clean;
  }
}
const isDate = x => isText(x) && /^\d{4}-\d{2}-\d{2}$/.test(x);

/** 不正な要素は除き、重複 id は先勝ちにする。 */
function cleanList(list, normalize, unique = true) {
  const seen = new Set();
  return list.flatMap(entry => {
    const result = isObject(entry) ? normalize(entry) : null;
    if (!result || (unique && seen.has(result.id))) return [];
    seen.add(result.id);
    return [result];
  });
}

function cleanSet(entry, types) {
  const type = types.get(entry.exerciseId);
  if (!type) return null;
  const orNull = x => isNumber(x) ? x : null;
  const result = {
    ...entry,
    reps: orNull(entry.reps), sec: orNull(entry.sec), kg: orNull(entry.kg),
    bandId: isText(entry.bandId) ? entry.bandId : null
  };
  return isNumber(type === 'time' ? result.sec : result.reps) ? result : null;
}

/** アプリが例外なく描画できる構造にそろえる。直せない要素は除く。 */
function normalizeData(result) {
  const exercises = cleanList(result.exercises, entry =>
    isText(entry.id) && isText(entry.name)
      ? {
          ...entry,
          type: exerciseTypes.includes(entry.type) ? entry.type : 'reps',
          part: exerciseParts.includes(entry.part) ? entry.part : '全身',
          nextId: isText(entry.nextId) ? entry.nextId : null,
          archived: entry.archived === true
        }
      : null);
  const types = new Map(exercises.map(ex => [ex.id, ex.type]));
  const normalized = {
    ...result,
    exercises,
    bands: cleanList(result.bands, entry =>
      isText(entry.id) && isText(entry.name) && isNumber(entry.order)
        ? { ...entry, note: isText(entry.note) ? entry.note : '' } : null),
    templates: cleanList(result.templates, entry =>
      isText(entry.id) && isText(entry.name)
        ? {
            ...entry,
            exerciseIds: Array.isArray(entry.exerciseIds)
              ? entry.exerciseIds.filter(id => types.has(id)) : [],
            sets: Number.isInteger(entry.sets) && entry.sets > 0 ? entry.sets : 3
          }
        : null),
    sessions: cleanList(result.sessions, entry =>
      isText(entry.id) && isDate(entry.date)
        ? {
            ...entry,
            light: entry.light === true,
            note: isText(entry.note) ? entry.note : '',
            sets: (Array.isArray(entry.sets) ? entry.sets : []).flatMap(item => {
              const cleaned = isObject(item) ? cleanSet(item, types) : null;
              return cleaned ? [cleaned] : [];
            })
          }
        : null),
    skips: cleanList(result.skips, entry =>
      isDate(entry.date)
        ? { ...entry, reason: skipReasons.includes(entry.reason) ? entry.reason : 'その他' }
        : null, false),
    body: cleanList(result.body, entry =>
      isDate(entry.date) && isNumber(entry.kg)
        ? { ...entry, waist: isNumber(entry.waist) ? entry.waist : null } : null, false),
    settings: {
      ...result.settings,
      restSec: isNumber(result.settings.restSec) && result.settings.restSec > 0
        ? result.settings.restSec : 90
    }
  };
  normalizeCoachFields(normalized);
  for (const session of normalized.sessions) {
    if ('toCoach' in session && typeof session.toCoach !== 'boolean') delete session.toCoach;
  }
  for (const key of ['messages', 'reflections']) {
    if (!(key in result)) continue;
    normalized[key] = Array.isArray(result[key])
      ? cleanList(result[key], entry =>
        isText(entry.id) && isText(entry.at) && isText(entry.text) ? entry : null)
      : [];
  }
  return normalized;
}

/** @param {string} text @returns {Data} */
export function parseImport(text) {
  try {
    const result = JSON.parse(text);
    if (
      result === null ||
      result.version !== 1 ||
      !['exercises', 'bands', 'templates', 'sessions', 'skips', 'body']
        .every(key => Array.isArray(result[key])) ||
      result.settings === null ||
      typeof result.settings !== 'object' ||
      Array.isArray(result.settings)
    ) {
      throw new Error();
    }
    return normalizeData(result);
  } catch {
    throw new Error('読み込めないファイルです');
  }
}

// plan.json は一部だけ壊れていても処方全体を採用しない。
const nonBlank = x => isText(x) && x.trim().length > 0;
const validDay = x => isDate(x) && Number.isFinite(Date.parse(x)) &&
  new Date(x).toISOString().slice(0, 10) === x;
const textList = x => Array.isArray(x) && x.every(nonBlank);

function validPlanExercise(item) {
  if (!isObject(item) || !positiveInt(item.sets)) return false;
  const { exerciseId, newExercise: draft, bandId, kg, target, cue } = item;
  if (exerciseId == null && draft == null) return false;
  if (draft != null && (!isObject(draft) || !nonBlank(draft.name) ||
      (draft.id !== undefined && !nonBlank(draft.id)) ||
      !exerciseTypes.includes(draft.type) || !exerciseParts.includes(draft.part))) return false;
  return (exerciseId == null || nonBlank(exerciseId)) &&
    (bandId == null || nonBlank(bandId)) && (kg == null || (isNumber(kg) && kg >= 0)) &&
    (target == null || positiveInt(target)) && (cue === undefined || isText(cue)) &&
    (item.focus === undefined || isText(item.focus));
}

export function parsePlan(text) {
  let plan;
  try {
    plan = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(plan) || plan.version !== 1 || !nonBlank(plan.id) ||
      !nonBlank(plan.generatedAt) ||
      (plan.onePerPart !== undefined && typeof plan.onePerPart !== 'boolean') ||
      (plan.basedOnUpdatedAt !== undefined && !isText(plan.basedOnUpdatedAt)) ||
      (plan.reviewOn !== undefined && !validDay(plan.reviewOn))) return null;
  const { phase, priority, exercises, review } = plan;
  if (!isObject(phase) || !validDay(phase.start) || !validDay(phase.end) ||
      phase.start > phase.end || !nonBlank(phase.goal) || !isObject(phase.weeklySets) ||
      !Object.entries(phase.weeklySets).every(([part, count]) =>
        exerciseParts.includes(part) && Number.isSafeInteger(count) && count >= 0) ||
      (phase.stages !== undefined && !textList(phase.stages))) return null;
  if (!Array.isArray(priority) || !priority.every(part => exerciseParts.includes(part)) ||
      !Array.isArray(exercises) || !exercises.length || !exercises.every(validPlanExercise)) return null;
  if (review !== undefined && (!isObject(review) || !nonBlank(review.decision) ||
      !nonBlank(review.reason) || (review.refs !== undefined && !textList(review.refs)) ||
      (review.principles !== undefined && !textList(review.principles)))) return null;

  plan.priority = [...new Set(priority)];
  for (const item of exercises) {
    if (item.newExercise) item.newExercise.name = item.newExercise.name.trim();
  }
  return plan;
}

function weekToDate(data, today, { weekStartsMonday = true } = {}) {
  const start = weekStartsMonday ? weekStart(today) : dateOffset(weekStart(dateOffset(today, 1)), -1);
  return inRange(data.sessions, start, today);
}

export function weeklyPartSets(data, today, { includeLight = true, ...options } = {}) {
  const sessions = weekToDate(data, today, options);
  return countPartSets(data, includeLight ? sessions : sessions.filter(s => !s.light));
}

function countPartSets(data, sessions) {
  const byId = new Map(data.exercises.map(ex => [ex.id, ex.part]));
  const result = {};
  for (const session of sessions) {
    for (const set of session.sets) {
      const part = byId.get(set.exerciseId);
      if (part) result[part] = (result[part] ?? 0) + 1;
    }
  }
  return result;
}

export function phaseProgress(plan, today) {
  if (!plan?.phase) return null;
  const { start, end } = plan.phase;
  const week = day => Math.floor((Date.parse(day) - Date.parse(start)) / (7 * 86400000)) + 1;
  const totalWeeks = week(end);
  const label = day => day.slice(5).split('-').map(Number).join('/');
  return {
    currentWeek: Math.max(0, Math.min(totalWeeks, week(today))), totalWeeks,
    periodLabel: `${label(start)} 〜 ${label(end)}`,
    status: today < start ? 'upcoming' : today > end ? 'ended' : 'active'
  };
}

export const COACH_PRINCIPLES = {
  research: [
    {
      id: 'acsm-2026', title: 'ACSM 指針（2026）',
      url: 'https://pubmed.ncbi.nlm.nih.gov/41843416/',
      text: '健康な成人には主要筋群を週2日以上鍛えることを勧めています。筋肥大の目安は筋群ごとに週10セット前後で、それより少なくても効果は期待できます。'
    },
    {
      id: 'pelland-2026', title: 'Pelland ほか（2026）',
      url: 'https://pubmed.ncbi.nlm.nih.gov/41343037/',
      text: '筋トレの研究をまとめると、週の総量が多いほど平均的な伸びは大きく、追加の1セットによる上積みは小さくなります。週の総量が同じなら、頻度による筋肥大の差は小さくなります。'
    },
    {
      id: 'plotkin-2022', title: 'Plotkin ほか（2022）',
      url: 'https://pubmed.ncbi.nlm.nih.gov/36199287/',
      text: '経験者が脚を鍛えた8週間の試験では、重さを増やした群と回数を増やした群の両方で筋肉の成長が見られました。'
    },
    {
      id: 'schoenfeld-2019', title: 'Schoenfeld ほか（2019）',
      url: 'https://pubmed.ncbi.nlm.nih.gov/30153194/',
      text: '経験者の男性が各種目を1・3・5セット行う群に分かれた試験では、上腕や太ももの一部でセット数の多い群のほうが筋厚の増加が大きくなりました。'
    },
    {
      id: 'kikuchi-2017', title: 'Kikuchi・Nakazato（2017）',
      url: 'https://pubmed.ncbi.nlm.nih.gov/29541130/',
      text: '若い男性の8週間の試験では、低負荷のベンチプレスに負荷を合わせた腕立て伏せでも、胸と上腕三頭筋の筋厚が増えました。'
    },
    {
      id: 'kubo-2019', title: 'Kubo ほか（2019）',
      url: 'https://pubmed.ncbi.nlm.nih.gov/31230110/',
      text: '男性が10週間スクワットを行うと、太もも前の筋体積が増え、深くしゃがむ群でお尻の伸びが大きくなりました。もも裏には明らかな増加が見られませんでした。'
    },
    {
      id: 'morton-2018', title: 'Morton ほか（2018）',
      url: 'https://pubmed.ncbi.nlm.nih.gov/28698222/',
      text: '筋トレを行う健康な成人の研究では、除脂肪量を増やすためのたんぱく質は食事を含めて1日体重1kgあたり約1.6gが一つの目安です。必達量ではありません。'
    }
  ],
  safety: {
    title: '厚生労働省「身体活動・運動を安全に行うためのポイント」',
    url: 'https://kennet.mhlw.go.jp/information/exercise/s-00-008',
    text: '発熱や強い不調がある日は休みます。運動中に胸痛・ふらつき・冷や汗・強い関節痛があればすぐに中止し、別の種目でも続けません。'
  },
  rules: [
    '週のセット数は計画ごとに決めます。軽めの日もセット数に含めます。',
    '胸と肩は別の日に分けます。もも裏は膝を曲げる種目や股関節を伸ばす種目で補います。',
    '通常日の1セット目が20回、時間の種目は60秒に達したら負荷を見直します。',
    '違和感を記録した部位は、この端末で次回の候補から外します。'
  ]
};

function loadOf(ex, set) {
  return {
    bandId: ex.type === 'band' ? set.bandId ?? null : null,
    kg: ex.type === 'weight' ? set.kg ?? null : null
  };
}

// バンドの強さの順番を変えても、同一負荷かどうかは ID で判定する。
export function sameLoad(ex, a, b) {
  if (ex.type === 'band') return a.bandId === b.bandId;
  if (ex.type === 'weight') return a.kg === b.kg;
  return true;
}

function firstRecords(data, ex, today) {
  if (!ex) return [];
  // 時刻は記録されない。分割日は最初に保存された通常セッションの1セット目だけを使う。
  const days = new Map();
  for (const session of data.sessions) {
    const { date } = session;
    if (session.light !== false || date > today || days.has(date)) continue;
    const set = firstSet(data, ex, session);
    if (set) days.set(date, { date, set, value: value(ex, set), session });
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function loadLabel(data, ex, set) {
  if (ex.type === 'weight') return set.kg == null ? '重量未記録' : set.kg + 'kg';
  if (ex.type === 'band') return data.bands.find(b => b.id === set.bandId)?.name ?? 'バンド未登録';
  return '自重';
}

export function exerciseProgressComparison(data, exerciseId, today) {
  const ex = data.exercises.find(e => e.id === exerciseId);
  const records = firstRecords(data, ex, today);
  const latest = records.at(-1);
  if (!latest) return null;
  const points = records.filter(r => sameLoad(ex, r.set, latest.set))
    .map(({ date, value }) => ({ date, value }));
  // 記録が途絶えた期間を比較期間に含めない。最新の実施日から4週間前に最も近い日を使う。
  const cutoff = dateOffset(latest.date, -21);
  const reference = Date.parse(dateOffset(latest.date, -28));
  const distance = r => Math.abs(Date.parse(r.date) - reference);
  const earliest = dateOffset(latest.date, -45);
  const month = points.filter(r => earliest <= r.date && r.date <= cutoff)
    .sort((a, b) => distance(a) - distance(b))[0];
  const from = month ?? (points.length > 1 ? points[0] : null);
  return {
    kind: month ? 'month' : from ? 'since' : 'first',
    fromDate: from?.date ?? null, toDate: latest.date,
    fromValue: from?.value ?? null, toValue: latest.value,
    delta: from ? latest.value - from.value : null,
    loadLabel: loadLabel(data, ex, latest.set), points
  };
}

export function latestLoadTransfer(data, exerciseId, today) {
  const ex = data.exercises.find(e => e.id === exerciseId);
  const records = firstRecords(data, ex, today);
  if (!records.length) return null;
  const strength = record => ex.type === 'band'
    ? data.bands.find(b => b.id === record.set.bandId)?.order
    : ex.type === 'weight' ? record.set.kg : null;
  for (let i = records.length - 1; i > 0; i--) {
    const from = records[i - 1], to = records[i];
    const before = strength(from), after = strength(to);
    if (isNumber(before) && isNumber(after) && after > before) {
      return {
        fromDate: from.date, toDate: to.date,
        fromLoadLabel: loadLabel(data, ex, from.set), toLoadLabel: loadLabel(data, ex, to.set),
        fromValue: from.value, toValue: to.value
      };
    }
  }
  // 次段階の初回より前に、リンク元の実績がある場合だけ移行として扱う。
  const to = records[0];
  const previous = data.exercises.filter(e => e.nextId === exerciseId)
    .map(e => ({ ex: e, record: firstRecords(data, e, dateOffset(to.date, -1)).at(-1) }))
    .filter(item => item.record)
    .sort((a, b) => b.record.date.localeCompare(a.record.date))[0];
  if (!previous) return null;
  return {
    fromDate: previous.record.date, toDate: to.date,
    fromLoadLabel: previous.ex.name, toLoadLabel: ex.name,
    fromValue: previous.record.value, toValue: to.value
  };
}

export function resolvePlanExercise(data, item, { includeArchived = false } = {}) {
  const draft = item.newExercise;
  const id = item.exerciseId ?? draft?.id;
  const draftName = draft?.name.trim();
  const generated = !id && draftName
    ? 'coach_' + Array.from(draftName, c => c.codePointAt(0).toString(16)).join('_') : null;
  // 本人が再登録した現役の同名種目を優先。改名・削除後も元の自動 ID を別 ID で作り直さない。
  const existing = data.exercises.find(e => e.id === id) ??
    (draft && (data.exercises.find(e => !e.archived && e.name.trim() === draftName) ??
      data.exercises.find(e => e.id === generated || e.name.trim() === draftName)));
  if ((!includeArchived && existing?.archived) || (!existing && !draft)) return null;
  const name = existing?.name ?? draftName;
  const exerciseId = existing?.id ?? id ?? generated;
  const { part, type } = existing ?? draft;
  const cue = item.cue ?? existing?.cue ?? '';
  return {
    exerciseId, name, part, type, cue, focus: item.focus ?? '', isNew: !existing,
    newExercise: existing ? null : { id: exerciseId, name, part, type, cue, archived: false, nextId: null }
  };
}

function cleanJointIds(ids, known) {
  if (!Array.isArray(ids)) return undefined;
  const valid = [...new Set(ids.filter(id => nonBlank(id) && known.has(id)))];
  return valid.length || !ids.length ? valid : undefined;
}

// 部位と種目は別々に、直近の明示回答（解除の [] を含む）を使う。
export function exerciseExclusions(data, today) {
  const known = new Set(data.exercises.map(ex => ex.id));
  let partDate = '', jointDate = '', avoidParts = [], jointExercises = [];
  for (const { date, feedback } of data.sessions) {
    if (!feedback || date > today) continue;
    const parts = cleanParts(feedback.discomfort);
    const ids = cleanJointIds(feedback.jointExercises, known);
    if (parts && date >= partDate) {
      partDate = date;
      avoidParts = parts;
    }
    if (ids && date >= jointDate) {
      jointDate = date;
      jointExercises = ids;
    }
  }
  return { avoidParts, jointExercises };
}

export function availableExercise(ex, { avoidParts = [], jointExercises = [] }) {
  return ex && !ex.archived && ex.preference !== 'avoid' &&
    !avoidParts.includes(ex.part) && !jointExercises.includes(ex.id);
}

function preferenceRank(ex) {
  return ex?.preference === 'prefer' ? -1 : ex?.preference === 'less' ? 1 : 0;
}

export function swapCandidates(data, exerciseId, options = {}) {
  const source = data.exercises.find(ex => ex.id === exerciseId) ?? options.source;
  if (!source) return [];
  const exclusions = { ...exerciseExclusions(data, options.today ?? '9999-12-31'), ...options };
  const excluded = new Set([exerciseId, ...(options.excludeIds ?? [])]);
  return data.exercises.filter(ex => ex.part === source.part && !excluded.has(ex.id) &&
    availableExercise(ex, exclusions) && (ex.type !== 'band' || data.bands.length))
    .sort((a, b) => preferenceRank(a) - preferenceRank(b));
}

function menuHistory(data, today, counts) {
  const yesterday = dateOffset(today, -1);
  const byId = new Map(data.exercises.map(ex => [ex.id, ex.part]));
  const last = new Map(), lastPart = new Map(), workedYesterday = new Set(), workedToday = new Set();
  for (const { date, sets } of data.sessions) {
    if (date > today) continue;
    for (const { exerciseId } of sets) {
      const part = byId.get(exerciseId);
      if (!part) continue;
      if (date === yesterday) workedYesterday.add(part);
      if (date === today) workedToday.add(part);
      if (date > (last.get(exerciseId) ?? '')) last.set(exerciseId, date);
      if (date > (lastPart.get(part) ?? '')) lastPart.set(part, date);
    }
  }
  return { counts, last, lastPart, workedYesterday, workedToday };
}

function partRank(part, { counts, workedYesterday, lastPart }, goal, priority) {
  const done = counts[part] ?? 0;
  const rank = priority.indexOf(part);
  return {
    part, reached: goal != null && done >= goal,
    workedYesterday: workedYesterday.has(part),
    ratio: goal ? done / goal : done,
    priority: rank < 0 ? Infinity : rank,
    last: lastPart.get(part) ?? ''
  };
}

function compareParts(a, b) {
  return a.reached - b.reached || a.workedYesterday - b.workedYesterday ||
    a.ratio - b.ratio || a.priority - b.priority || a.last.localeCompare(b.last);
}

// 計画外では実績ありの古い順を優先。同日・未実施同士は相性順にする。
function compareRegisteredMoves(a, b, last) {
  const aDate = last.get(a.id) ?? '', bDate = last.get(b.id) ?? '';
  return Boolean(bDate) - Boolean(aDate) || aDate.localeCompare(bDate) || preferenceRank(a) - preferenceRank(b);
}

function provisionalGroups(data, exclusions, history, plan) {
  const { daysPerWeek = 3, priorityParts = [] } = data.settings.coach ?? {};
  const { last } = history;

  const groups = new Map(), advanced = new Set();
  for (const ex of data.exercises) {
    if (!ex.archived && ex.nextId && ex.nextId !== ex.id) advanced.add(ex.nextId);
    if (!availableExercise(ex, exclusions) || (ex.type === 'band' && !data.bands.length)) continue;
    if (!groups.has(ex.part)) groups.set(ex.part, []);
    groups.get(ex.part).push(ex);
  }

  function compareMoves(a, b) {
    const aDate = last.get(a.id) ?? '', bDate = last.get(b.id) ?? '';
    return preferenceRank(a) - preferenceRank(b) || bDate.localeCompare(aDate) ||
      (aDate ? 0 : advanced.has(a.id) - advanced.has(b.id));
  }
  // 有効な計画の別メニューを補う場合は、その計画の週間目標と優先順位を使う。
  const ranked = [];
  for (const [part, moves] of groups) {
    const goal = plan ? plan.phase.weeklySets[part] : 3 * (priorityParts.includes(part) ? daysPerWeek : 1);
    if (goal === 0) continue;
    // 計画外の別メニューでは、実績のある部位に未実施の上位種目を自動で出さない。
    const rotate = plan?.onePerPart === true && history.lastPart.has(part);
    const eligible = rotate ? moves.filter(ex => last.has(ex.id)) : moves;
    if (!eligible.length) continue;
    eligible.sort(rotate ? (a, b) => compareRegisteredMoves(a, b, last) : compareMoves);
    ranked.push({ ...partRank(part, history, goal, plan?.priority ?? priorityParts), moves: eligible });
  }
  ranked.sort(compareParts);
  // 双方に同じ名前しかない場合だけ、順位の低い部位を候補枠から外す。
  const singleNames = new Set();
  return ranked.filter(({ moves }) => {
    const name = moves[0].name.trim();
    if (moves.some(move => move.name.trim() !== name)) return true;
    if (singleNames.has(name)) return false;
    singleNames.add(name);
    return true;
  });
}

function missingPlanBand(data, ex, item) {
  return ex.type === 'band' && item.bandId != null && !data.bands.some(b => b.id === item.bandId);
}

function planCandidates(data, plan, exclusions, history) {
  const rotate = plan.onePerPart === true;
  const byId = new Map(data.exercises.map(ex => [ex.id, ex]));
  const ids = new Set(), names = new Set();
  const candidates = [];
  const slots = new Map();
  for (const item of plan.exercises) {
    // ローテーションでは使えない種目も部位の代替候補を探すために残す。
    const ex = resolvePlanExercise(data, item, { includeArchived: rotate });
    if (!ex || exclusions.avoidParts.includes(ex.part) || ids.has(ex.exerciseId) || names.has(ex.name.trim())) continue;
    const missingBand = missingPlanBand(data, ex, item) || (rotate && ex.type === 'band' && !data.bands.length);
    if (missingBand && !rotate) continue;
    const goal = plan.phase.weeklySets[ex.part];
    if (goal === 0) continue;
    if (!missingBand && !byId.get(ex.exerciseId)?.archived) {
      ids.add(ex.exerciseId);
      names.add(ex.name.trim());
    }
    const slot = { ex, item, missingBand, ...partRank(ex.part, history, goal, plan.priority) };
    if (!slots.has(ex.part)) slots.set(ex.part, []);
    slots.get(ex.part).push(slot);
    candidates.push(slot);
  }
  // 部位間の順番を保ち、ローテーションでは未実施・最終実施日が古い順、同日なら相性順に詰める。
  for (const group of slots.values()) {
    const eligible = group.filter(({ ex, missingBand }) => !missingBand &&
      (ex.isNew || availableExercise(byId.get(ex.exerciseId), exclusions)));
    const rank = c => preferenceRank(byId.get(c.ex.exerciseId));
    const last = c => history.last.get(c.ex.exerciseId) ?? '';
    eligible.sort((a, b) => (rotate && last(a).localeCompare(last(b))) || rank(a) - rank(b));
    if (!eligible.length) {
      // 計画内に代わりがなければ登録種目で補う。負荷・目安は引き継がない。
      const options = rotate
        ? { ...exclusions, source: group[0].ex, excludeIds: group.map(c => c.ex.exerciseId) }
        : exclusions;
      const swaps = swapCandidates(data, group[0].ex.exerciseId, options);
      if (rotate) swaps.sort((a, b) => compareRegisteredMoves(a, b, history.last));
      for (const other of rotate ? swaps : swaps.slice(0, 1)) {
        const item = { exerciseId: other.id, sets: group[0].item.sets };
        eligible.push({ ex: resolvePlanExercise(data, item), item });
      }
    }
    const ordered = eligible.map(({ ex, item }) => ({ ex, item }));
    group.forEach((slot, i) => Object.assign(slot, ordered[i] ?? { ex: null }));
    // 計画の枠を超える代替候補も時間・同名の判定まで残す。
    for (const extra of ordered.slice(group.length)) candidates.push({ ...group[0], ...extra });
  }
  return candidates.filter(c => c.ex).sort(compareParts);
}

function dailyPrescription(data, { ex, item }, today) {
  const id = ex.exerciseId;
  let last = ex.isNew ? null : recent(data, id, today, 1)[0];
  if (ex.type === 'band' && last) {
    const registered = new Set(data.bands.map(b => b.id));
    const usable = session => registered.has(session.sets.find(s => s.exerciseId === id)?.bandId);
    if (!usable(last)) {
      // 削除済みバンドの記録は負荷にも目安の計算にも使わない。
      const sessions = recent(data, id, today, Infinity).filter(usable);
      data = { ...data, sessions };
      last = sessions[0];
    }
  }
  const previous = last?.sets.filter(s => s.exerciseId === id) ?? [];
  const initial = previous[0] ?? {};
  const load = loadOf(ex, {
    kg: item.kg ?? initial.kg ?? 5,
    bandId: ex.type === 'band' ? item.bandId ?? initial.bandId ?? nextBand(data, -Infinity)?.id : null
  });
  const comparable = previous.length && sameLoad(ex, initial, load);
  const first = item.target ?? (comparable ? line(data, id, today).value ?? value(ex, initial)
    : ex.type === 'time' ? 30 : 10);
  const targetAt = index => {
    const set = previous[index];
    return index && set && sameLoad(ex, set, load) && value(ex, set) > 0
      ? Math.min(first, value(ex, set)) : first;
  };
  return { load, targetAt };
}

export function replacementPrescription(data, exerciseId, sets, today, plan) {
  const item = plan?.exercises.find(item => {
    const ex = resolvePlanExercise(data, item);
    return ex?.exerciseId === exerciseId && !missingPlanBand(data, ex, item);
  }) ?? {};
  const ex = resolvePlanExercise(data, { exerciseId, cue: item.cue, focus: item.focus });
  const { load, targetAt } = dailyPrescription(data, { ex, item }, today);
  return { ...ex, load, sets, targets: Array.from({ length: sets }, (_, i) => targetAt(i)) };
}

// 開始時の配列は判定用に残す。極端な差でも一度の補正は3回・15秒まで。
export function adjustRemainingTargets(ex, plannedTargets, firstSetValue, sameLoadUsed) {
  const step = ex.type === 'time' ? 5 : 1;
  const diff = firstSetValue - plannedTargets[0];
  if (!sameLoadUsed || !isNumber(firstSetValue) || !isNumber(diff) || Math.abs(diff) < step * 2) return plannedTargets;
  const delta = Math.sign(diff) * step * Math.min(3, Math.round(Math.abs(diff) / (2 * step)));
  return plannedTargets.map((target, i) => i === 0 ? target :
    Math.max(step, Math.min(step === 5 ? 600 : 200, target + delta)));
}

// 初回選定と入れ替えで同じ時間枠を使う。サーキットでも実施済みの枠を先に確保する。
export function fitDailyPlan(items, variant, settings, completed = []) {
  const minutes = settings.coach?.minutes ?? 30;
  const budget = (variant === 'short' ? Math.min(10, minutes) : minutes) * 60;
  let seconds = 0;
  const counts = items.map(item => Math.min(item.sets,
    completed.filter(set => set.exerciseId === item.exerciseId).length));
  function cost(item, index) {
    const target = item.targets[index];
    return Math.max(60, item.type === 'time' ? target : target * 3) + (seconds ? settings.restSec : 0);
  }
  items.forEach((item, index) => {
    for (let i = 0; i < counts[index]; i++) seconds += cost(item, i);
  });
  function fill(item, index, limit = item.sets) {
    while (counts[index] < Math.min(limit, item.sets)) {
      const extra = cost(item, counts[index]);
      if (seconds + extra > budget) break;
      seconds += extra;
      counts[index]++;
    }
  }
  if (variant === 'short') {
    // 完了分も各ラウンドの枠に含める。入れ替え後も最大2種目・各2セット。
    for (const limit of [1, 2]) {
      items.slice(0, 2).forEach((item, i) => fill(item, i, limit));
    }
  } else {
    items.forEach((item, i) => fill(item, i));
  }
  const exercises = items.flatMap((item, index) => {
    const sets = counts[index];
    return sets ? [{ ...item, sets, targets: item.targets.slice(0, sets) }] : [];
  });
  return { exercises, estimatedMinutes: Math.ceil(seconds / 60) };
}

function dailyItem(data, candidate, today, variant) {
  const { ex, item } = candidate;
  const { load, targetAt } = dailyPrescription(data, candidate, today);
  // 最短でも1セット1分。外部計画の巨大なセット数を配列に展開しない。
  const sets = Math.min(item.sets, variant === 'short' ? 2 : data.settings.coach?.minutes ?? 30);
  return { ...ex, sets, load, targets: Array.from({ length: sets }, (_, i) => targetAt(i)) };
}

function fitProvisional(data, groups, today, variant) {
  return fitOnePerPart(data, groups, variant, move => {
    const item = { exerciseId: move.id, sets: 3 };
    return dailyItem(data, { ex: resolvePlanExercise(data, item), item }, today, variant);
  });
}

function fitOnePerPart(data, [first = [], second = []], variant, prescribe) {
  // 先の部位のセットと休憩を含め、1セットでも入った時点でその部位を確定する。
  let duplicate;
  function firstFit(moves, before = [], after = []) {
    const usedName = (before[0] ?? after[0])?.name.trim();
    for (const move of moves) {
      const item = prescribe(move);
      if (item.name.trim() === usedName) {
        duplicate ??= item;
        continue;
      }
      const items = [...before, item, ...after];
      const result = fitDailyPlan(items, variant, data.settings);
      if (result.exercises.length === items.length) return result;
    }
  }
  const one = firstFit(first) ?? fitDailyPlan([], variant, data.settings);
  const both = firstFit(second, one.exercises);
  if (both) return both;
  // 後の部位が同名種目しか使えない場合、先の部位を替えて両方入るときだけ採用する。
  return duplicate ? firstFit(first, [], [duplicate]) ?? one : one;
}

const conflictingPart = { 胸: '肩', 肩: '胸' };

function chooseParts(ranked) {
  const first = ranked[0]?.part;
  const second = ranked.find(item => item.part !== first)?.part;
  const skipped = second && second === conflictingPart[first] ? second : null;
  // 干渉を避けるためだけに週目標を達成済みの部位を追加しない。
  const partner = skipped
    ? ranked.find(({ part, reached }) => !reached && part !== first && part !== skipped)?.part
    : second;
  return { chosen: [first, partner].filter(Boolean), skipped };
}

function fitMenu(data, plan, today, variant, exclusions, history) {
  // 干渉や時間制限で標準に入らなかった部位は、別部位の候補に残す。
  if (variant === 'alt') {
    const standard = fitMenu(data, plan, today, 'standard', exclusions, history);
    exclusions = { ...exclusions, avoidParts: [...exclusions.avoidParts, ...standard.exercises.map(e => e.part)] };
  }
  const candidates = plan ? planCandidates(data, plan, exclusions, history) : [];
  if (!plan || (variant === 'alt' && !candidates.length)) {
    const groups = provisionalGroups(data, exclusions, history, plan);
    const { chosen, skipped } = chooseParts(groups);
    const selected = groups.filter(group => chosen.includes(group.part)).map(group => group.moves);
    return { ...fitProvisional(data, selected, today, variant), skipped };
  }
  const { chosen: chosenParts, skipped } = chooseParts(candidates);
  if (plan.onePerPart === true || (skipped && chosenParts.length === 1)) {
    const groups = chosenParts.map(part => candidates.filter(c => c.ex.part === part));
    const fit = fitOnePerPart(data, groups, variant, candidate => dailyItem(data, candidate, today, variant));
    return { ...fit, skipped };
  }
  // 同じ部位の2種目目より、もう一方の部位の1種目目を先にする。
  const selected = candidates.filter(c => chosenParts.includes(c.ex.part));
  const first = chosenParts.map(part => selected.find(c => c.ex.part === part));
  const ordered = [...new Set([...first, ...selected])];
  if (variant === 'short') ordered.splice(2);
  const fit = fitDailyPlan(ordered.map(c => dailyItem(data, c, today, variant)), variant, data.settings);
  return { ...fit, skipped };
}

// 表示・記録開始・終了判定でこの結果を共有し、記録中に再計算しない。
export function buildDailyPlan(data, remotePlan, today, options = {}) {
  const variant = variants.includes(options.variant) ? options.variant : 'standard';
  const exclusions = exerciseExclusions(data, today);
  const avoidParts = cleanParts(options.avoidParts) ?? exclusions.avoidParts;
  const jointExercises = cleanJointIds(options.jointExercises, new Set(data.exercises.map(ex => ex.id))) ?? exclusions.jointExercises;
  const counts = weeklyPartSets(data, today, { weekStartsMonday: options.weekStartsMonday });
  const phase = phaseProgress(remotePlan, today);
  const active = phase?.status === 'active';
  const plan = active ? remotePlan : null;
  const status = active ? 'ready' : phase?.status ?? 'waiting';
  const history = menuHistory(data, today, counts);
  // 当日の干渉は自動選定のみ。保存メニューの検証に使う違和感の回答には混ぜない。
  const conflicts = [...history.workedToday].map(part => conflictingPart[part]).filter(Boolean);
  const { exercises, estimatedMinutes, skipped } = fitMenu(data, plan, today, variant,
    { avoidParts: [...avoidParts, ...conflicts], jointExercises }, history);
  const parts = [...new Set(exercises.map(ex => ex.part))];
  const facts = parts.map(part => `${part}が${counts[part] ?? 0}セット`).join('、');
  const excluded = avoidParts.length ? `${avoidParts.join('・')}を除外しています。` : '';
  const weekly = parts.every(part => !counts[part])
    ? `今週は${parts.join('・')}${parts.length > 1 ? 'ともに' : 'が'}未実施です。`
    : `今週は${facts}です。`;
  const split = skipped ? '胸と肩は負担が重なるため、別の日に分けます。' : '';
  const reason = excluded + (!parts.length ? '今日の条件に合う種目はありません。'
    : weekly + split + (parts.length === 1 ? `今日は${parts[0]}に集中します。` : ''));
  return {
    planId: active ? plan.id : null, status, variant, light: false, avoidParts, jointExercises,
    exercises, reason, estimatedMinutes
  };
}

function coachingWeek(data, plan, today, options) {
  const sessions = weekToDate(data, today, options).filter(s => s.sets.length);
  const days = new Set(sessions.map(s => s.date)).size;
  const total = sessions.reduce((sum, s) => sum + s.sets.length, 0);
  let text = `今週は${days}日、計${total}セットです。`;
  if (phaseProgress(plan, today)?.status !== 'active') return text;
  const counts = countPartSets(data, sessions);
  const done = [], remaining = [];
  for (const [part, goal] of Object.entries(plan.phase.weeklySets)) {
    if (!goal) continue;
    const left = goal - (counts[part] ?? 0);
    if (left <= 0) done.push(part);
    else remaining.push(`${part}があと${left}セット`);
  }
  if (done.length) text += `${done.join('・')}は週目標を達成しました。`;
  if (remaining.length) text += `週目標まで${remaining.join('、')}です。`;
  return text;
}

function coachingHighlight(data, session, ex) {
  const sets = session.sets.filter(s => s.exerciseId === ex.id);
  const first = sets[0], current = value(ex, first);
  const unit = ex.type === 'time' ? '秒' : '回';
  const name = ex.name;
  const result = (priority, headline, detail) => ({ priority, headline, detail });
  const description = `${name}は${sets.length}セット、1セット目は${loadLabel(data, ex, first)}で${current}${unit}でした。`;
  if (session.light) return result(0, '今日は軽めのメニューで調整しました。', description);

  const pastSets = data.sessions.filter(s => s.id !== session.id && s.date <= session.date)
    .flatMap(s => s.sets.filter(set => set.exerciseId === ex.id));
  if (!pastSets.length) return result(3, `${name}の初回記録ができました。`, description);

  const records = firstRecords(data, ex, dateOffset(session.date, -1));
  let increase;
  // 最高負荷は実施できたセットで判定。重量未記録や削除済みバンドをゼロ扱いしない。
  if (ex.type === 'weight' || ex.type === 'band') {
    const strength = set => ex.type === 'weight' ? set.kg : data.bands.find(b => b.id === set.bandId)?.order;
    const strongest = list => list.reduce((best, s) => isNumber(strength(s)) &&
      (!best || strength(s) > strength(best)) ? s : best, null);
    const completed = set => value(ex, set) > 0;
    const past = pastSets.filter(completed);
    const before = strongest(past), best = strongest(sets.filter(completed));
    if (before && best && strength(best) > strength(before) && past.every(s => isNumber(strength(s)))) {
      return result(6, `${name}で${ex.type === 'weight' ? '最高重量' : 'バンドの強さ'}を更新しました。`,
        `これまでの${loadLabel(data, ex, before)}から${loadLabel(data, ex, best)}に負荷を上げ、${value(ex, best)}${unit}できました。`);
    }
    const last = records.at(-1)?.set;
    if (!isNumber(strength(first))) return result(1, `${name}を${sets.length}セット実施しました。`, description);
    if (current > 0 && last && completed(last) && isNumber(strength(last)) && strength(first) > strength(last)) {
      increase = result(4, `${name}で前回より負荷を上げました。`,
        `1セット目は前回の${loadLabel(data, ex, last)}から${loadLabel(data, ex, first)}に上げて${current}${unit}できました。`);
    }
  }

  const previous = records.findLast(r => sameLoad(ex, first, r.set));
  const planned = session.planned?.find(p => p.exerciseId === ex.id);
  const clear = firstSetResult(data, ex.id, session.date, first, planned).kind === 'clear';
  const target = clear ? planned?.target ?? line(data, ex.id, session.date).value : null;
  const goal = planned && !planned.line ? '目安' : 'ライン';
  const change = previous && previous.value !== current
    ? `同じ負荷で、1セット目は前回の${previous.value}${unit}から今回${current}${unit}になりました。` : description;
  if (previous && current > previous.value) {
    return result(5, `${name}の1セット目が${current - previous.value}${unit}伸びました。`,
      change + (clear ? `${goal}の${target}${unit}に到達しました。` : ''));
  }
  if (previous && current === previous.value) {
    const before = previous.session.sets.filter(s => s.exerciseId === ex.id);
    const tail = compareSets(ex, sets.slice(1), before.slice(1));
    if (tail.delta > 0) {
      const range = sets.length === 2 ? '2セット目' : `2〜${sets.length}セット目の合計`;
      return result(4, `${name}は後半が${tail.delta}${unit}伸びました。`,
        `同じ負荷で1セット目は前回と同じ${current}${unit}です。${range}は前回の${tail.previous}${unit}から${tail.total}${unit}に増えました。`);
    }
    if (!clear && !increase) return result(2, `${name}の1セット目は前回と同じ${current}${unit}を維持しました。`, description);
  }
  if (increase) return increase;
  if (clear) return result(4, `${name}の1セット目で${goal}の${target}${unit}に到達しました。`, change);
  return result(1, `${name}を${sets.length}セット実施しました。`, change);
}

/** 保存前・保存後のどちらでも今回分を一度だけ含め、翌日の候補を示す。 */
export function sessionCoaching(data, session, plan, today, options = {}) {
  // 同日の回答は配列の後ろが優先されるため、保存済みなら元の位置を保つ。
  const sessions = data.sessions.filter(s => s.date <= today);
  const index = sessions.findIndex(s => s.id === session.id);
  if (index < 0) sessions.push(session);
  else sessions[index] = session;
  const current = { ...data, sessions };
  const ids = [...new Set(session.sets.map(s => s.exerciseId))];
  const [best] = ids.map(id => data.exercises.find(ex => ex.id === id)).filter(Boolean)
    .map(ex => coachingHighlight(current, session, ex))
    .sort((a, b) => b.priority - a.priority);
  const next = buildDailyPlan(current, plan, dateOffset(today, 1), options);
  const names = next.exercises.map(ex => `${ex.part}の${ex.name}`);
  return {
    headline: best?.headline ?? '今回はセットの記録がありません。',
    detail: best?.detail ?? '記録は0セットです。',
    weekSummary: coachingWeek(current, plan, today, options),
    nextPreview: names.length ? `次回の候補は${names.join('、')}です。` : '現在の条件に合う次回の候補はありません。'
  };
}

/** 実施開始時に確定した1セット目の目安と比較する。履歴のラインは再計算しない。 */
export function plannedFirstSetResult(daily, set) {
  const ex = daily.exercises.find(item => item.exerciseId === set.exerciseId);
  if (!ex || !isNumber(value(ex, set))) return null;
  return targetResult(ex, ex.load, ex.targets[0], set);
}

/** @param {string} s */
export function toBase64Utf8(s) {
  const bytes = new TextEncoder().encode(s);
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return btoa(chunks.join(''));
}

/** @param {string} text */
export function parsePosts(text) {
  let posts;
  try {
    posts = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(posts)) return [];
  const kinds = ['reply', 'nudge', 'weekly', 'finding', 'reading'];
  return posts
    .filter(post => typeof post?.id === 'string' && typeof post.text === 'string' &&
      typeof post.at === 'string' && kinds.includes(post.kind))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 200);
}

/** @param {Data} data */
export function lineHistory(data, exerciseId) {
  const ex = data.exercises.find(ex => ex.id === exerciseId);
  const sessions = data.sessions.filter(session =>
    session.light === false && session.sets.some(set => set.exerciseId === exerciseId));
  const dates = [...new Set(sessions.map(session => session.date))].sort();
  return dates.flatMap(date => {
    const session = sessions.find(session => session.date === date);
    const planned = session.planned?.find(p => p.exerciseId === exerciseId);
    const goal = planned?.target ?? line(data, exerciseId, date).value;
    if (goal === undefined) return [];
    return [{ date, value: goal, load: load(data, ex, planned ?? firstSet(data, ex, session)) }];
  });
}

/** @param {Data} data */
export function setHistory(data, exerciseId) {
  const ex = data.exercises.find(ex => ex.id === exerciseId);
  const days = new Map();
  for (const session of data.sessions) {
    const sets = session.sets.filter(set => set.exerciseId === exerciseId);
    if (!sets.length) continue;
    if (!days.has(session.date)) days.set(session.date, []);
    days.get(session.date).push(...sets);
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, sets]) => ({
    date,
    value: value(ex, sets[0]),
    load: load(data, ex, sets[0]),
    others: sets.slice(1).map(set => value(ex, set))
  }));
}

/** @param {Data} data */
export function clearCount(data, exerciseId) {
  const ex = data.exercises.find(ex => ex.id === exerciseId);
  return data.sessions.filter(session => {
    if (session.light !== false) return false;
    const first = firstSet(data, ex, session);
    return first && firstSetResult(data, exerciseId, session.date, first).kind === 'clear';
  }).length;
}

/** @param {Data} data @param {string} today */
export function weekHeat(data, today) {
  const start = weekStart(today);
  return Array.from({ length: 12 }, (_, i) => {
    const monday = dateOffset(start, (i - 11) * 7);
    return new Set(inRange(data.sessions, monday, dateOffset(monday, 6))
      .map(session => session.date)).size;
  });
}

/** @param {Data} data @param {string} today */
export function menuExercises(data, menu, today) {
  let ids;
  let reproduce = false;
  if (menu?.kind === 'custom') {
    ids = menu.exerciseIds;
  } else if (menu?.kind === 'template') {
    ids = data.templates.find(template => template.id === menu.templateId)?.exerciseIds;
  }
  if (ids === undefined) {
    reproduce = true;
    const [session] = data.sessions
      .filter(session => session.light === false && session.date < today)
      .sort((a, b) => b.date.localeCompare(a.date));
    ids = [...new Set(session?.sets.map(set => set.exerciseId) ?? [])];
  }
  // 「前回と同じ」は前回の内容の再現なので archived も含める。テンプレート・カスタムは除く。
  return ids.filter(id => data.exercises.some(ex => ex.id === id && (reproduce || !ex.archived)));
}

export function recordDelta(entries) {
  const latest = entries.at(-1);
  if (!latest) return null;
  const previous = entries.slice(0, -1).reverse().find(entry => entry.load === latest.load);
  return previous ? latest.value - previous.value : null;
}

/** @param {Data} data */
export function loadUpPoints(data, exerciseId) {
  const ex = data.exercises.find(ex => ex.id === exerciseId);
  const entries = setHistory(data, exerciseId);
  return entries.flatMap((entry, index) => {
    if (!index || entry.load <= entries[index - 1].load) return [];
    const label = ex.type === 'weight'
      ? '+' + Number((entry.load - entries[index - 1].load).toFixed(10)) + 'kg'
      : data.bands.find(band => band.order === entry.load)?.name ?? 'なし';
    return [{ date: entry.date, label }];
  });
}

/** @param {Data} data @param {string} today */
export function monthCalendar(data, today) {
  const [year, month] = today.split('-').map(Number);
  const first = today.slice(0, 7) + '-01';
  const last = localDate(new Date(year, month, 0, 12));
  const done = new Set(inRange(data.sessions, first, last)
    .filter(session => session.sets.length).map(session => session.date));
  const rest = new Set(inRange(data.skips, first, last)
    .filter(skip => !done.has(skip.date)).map(skip => skip.date));
  return {
    year, month,
    offset: (new Date(year, month - 1, 1, 12).getDay() + 6) % 7,
    done: done.size,
    rest: rest.size,
    days: Array.from({ length: Number(last.slice(8)) }, (_, index) => {
      const date = dateOffset(first, index);
      return { date, mark: done.has(date) ? 'd' : rest.has(date) ? 'r' : '' };
    })
  };
}

/**
 * バンドの order は強度の値で、過去記録の負荷の意味そのもの。
 * 並べ替えは配列の並びだけを変え、削除でも他のバンドの order は振り直さない。
 * @param {Band[]} bands
 */
export function moveBand(bands, index, offset) {
  const target = index + offset;
  if (target < 0 || target >= bands.length) return bands;
  const moved = [...bands];
  [moved[index], moved[target]] = [moved[target], moved[index]];
  return moved;
}

/** @param {Band[]} bands */
export function removeBand(bands, bandId) {
  return bands.filter(band => band.id !== bandId);
}

/** いまのセット以降の未実施セットへ、いまのセットの負荷を引き継ぐ。実施済みは触らない。 */
export function carryLoad(ex, sets, cursor) {
  for (const next of sets.slice(cursor + 1)) {
    if (ex.type === 'weight') next.kg = sets[cursor].kg;
    if (ex.type === 'band') next.bandId = sets[cursor].bandId;
  }
}

// 同じ位置のセットは同じ負荷で比較。合計は全セットの条件が揃う場合のみ。
export function compareSets(ex, sets, before) {
  const sum = list => list.reduce((n, set) => n + value(ex, set), 0);
  const same = (set, i) => Boolean(before[i]) &&
    (ex.type !== 'weight' || set.kg != null) &&
    (ex.type !== 'band' || set.bandId != null) && sameLoad(ex, set, before[i]);
  const changes = sets.map((set, i) => same(set, i)
    ? value(ex, set) - value(ex, before[i]) : null);
  const total = sum(sets);
  const delta = sets.length && sets.length === before.length && sets.every(same)
    ? total - sum(before) : null;
  return { total, previous: sum(before), changes, delta };
}
