import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePlan, resolvePlanExercise, buildDailyPlan, weeklyPartSets, phaseProgress, COACH_PRINCIPLES,
  exerciseProgressComparison, latestLoadTransfer, unrepliedCoachItems, plannedFirstSetResult, swapCandidates, replacementPrescription, adjustRemainingTargets,
  compareSets, localDate, value, load, recent, top, firstSet, history, line, lineResult, lineText, prefill, rows,
  prKind, isStageUp, sessionEvents, totals, sessionCoaching, fitDailyPlan,
  weekStart, weekStats, calendar, totalDays, feed, mergeFeed, bodyAvg7, consultText,
  parseImport, toBase64Utf8, parsePosts, lineHistory, clearCount, weekHeat, menuExercises,
  firstSetResult, setHistory, personalBest, unreadPosts, coachTimeline, coachTimeLabel, coachWaitingNote,
  recordDelta, loadUpPoints, monthCalendar, moveBand, removeBand, carryLoad
} from './logic.js';

const ex = (o) => ({ id: 'e1', name: '腕立て', type: 'reps', part: '胸', min: 8, max: 15, nextId: null, archived: false, ...o });
const set = (o) => ({ exerciseId: 'e1', reps: null, sec: null, kg: null, bandId: null, ...o });
const ses = (date, sets, o) => ({ id: 's' + date, date, light: false, note: '', sets, ...o });
const data = (o) => ({ version: 1, updatedAt: '', exercises: [ex()], bands: [], templates: [], sessions: [], skips: [], body: [], settings: { weeklyGoal: 3, restSec: 90 }, ...o });
const bands = [{ id: 'y', name: '黄', order: 1, note: '' }, { id: 'r', name: '赤', order: 2, note: '' }, { id: 'k', name: '黒', order: 3, note: '' }];

const today = '2026-10-20';

test('localDate uses local calendar fields and pads month and day', () => {
  assert.equal(localDate(new Date(2026, 9, 20, 1, 30)), '2026-10-20');
  assert.equal(localDate(new Date(2026, 0, 2, 23, 30)), '2026-01-02');
});

test('value selects seconds only for time exercises', () => {
  const entry = set({ reps: 12, sec: 30 });
  for (const type of ['reps', 'band', 'weight']) {
    assert.equal(value(ex({ type }), entry), 12);
  }
  assert.equal(value(ex({ type: 'time' }), entry), 30);
});

test('load selects band order or kg and otherwise returns zero', () => {
  const d = data({ bands });
  const entry = set({ bandId: 'r', kg: 6.5 });
  assert.equal(load(d, ex({ type: 'band' }), entry), 2);
  assert.equal(load(d, ex({ type: 'band' }), set()), 0);
  assert.equal(load(d, ex({ type: 'weight' }), entry), 6.5);
  assert.equal(load(d, ex({ type: 'weight' }), set()), 0);
  assert.equal(load(d, ex(), entry), 0);
  assert.equal(load(d, ex({ type: 'time' }), entry), 0);
});

test('recent filters exercise, today, future and light sessions before sorting', () => {
  const old = ses('2026-10-15', [set({ reps: 10 })]);
  const latest = ses('2026-10-19', [set({ reps: 12 })]);
  const middle = ses('2026-10-17', [set({ reps: 11 })]);
  const d = data({
    sessions: [
      old,
      ses(today, [set({ reps: 15 })]),
      latest,
      ses('2026-10-18', [set({ reps: 15 })], { light: true }),
      middle,
      ses('2026-10-16', [set({ exerciseId: 'e2', reps: 10 })]),
      ses('2026-10-21', [set({ reps: 15 })])
    ]
  });
  const before = structuredClone(d);
  assert.deepEqual(recent(d, 'e1', today, 2), [latest, middle]);
  assert.deepEqual(recent(d, 'e1', today, 10), [latest, middle, old]);
  assert.deepEqual(recent(d, 'missing', today, 1), []);
  assert.deepEqual(recent(d, 'e1', today, 0), []);
  assert.deepEqual(d, before);
});

test('top chooses maximum value among the strongest load only', () => {
  const d = data({ bands });
  const session = ses('2026-10-19', [
    set({ bandId: 'y', reps: 30 }),
    set({ bandId: 'r', reps: 10 }),
    set({ bandId: 'r', reps: 12 }),
    set({ exerciseId: 'e2', bandId: 'k', reps: 40 })
  ]);
  assert.deepEqual(top(d, ex({ type: 'band' }), session), { load: 2, value: 12 });
  assert.deepEqual(top(d, ex(), session), { load: 0, value: 30 });
  assert.deepEqual(top(d, ex({ type: 'weight' }), ses('2026-10-19', [
    set({ kg: 5, reps: 20 }),
    set({ kg: 6, reps: 9 }),
    set({ kg: 6, reps: 11 })
  ])), { load: 6, value: 11 });
  assert.deepEqual(top(d, ex({ type: 'time' }), ses('2026-10-19', [
    set({ sec: 25 }), set({ sec: 35 })
  ])), { load: 0, value: 35 });
});

test('prefill filters other exercises and returns independent copies', () => {
  const a = set({ reps: 12 });
  const b = set({ reps: 10 });
  const d = data({
    sessions: [ses('2026-10-19', [
      a, set({ exerciseId: 'e2', reps: 20 }), b
    ])]
  });
  const result = prefill(d, 'e1', today);
  assert.deepEqual(result, [a, b]);
  assert.notStrictEqual(result[0], a);
  assert.notStrictEqual(result[1], b);
  result[0].reps = 1;
  assert.equal(a.reps, 12);
});

test('rows repeats the last prefilled set using independent copies', () => {
  const a = set({ reps: 12 });
  const b = set({ reps: 10 });
  const result = rows([a, b], 3);
  assert.deepEqual(result, [a, b, b]);
  assert.notStrictEqual(result[0], a);
  assert.notStrictEqual(result[1], b);
  assert.notStrictEqual(result[2], b);
  assert.notStrictEqual(result[1], result[2]);
  result[2].reps = 1;
  assert.equal(result[1].reps, 10);
  assert.equal(b.reps, 10);
  assert.deepEqual(rows([a, b], 1), [a]);
  assert.deepEqual(rows([a, b], 0), []);
});

test('prKind ignores the current session and returns null for a first exercise', () => {
  const entry = set({ reps: 18 });
  const d = data({ sessions: [ses(today, [entry])] });
  assert.equal(prKind(d, entry, 's' + today), null);
});

test('prKind requires a strictly higher value at the same load', () => {
  const d = data({
    exercises: [ex({ type: 'band' })],
    bands,
    sessions: [ses('2026-10-19', [
      set({ reps: 12, bandId: 'r' }),
      set({ reps: 30, bandId: 'y' })
    ])]
  });
  assert.equal(prKind(d, set({ reps: 13, bandId: 'r' }), 'current'), 'pr');
  assert.equal(prKind(d, set({ reps: 12, bandId: 'r' }), 'current'), null);
  assert.equal(prKind(d, set({ reps: 11, bandId: 'r' }), 'current'), null);
  assert.equal(prKind(d, set({ reps: 40 }), 'current'), null);
  assert.equal(prKind(d, set({ reps: 1, bandId: 'k' }), 'current'), 'load');
});

test('prKind includes light sessions and all dates but not other exercises', () => {
  const d = data({
    sessions: [
      ses('2026-10-21', [set({ reps: 18 })], { light: true }),
      ses(today, [set({ reps: 100 })]),
      ses('2026-10-19', [set({ exerciseId: 'e2', reps: 100 })])
    ]
  });
  assert.equal(prKind(d, set({ reps: 18 }), 's' + today), null);
  assert.equal(prKind(d, set({ reps: 19 }), 's' + today), 'pr');
});

test('prKind uses seconds for time and kg for weight', () => {
  const timed = data({
    exercises: [ex({ type: 'time' })],
    sessions: [ses('2026-10-19', [set({ sec: 30 })])]
  });
  assert.equal(prKind(timed, set({ sec: 35 }), 'current'), 'pr');
  assert.equal(prKind(timed, set({ sec: 30 }), 'current'), null);
  const weighted = data({
    exercises: [ex({ type: 'weight' })],
    sessions: [ses('2026-10-19', [set({ reps: 12, kg: 5 })])]
  });
  assert.equal(prKind(weighted, set({ reps: 1, kg: 6 }), 'current'), 'load');
  assert.equal(prKind(weighted, set({ reps: 13, kg: 5 }), 'current'), 'pr');
});

test('isStageUp requires a predecessor and no earlier record of the target', () => {
  const target = set({ exerciseId: 'e2', reps: 10 });
  const d = data({
    exercises: [
      ex({ nextId: 'e2', archived: true }),
      ex({ id: 'e2', name: '足上げ腕立て' })
    ],
    sessions: [
      ses('2026-10-21', [target]),
      ses(today, [target], { light: true })
    ]
  });
  assert.equal(isStageUp(d, 'e2', 's' + today), true);
  assert.equal(isStageUp(d, 'e2', 's2026-10-21'), false);
  assert.equal(isStageUp(d, 'e1', 's' + today), false);
});

test('sessionEvents selects the largest qualifying PR value once per exercise', () => {
  const d = data({
    sessions: [
      ses('2026-10-19', [set({ reps: 12 })]),
      ses(today, [set({ reps: 13 }), set({ reps: 18 }), set({ reps: 16 })])
    ]
  });
  const before = structuredClone(d);
  assert.deepEqual(sessionEvents(d, 's' + today), [
    { exerciseId: 'e1', kind: 'pr', text: '腕立て 自己ベスト 18回' }
  ]);
  assert.deepEqual(d, before);
});

test('sessionEvents gives stage priority over PR and load', () => {
  for (const type of ['reps', 'band']) {
    const d = data({
      exercises: [
        ex({ nextId: 'e2' }),
        ex({ id: 'e2', name: '足上げ腕立て', type })
      ],
      bands,
      sessions: [
        ses('2026-10-21', [set({ exerciseId: 'e2', reps: 12, bandId: 'r' })]),
        ses(today, [set({ exerciseId: 'e2', reps: 18, bandId: 'k' })])
      ]
    });
    assert.deepEqual(sessionEvents(d, 's' + today), [
      { exerciseId: 'e2', kind: 'stage', text: '足上げ腕立て に進んだ' }
    ]);
  }
});

test('sessionEvents load text uses both session maxima and outranks PR', () => {
  const d = data({
    exercises: [ex({ type: 'band', name: 'バンドロウ' })],
    bands,
    sessions: [
      ses('2026-10-21', [
        set({ reps: 30, bandId: 'y' }), set({ reps: 10, bandId: 'r' })
      ], { light: true }),
      ses(today, [
        set({ reps: 40, bandId: 'y' }),
        set({ reps: 15, bandId: 'r' }),
        set({ reps: 5, bandId: 'k' })
      ])
    ]
  });
  assert.deepEqual(sessionEvents(d, 's' + today), [
    { exerciseId: 'e1', kind: 'load', text: 'バンドロウ 赤→黒' }
  ]);
});

test('sessionEvents PR text excludes higher values that do not qualify', () => {
  const d = data({
    exercises: [ex({ type: 'band' })],
    bands,
    sessions: [
      ses('2026-10-19', [
        set({ reps: 30, bandId: 'y' }), set({ reps: 10, bandId: 'r' })
      ]),
      ses(today, [
        set({ reps: 25, bandId: 'y' }), set({ reps: 12, bandId: 'r' })
      ])
    ]
  });
  assert.deepEqual(sessionEvents(d, 's' + today), [
    { exerciseId: 'e1', kind: 'pr', text: '腕立て 自己ベスト 12回' }
  ]);
});

test('sessionEvents displays absent and unknown bands as なし', () => {
  for (const bandId of [null, 'missing']) {
    const d = data({
      exercises: [ex({ type: 'band', name: 'バンドロウ' })],
      bands,
      sessions: [
        ses('2026-10-19', [set({ reps: 12, bandId })]),
        ses(today, [set({ reps: 5, bandId: 'y' })])
      ]
    });
    assert.deepEqual(sessionEvents(d, 's' + today), [
      { exerciseId: 'e1', kind: 'load', text: 'バンドロウ なし→黄' }
    ]);
  }
});

test('sessionEvents formats weight maxima including null kg as zero', () => {
  for (const [oldKg, expected] of [
    [null, '腕立て 0→6.5kg'], [5, '腕立て 5→6.5kg']
  ]) {
    const d = data({
      exercises: [ex({ type: 'weight' })],
      sessions: [
        ses('2026-10-19', [set({ reps: 12, kg: oldKg })]),
        ses(today, [set({ reps: 5, kg: 6 }), set({ reps: 4, kg: 6.5 })])
      ]
    });
    assert.deepEqual(sessionEvents(d, 's' + today), [
      { exerciseId: 'e1', kind: 'load', text: expected }
    ]);
  }
});

test('sessionEvents emits seconds and omits exercises without an event', () => {
  const d = data({
    exercises: [ex({ type: 'time' }), ex({ id: 'e2' })],
    sessions: [
      ses('2026-10-19', [set({ sec: 30 })]),
      ses(today, [set({ sec: 35 }), set({ exerciseId: 'e2', reps: 10 })])
    ]
  });
  assert.deepEqual(sessionEvents(d, 's' + today), [
    { exerciseId: 'e1', kind: 'pr', text: '腕立て 自己ベスト 35秒' }
  ]);
  assert.deepEqual(sessionEvents(data({ sessions: [ses(today, [set({ reps: 10 })])] }), 's' + today), []);
});

test('totals includes archived exercises, light sessions, every load and seconds', () => {
  const d = data({
    exercises: [
      ex({ archived: true }),
      ex({ id: 'e2', type: 'time' }),
      ex({ id: 'e3', type: 'band' }),
      ex({ id: 'e4', type: 'weight' })
    ],
    bands,
    sessions: [
      ses('2026-10-19', [
        set({ reps: 10 }), set({ exerciseId: 'e2', sec: 30 }),
        set({ exerciseId: 'e3', reps: 8, bandId: 'r' }),
        set({ exerciseId: 'e4', reps: 7, kg: 5 })
      ]),
      ses(today, [
        set({ reps: 12 }), set({ reps: 8 }),
        set({ exerciseId: 'e2', sec: 40 }),
        set({ exerciseId: 'e3', reps: 9, bandId: 'k' }),
        set({ exerciseId: 'e4', reps: 6, kg: 6 })
      ], { light: true })
    ]
  });
  const before = structuredClone(d);
  assert.deepEqual(totals(d), { e1: 30, e2: 70, e3: 17, e4: 13 });
  assert.deepEqual(totals(data()), {});
  assert.deepEqual(d, before);
});

test('weekStart returns Monday across weekdays and year boundaries', () => {
  for (const date of ['2026-10-22', '2026-10-19', '2026-10-25']) {
    assert.equal(weekStart(date), '2026-10-19');
  }
  assert.equal(weekStart('2027-01-01'), '2026-12-28');
});

test('weekStats counts light days, archived parts and the full current week', () => {
  const d = data({
    exercises: [ex({ archived: true }), ex({ id: 'e2', part: '背中' })],
    sessions: [
      ses('2026-10-18', [set({ reps: 10 })]),
      ses('2026-10-19', [set({ reps: 10 }), set({ reps: 9 })]),
      ses(today, [set({ exerciseId: 'e2', reps: 8 })], { light: true }),
      ses('2026-10-25', [set({ reps: 11 })], { light: true }),
      ses('2026-10-26', [set({ reps: 12 })])
    ],
    skips: [{ date: today, reason: '風邪' }, { date: '2026-10-21', reason: '予定' }]
  });
  const before = structuredClone(d);
  assert.deepEqual(weekStats(d, today), {
    days: 3,
    partSets: { 胸: 3, 背中: 1 },
    marks: {
      '2026-10-19': 'done', '2026-10-20': 'light',
      '2026-10-21': 'rest', '2026-10-25': 'light'
    }
  });
  assert.deepEqual(d, before);
});

test('calendar includes twelve full weeks and gives sessions priority over skips', () => {
  const d = data({
    sessions: [
      ses('2026-08-02', [set({ reps: 1 })]),
      ses('2026-08-03', [set({ reps: 1 })], { light: true }),
      ses('2026-10-25', [set({ reps: 1 })]),
      ses('2026-10-25', [set({ reps: 1 })], { id: 'other', light: true }),
      ses('2026-10-26', [set({ reps: 1 })])
    ],
    skips: [
      { date: '2026-08-03', reason: '疲れ' },
      { date: '2026-10-19', reason: 'その他' }
    ]
  });
  assert.deepEqual(calendar(d, today), {
    '2026-08-03': 'light', '2026-10-19': 'rest', '2026-10-25': 'done'
  });
  assert.deepEqual(calendar(d, today, 1), {
    '2026-10-19': 'rest', '2026-10-25': 'done'
  });
});

test('bodyAvg7 uses inclusive seven-day bounds and ignores null waist', () => {
  const body = [
    { date: '2026-10-13', kg: 100, waist: 100 },
    { date: '2026-10-14', kg: 68, waist: 80 },
    { date: today, kg: 69, waist: null },
    { date: '2026-10-21', kg: 100, waist: 100 }
  ];
  assert.equal(bodyAvg7(body, today, 'kg'), 68.5);
  assert.equal(bodyAvg7(body, today, 'waist'), 80);
  assert.equal(bodyAvg7([], today, 'kg'), null);
  assert.equal(bodyAvg7([{ date: today, kg: 68, waist: null }], today, 'waist'), null);
});

test('consultText uses the specified sections, grouping, dates and load guidance', () => {
  const d = data({
    exercises: [
      ex({ name: '腕立て伏せ' }),
      ex({ id: 'e2', type: 'time', name: 'プランク', min: 20, max: 60 }),
      ex({ id: 'e3', type: 'band', name: 'バンドロウ', archived: true }),
      ex({ id: 'e4', name: '未記録' })
    ],
    bands,
    sessions: [
      ses('2026-10-16', [set({ exerciseId: 'e2', sec: 40 }), set({ exerciseId: 'e2', sec: 35 })]),
      ses('2026-10-13', [
        set({ reps: 15 }), set({ reps: 15 }), set({ reps: 14 }),
        set({ exerciseId: 'e3', bandId: 'r', reps: 15 }),
        set({ exerciseId: 'e3', bandId: 'r', reps: 15 }),
        set({ exerciseId: 'e3', bandId: 'k', reps: 10 })
      ], { light: true, note: '少し疲れていた' })
    ],
    skips: [{ date: '2026-10-14', reason: '風邪' }],
    body: [
      { date: '2026-10-16', kg: 68, waist: null },
      { date: '2026-10-13', kg: 68.2, waist: 80.5 }
    ]
  });
  const before = structuredClone(d);
  assert.equal(consultText(d, today), [
    '自宅で自重とバンド中心に筋トレしています。以下の記録を見て、①伸びている点 ②停滞・偏り ③来週の具体的なメニュー提案 を短く教えてください。',
    '',
    '【記録】',
    '10/13 軽め',
    '  腕立て伏せ: 15・15・14回',
    '  バンドロウ: 赤 15・15 / 黒 10回',
    '  メモ: 少し疲れていた',
    '10/16',
    '  プランク: 40・35秒',
    '',
    '【休み】',
    '10/14 風邪',
    '',
    '【体】',
    '10/13 68.2kg ウエスト80.5cm',
    '10/16 68.0kg',
    '',
    '【負荷アップの目安】',
    '1セット目が20回（時間は60秒）を超えたら負荷を上げる'
  ].join('\n'));
  assert.deepEqual(d, before);
});

test('consultText includes exactly the last 28 days and omits empty sections', () => {
  const d = data({
    sessions: [
      ses('2026-09-22', [set({ reps: 999 })]),
      ses('2026-09-23', [set({ reps: 8 })]),
      ses(today, [set({ reps: 10 })]),
      ses('2026-10-21', [set({ reps: 999 })])
    ],
    skips: [{ date: '2026-09-22', reason: '風邪' }],
    body: [{ date: '2026-10-21', kg: 70, waist: null }]
  });
  const text = consultText(d, today);
  assert.ok(text.startsWith('自宅で自重とバンド中心に筋トレしています。'));
  assert.ok(text.includes('9/23\n  腕立て: 8回'));
  assert.ok(text.includes('10/20\n  腕立て: 10回'));
  assert.ok(!text.includes('999'));
  assert.ok(!text.includes('【休み】'));
  assert.ok(!text.includes('【体】'));
  assert.equal(consultText(data(), today),
    '自宅で自重とバンド中心に筋トレしています。以下の記録を見て、①伸びている点 ②停滞・偏り ③来週の具体的なメニュー提案 を短く教えてください。\n\n【負荷アップの目安】\n1セット目が20回（時間は60秒）を超えたら負荷を上げる');
});

test('consultText keeps exercise set order and consecutive load groups with missing-load prefixes', () => {
  const d = data({
    exercises: [
      ex({ type: 'band' }), ex({ id: 'e2', type: 'weight', name: '重り' })
    ],
    bands,
    sessions: [ses(today, [
      set({ exerciseId: 'e2', kg: null, reps: 8 }),
      set({ reps: 9, bandId: null }),
      set({ exerciseId: 'e2', kg: 6, reps: 10 }),
      set({ exerciseId: 'e2', kg: 6, reps: 10 }),
      set({ exerciseId: 'e2', kg: null, reps: 7 }),
      set({ reps: 8, bandId: 'missing' }),
      set({ reps: 7, bandId: 'r' }),
      set({ reps: 6, bandId: null })
    ])]
  });
  const text = consultText(d, today);
  assert.ok(text.includes(
    '  重り: 0kg 8 / 6kg 10・10 / 0kg 7回\n  腕立て: なし 9・8 / 赤 7 / なし 6回'
  ));
  assert.ok(text.endsWith('【負荷アップの目安】\n1セット目が20回（時間は60秒）を超えたら負荷を上げる'));
});

test('parseImport rejects malformed JSON and invalid top-level shapes without changing current data', () => {
  const current = data();
  const before = structuredClone(current);
  for (const text of ['{}', 'not json', 'null', '[]', '1']) {
    assert.throws(() => parseImport(text), { message: '読み込めないファイルです' });
  }
  for (const key of ['exercises', 'bands', 'templates', 'sessions', 'skips', 'body']) {
    const invalid = data({ [key]: {} });
    assert.throws(() => parseImport(JSON.stringify(invalid)), {
      message: '読み込めないファイルです'
    });
  }
  for (const settings of [null, [], 'settings', 1]) {
    assert.throws(() => parseImport(JSON.stringify(data({ settings }))), {
      message: '読み込めないファイルです'
    });
  }
  assert.throws(() => parseImport(JSON.stringify(data({ version: 2 }))), {
    message: '読み込めないファイルです'
  });
  assert.deepEqual(parseImport(JSON.stringify(current)), current);
  assert.deepEqual(current, before);
});

test('toBase64Utf8 encodes Japanese and large UTF-8 payloads without argument-limit errors', () => {
  for (const text of ['', '腕立て', '筋トレ💪', '腕'.repeat(3_000_000)]) {
    assert.equal(toBase64Utf8(text), Buffer.from(text).toString('base64'));
  }
});

const withHistory = (values, exercise = ex(), entry = {}) => data({
  exercises: [exercise],
  bands,
  sessions: values.map((v, i) => ses('2026-10-' + String(19 - i).padStart(2, '0'), [
    set({ reps: exercise.type === 'time' ? null : v, sec: exercise.type === 'time' ? v : null, ...entry })
  ]))
});

test('firstSet returns the first matching set or undefined', () => {
  const a = set({ reps: 12 });
  assert.strictEqual(firstSet(data(), ex(), ses(today, [
    set({ exerciseId: 'e2', reps: 30 }), a, set({ reps: 20 })
  ])), a);
  assert.equal(firstSet(data(), ex(), ses(today, [])), undefined);
});

test('history selects first sets at the current load, excluding today and light sessions', () => {
  const d = withHistory([12, 99, 13, 14, 15], ex({ type: 'band' }), { bandId: 'k' });
  d.sessions[1].sets[0].bandId = 'r';
  d.sessions[0].sets.push(set({ reps: 100, bandId: 'r' }));
  d.sessions.push(ses(today, [set({ reps: 90, bandId: 'r' })]));
  d.sessions.push(ses('2026-10-19', [set({ reps: 90, bandId: 'r' })], { light: true }));
  const before = structuredClone(d);
  assert.deepEqual(history(d, 'e1', today), { load: 3, values: [12, 13, 14] });
  assert.deepEqual(history(data(), 'e1', today), { load: 0, values: [] });
  assert.deepEqual(d, before);
});

test('line uses the upper median and the correct step', () => {
  for (const [values, expected] of [
    [[], { kind: 'base' }],
    [[15, 14, 16], { kind: 'line', value: 16 }],
    [[12, 15], { kind: 'line', value: 16 }],
    [[12], { kind: 'line', value: 13 }],
    [[12, 13, 14], { kind: 'down', value: 14 }],
    [[15, 15, 14, 15, 14, 13], { kind: 'flat', value: 16 }]
  ]) {
    assert.deepEqual(line(withHistory(values), 'e1', today), expected);
  }
  assert.deepEqual(line(withHistory([40], ex({ type: 'time' })), 'e1', today),
    { kind: 'line', value: 45 });
});

test('line load-up uses the first set, thresholds and next-stage priority', () => {
  const d = withHistory([20], ex({ type: 'band' }), { bandId: 'r' });
  assert.deepEqual(line(d, 'e1', today), { kind: 'up', next: '黒' });
  d.exercises[0].nextId = 'e4';
  d.exercises.push(ex({ id: 'e4', name: '足上げ腕立て', archived: true }));
  d.sessions[0].sets[0].reps = 22;
  assert.deepEqual(line(d, 'e1', today), { kind: 'up', next: '黒' });
  d.exercises[1].archived = false;
  assert.deepEqual(line(d, 'e1', today), { kind: 'up', next: '足上げ腕立て' });
  assert.deepEqual(prefill(d, 'e1', today), d.sessions[0].sets);
  assert.deepEqual(line(withHistory([20], ex({ type: 'weight' }), { kg: 5 }), 'e1', today),
    { kind: 'up', next: '6kg' });
  const timed = withHistory([60], ex({ type: 'time', nextId: 'e4' }));
  timed.exercises.push(ex({ id: 'e4', name: '次' }));
  assert.deepEqual(line(timed, 'e1', today), { kind: 'up', next: '次' });
  assert.deepEqual(line(withHistory([20]), 'e1', today), { kind: 'line', value: 21 });
  d.exercises[0].nextId = null;
  d.sessions[0].sets[0].reps = 19;
  d.sessions[0].sets.push(set({ reps: 99, bandId: 'k' }));
  assert.deepEqual(line(d, 'e1', today), { kind: 'line', value: 20 });
});

test('flat requires six first sets at the same load and takes priority over down', () => {
  const d = withHistory([12, 13, 14, 15, 14, 13], ex({ type: 'band' }), { bandId: 'k' });
  assert.deepEqual(line(d, 'e1', today), { kind: 'flat', value: 14 });
  d.sessions[5].sets[0].bandId = 'r';
  assert.deepEqual(line(d, 'e1', today), { kind: 'down', value: 14 });
  assert.deepEqual(line(withHistory([16, 15, 14, 15, 14, 13]), 'e1', today),
    { kind: 'line', value: 16 });
});

test('lineResult compares only numeric lines', () => {
  assert.deepEqual(lineResult({ kind: 'base' }, 12), { kind: 'base' });
  assert.deepEqual(lineResult({ kind: 'up', next: '黒' }, 12), { kind: 'newload' });
  for (const kind of ['line', 'flat', 'down']) {
    assert.deepEqual(lineResult({ kind, value: 16 }, 16), { kind: 'clear' });
    assert.deepEqual(lineResult({ kind, value: 16 }, 18), { kind: 'clear' });
    assert.deepEqual(lineResult({ kind, value: 16 }, 15), { kind: 'short', diff: 1 });
  }
});

test('lineText uses the specified pre-set strings', () => {
  assert.equal(lineText({ kind: 'base' }, ex()), '初回');
  assert.equal(lineText({ kind: 'line', value: 16 }, ex()), 'ライン 16');
  assert.equal(lineText({ kind: 'line', value: 45 }, ex({ type: 'time' })), 'ライン 45秒');
  assert.equal(lineText({ kind: 'up', next: '黒' }, ex()), '20回を超えた。次は黒で。');
  assert.equal(lineText({ kind: 'up', next: '次' }, ex({ type: 'time' })), '60秒を超えた。次は次で。');
  assert.equal(lineText({ kind: 'flat', value: 16 }, ex()), '3回、横ばい。負荷を変えるか、1日休むタイミング');
  assert.equal(lineText({ kind: 'down', value: 14 }, ex()), '下がり続けている。今日は軽めでいい');
});

test('prefill uses fixed defaults without eligible history', () => {
  for (const [exercise, expected] of [
    [ex(), set({ reps: 10 })],
    [ex({ type: 'time' }), set({ sec: 30 })],
    [ex({ type: 'weight' }), set({ reps: 10, kg: 5 })],
    [ex({ type: 'band' }), set({ reps: 10, bandId: 'y' })]
  ]) {
    const d = data({ exercises: [exercise], bands: [bands[2], bands[0], bands[1]],
      sessions: [ses(today, [set({ reps: 99 })]), ses('2026-10-19', [set({ reps: 99 })], { light: true })] });
    assert.deepEqual(prefill(d, 'e1', today), [expected]);
    assert.deepEqual(line(d, 'e1', today), { kind: 'base' });
  }
  assert.deepEqual(prefill(data({ exercises: [ex({ type: 'band' })] }), 'e1', today),
    [set({ reps: 10 })]);
});

test('prefill keeps every previous set unchanged even when the line suggests a load increase', () => {
  for (const type of ['band', 'weight']) {
    const d = withHistory([20], ex({ type }), { bandId: type === 'band' ? 'r' : null, kg: type === 'weight' ? 5 : null });
    d.sessions[0].sets.push(set({ reps: 8, bandId: type === 'band' ? 'y' : null, kg: type === 'weight' ? 10 : null }));
    const before = structuredClone(d);
    const result = prefill(d, 'e1', today);
    assert.deepEqual(result.map(s => type === 'band' ? s.bandId : s.kg),
      type === 'band' ? ['r', 'y'] : [5, 10]);
    assert.deepEqual(result.map(s => s.reps), [20, 8]);
    assert.deepEqual(result, before.sessions[0].sets);
    assert.notStrictEqual(result[0], d.sessions[0].sets[0]);
    result[0].reps = 1;
    assert.deepEqual(d, before);
    d.sessions[0].sets[0].reps = 19;
    assert.deepEqual(prefill(d, 'e1', today), d.sessions[0].sets);
  }
});

test('totalDays counts distinct dates including light sessions', () => {
  assert.equal(totalDays(data()), 0);
  assert.equal(totalDays(data({ sessions: [
    ses(today, []), ses(today, [], { id: 'other' }),
    ses('2026-10-19', [], { light: true })
  ] })), 2);
});

test('old min, max and weeklyGoal fields do not affect lines, prefill, stats or feed', () => {
  const d = withHistory([15, 14, 16], ex({ name: '腕立て伏せ', min: 8, max: 15 }));
  d.settings.weeklyGoal = 3;
  d.sessions.push(ses(today, [set({ reps: 16 })]));
  assert.deepEqual(line(d, 'e1', today), { kind: 'line', value: 16 });
  assert.deepEqual(prefill(d, 'e1', today), [set({ reps: 15 })]);
  assert.deepEqual(weekStats(d, today), {
    days: 2, partSets: { 胸: 2 }, marks: { '2026-10-19': 'done', '2026-10-20': 'done' }
  });
  assert.deepEqual(feed(d, today), [
    { id: 'clear:e1:2026-10-20', at: today, kind: 'clear', text: '腕立て伏せ ライン16を突破' }
  ]);
  const before = [line(d, 'e1', today), prefill(d, 'e1', today), weekStats(d, today), feed(d, today)];
  delete d.exercises[0].min;
  delete d.exercises[0].max;
  delete d.settings.weeklyGoal;
  assert.deepEqual([line(d, 'e1', today), prefill(d, 'e1', today), weekStats(d, today), feed(d, today)], before);
});

test('feed uses the latest session through today and one item of each kind in exercise order', () => {
  const d = data({
    exercises: [ex({ name: '腕立て伏せ' }), ex({ id: 'e2' })],
    sessions: [
      ses('2026-10-19', [set({ exerciseId: 'e2', reps: 14 }), set({ reps: 15 })]),
      ses(today, [set({ exerciseId: 'e2', reps: 16 }), set({ reps: 16 })]),
      ses('2026-10-21', [set({ reps: 99 })])
    ]
  });
  const before = structuredClone(d);
  assert.deepEqual(feed(d, today), [
    { id: 'clear:e1:2026-10-20', at: today, kind: 'clear', text: '腕立て伏せ ライン16を突破' },
    { id: 'pr:e1:2026-10-20', at: today, kind: 'pr', text: '腕立て伏せ 自己ベスト 16回' }
  ]);
  assert.equal(new Set(feed(d, today).map(item => item.kind)).size, feed(d, today).length);
  assert.deepEqual(d, before);
  assert.deepEqual(feed(data(), today), []);
});

test('feed does not compare a first set at a different load', () => {
  const d = withHistory([15], ex({ type: 'band' }), { bandId: 'k' });
  d.sessions.push(ses(today, [set({ reps: 16, bandId: 'r' })]));
  assert.ok(!feed(d, today).some(item => item.kind === 'clear'));
});

test('feed includes load and stage events in the specified kind order', () => {
  const d = data({
    exercises: [
      ex({ type: 'band' }), ex({ id: 'e2', nextId: 'e3' }),
      ex({ id: 'e3', name: '足上げ腕立て' })
    ],
    bands,
    sessions: [
      ses('2026-10-19', [set({ reps: 15, bandId: 'r' })]),
      ses(today, [set({ reps: 10, bandId: 'k' }), set({ exerciseId: 'e3', reps: 12 })])
    ]
  });
  assert.deepEqual(feed(d, today), [
    { id: 'load:e1:2026-10-20', at: today, kind: 'load', text: '腕立て 赤→黒' },
    { id: 'stage:e3:2026-10-20', at: today, kind: 'stage', text: '足上げ腕立て に進んだ' }
  ]);
});

test('feed near uses the next milestone, its unit and the inclusive ten-percent boundary', () => {
  for (const [sum, milestone, diff] of [[90, 100, 10], [95, 100, 5], [450, 500, 50], [900, 1000, 100], [1800, 2000, 200]]) {
    const d = data({ exercises: [ex({ name: '腕立て伏せ' })],
      sessions: [ses(today, [set({ reps: sum })])] });
    assert.deepEqual(feed(d, today), [{
      id: 'near:e1:' + milestone, at: today, kind: 'near',
      text: '累計腕立て伏せ ' + milestone + '回まで あと' + diff + '回'
    }]);
  }
  for (const sum of [89, 100, 500, 1000]) {
    assert.deepEqual(feed(data({ sessions: [ses(today, [set({ reps: sum })])] }), today), []);
  }
  const timed = data({ exercises: [ex({ type: 'time', name: 'プランク' })],
    sessions: [ses(today, [set({ sec: 95 })], { light: true })] });
  assert.equal(feed(timed, today)[0].text, '累計プランク 100秒まで あと5秒');
});

test('mergeFeed pins only unread replies then orders dates without truncating posts or items', () => {
  const own = [{ id: 'clear:e1:2026-10-20', at: today, kind: 'clear', text: '記録' }];
  const posts = [
    { id: 'reply', at: '2026-10-18T07:30:00+09:00', kind: 'reply', quote: 'メモ', text: '返信' },
    { id: 'reading', at: '2026-10-20T07:30:00+09:00', kind: 'reading', text: '本文', source: { title: '資料', url: 'https://example.com' } },
    { id: 'weekly', at: '2026-10-19T07:30:00+09:00', kind: 'weekly', text: '週次' }
  ];
  const before = structuredClone([own, posts]);
  assert.deepEqual(mergeFeed(own, posts, []).map(item => item.id),
    ['reply', 'reading', 'clear:e1:2026-10-20', 'weekly']);
  assert.deepEqual(mergeFeed(own, posts, ['reply']).map(item => item.id),
    ['reading', 'clear:e1:2026-10-20', 'weekly', 'reply']);
  assert.deepEqual(mergeFeed([], [], []), []);
  assert.deepEqual([own, posts], before);
});

test('parsePosts keeps valid posts newest first and rejects bad input', () => {
  const ok = (id, at, kind = 'reading') => ({ id, at, kind, text: 't' });
  assert.deepEqual(parsePosts('{"id":"x"}'), []);
  assert.deepEqual(parsePosts('not json'), []);
  const posts = parsePosts(JSON.stringify([
    ok('a', '2026-10-18T07:30:00+09:00'),
    { at: '2026-10-19T07:30:00+09:00', kind: 'reply', text: 'no id' },
    ok('b', '2026-10-20T07:30:00+09:00', 'reply'),
    ok('c', '2026-10-19T07:30:00+09:00', 'tweet'),
    null
  ]));
  assert.deepEqual(posts.map(post => post.id), ['b', 'a']);
  assert.equal(parsePosts(JSON.stringify(Array.from({ length: 250 }, (_, i) =>
    ok(`p${i}`, `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}`)))).length, 200);
});

test('lineHistory returns distinct dates ascending, excluding light days and missing line values', () => {
  const d = data({
    exercises: [ex({ type: 'band' })],
    bands,
    sessions: [
      ses('2026-10-19', [set({ reps: 14, bandId: 'k' })]),
      ses('2026-10-15', [set({ reps: 20, bandId: 'r' })]),
      ses('2026-10-17', [set({ reps: 99, bandId: 'r' })], { light: true }),
      ses('2026-10-16', [set({ reps: 12, bandId: 'k' })]),
      ses('2026-10-14', [set({ reps: 15, bandId: 'r' })]),
      ses('2026-10-18', [
        set({ exerciseId: 'e2', reps: 99 }),
        set({ reps: 13, bandId: 'k' }), set({ reps: 99, bandId: 'r' })
      ]),
      ses('2026-10-18', [set({ reps: 13, bandId: 'k' })], { id: 'duplicate' }),
      ses('2026-10-20', [set({ exerciseId: 'e2', reps: 99 })])
    ]
  });
  const before = structuredClone(d);
  assert.deepEqual(lineHistory(d, 'e1'), [
    { date: '2026-10-15', value: 16, load: 2 },
    { date: '2026-10-18', value: 13, load: 3 },
    { date: '2026-10-19', value: 14, load: 3 }
  ]);
  assert.deepEqual(lineHistory(data(), 'e1'), []);
  assert.deepEqual(d, before);
});

test('lineHistory uses seconds, kg and numeric flat and down lines', () => {
  const timed = data({
    exercises: [ex({ type: 'time' })],
    sessions: [
      ses('2026-10-18', [set({ sec: 30 })]),
      ses('2026-10-19', [set({ sec: 35 })])
    ]
  });
  assert.deepEqual(lineHistory(timed, 'e1'), [
    { date: '2026-10-19', value: 35, load: 0 }
  ]);
  const weighted = data({
    exercises: [ex({ type: 'weight' })],
    sessions: [
      ses('2026-10-18', [set({ reps: 10, kg: 5 })]),
      ses('2026-10-19', [set({ reps: 11, kg: 6 }), set({ reps: 99, kg: 9 })])
    ]
  });
  assert.deepEqual(lineHistory(weighted, 'e1'), [
    { date: '2026-10-19', value: 11, load: 6 }
  ]);
  for (const values of [[12, 13, 14], [12, 13, 14, 15, 14, 13]]) {
    const d = withHistory(values);
    d.sessions.push(ses(today, [set({ reps: 14 })]));
    assert.deepEqual(lineHistory(d, 'e1').at(-1), { date: today, value: 14, load: 0 });
  }
});

test('clearCount compares only first sets and excludes light, base and newload results', () => {
  const d = data({
    exercises: [ex({ type: 'band' })],
    bands,
    sessions: [
      ses('2026-10-19', [set({ reps: 14, bandId: 'k' })]),
      ses('2026-10-18', [set({ reps: 13, bandId: 'k' })]),
      ses('2026-10-17', [set({ reps: 99, bandId: 'k' })], { light: true }),
      ses('2026-10-16', [set({ reps: 12, bandId: 'k' })]),
      ses('2026-10-15', [set({ reps: 20, bandId: 'r' })]),
      ses('2026-10-14', [set({ reps: 15, bandId: 'r' })]),
      ses(today, [set({ reps: 12, bandId: 'k' }), set({ reps: 99, bandId: 'k' })]),
      ses('2026-10-21', [set({ exerciseId: 'e2', reps: 99 })])
    ]
  });
  const before = structuredClone(d);
  assert.equal(clearCount(d, 'e1'), 3);
  assert.equal(clearCount(data(), 'e1'), 0);
  assert.deepEqual(d, before);
});

test('clearCount includes clear flat and down lines and uses seconds for time', () => {
  for (const values of [[12, 13, 14], [12, 13, 14, 15, 14, 13]]) {
    const d = withHistory(values);
    const before = clearCount(d, 'e1');
    d.sessions.push(ses(today, [set({ reps: 14 })]));
    assert.equal(clearCount(d, 'e1'), before + 1);
  }
  const d = data({
    exercises: [ex({ type: 'time' })],
    sessions: [
      ses('2026-10-17', [set({ sec: 30 })]),
      ses('2026-10-18', [set({ sec: 34 }), set({ sec: 99 })]),
      ses('2026-10-19', [set({ sec: 39 })])
    ]
  });
  assert.equal(clearCount(d, 'e1'), 1);
});

test('weekHeat counts distinct session days including light within twelve full Monday weeks', () => {
  const d = data({
    sessions: [
      ses('2026-08-02', [set({ reps: 1 })]),
      ses('2026-08-03', [set({ reps: 1 })], { light: true }),
      ses('2026-08-09', [set({ reps: 1 })]),
      ses('2026-08-10', [set({ reps: 1 })]),
      ses('2026-10-18', [set({ reps: 1 })]),
      ses('2026-10-19', [set({ reps: 1 })]),
      ses('2026-10-19', [set({ reps: 1 })], { id: 'duplicate' }),
      ses(today, [set({ reps: 1 })], { light: true }),
      ses('2026-10-25', [set({ reps: 1 })]),
      ses('2026-10-26', [set({ reps: 1 })])
    ],
    skips: [{ date: '2026-08-04', reason: '疲れ' }]
  });
  const before = structuredClone(d);
  assert.deepEqual(weekHeat(d, today), [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3]);
  assert.deepEqual(weekHeat(data(), today), Array(12).fill(0));
  assert.deepEqual(d, before);
});

test('weekHeat handles the year boundary with Monday as the first day', () => {
  const d = data({ sessions: [
    ses('2026-12-27', [set({ reps: 1 })]),
    ses('2026-12-28', [set({ reps: 1 })]),
    ses('2027-01-03', [set({ reps: 1 })]),
    ses('2027-01-04', [set({ reps: 1 })])
  ] });
  assert.deepEqual(weekHeat(d, '2027-01-01'), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
});

test('menuExercises same uses the latest earlier non-light session in distinct set order', () => {
  const d = data({
    exercises: [ex(), ex({ id: 'e2', archived: true })],
    sessions: [
      ses('2026-10-17', [set({ reps: 10 })]),
      ses(today, [set({ reps: 10 })]),
      ses('2026-10-18', [
        set({ exerciseId: 'e2', reps: 10 }), set({ exerciseId: 'missing', reps: 10 }),
        set({ reps: 10 }), set({ exerciseId: 'e2', reps: 9 })
      ]),
      ses('2026-10-19', [set({ reps: 10 })], { light: true }),
      ses('2026-10-21', [set({ reps: 10 })])
    ]
  });
  const before = structuredClone(d);
  for (const menu of [{ kind: 'same' }, undefined, null, {}, { kind: 'unknown' },
    { kind: 'template', templateId: 'missing' }]) {
    assert.deepEqual(menuExercises(d, menu, today), ['e2', 'e1']);
  }
  assert.deepEqual(d, before);
});

test('menuExercises template and custom keep selection order and only existing ids', () => {
  const d = data({
    exercises: [ex(), ex({ id: 'e2' })],
    templates: [
      { id: 't1', name: '背中', exerciseIds: ['e2', 'missing', 'e1'], sets: 3 },
      { id: 'empty', name: '空', exerciseIds: [], sets: 3 }
    ],
    sessions: [ses('2026-10-19', [set({ reps: 10 })])]
  });
  const menu = { kind: 'custom', exerciseIds: ['e2', 'missing', 'e1'] };
  const before = structuredClone([d, menu]);
  assert.deepEqual(menuExercises(d, { kind: 'template', templateId: 't1' }, today), ['e2', 'e1']);
  assert.deepEqual(menuExercises(d, menu, today), ['e2', 'e1']);
  assert.deepEqual(menuExercises(d, { kind: 'template', templateId: 'empty' }, today), []);
  assert.deepEqual(menuExercises(d, { kind: 'custom', exerciseIds: [] }, today), []);
  assert.deepEqual([d, menu], before);
});

test('menuExercises returns empty when no selected or previous exercises exist', () => {
  const d = data({ exercises: [] });
  for (const menu of [undefined, { kind: 'same' },
    { kind: 'template', templateId: 'missing' }, { kind: 'custom', exerciseIds: [] }]) {
    assert.deepEqual(menuExercises(d, menu, today), []);
  }
  assert.deepEqual(menuExercises(data({ sessions: [
    ses(today, [set({ reps: 10 })]),
    ses('2026-10-19', [set({ reps: 10 })], { light: true })
  ] }), { kind: 'same' }, today), []);
});

test('firstSetResult compares completed first sets only at the line load', () => {
  for (const [type, previous, changed] of [
    ['band', { bandId: 'r' }, { bandId: 'k' }],
    ['weight', { kg: 5 }, { kg: 6 }]
  ]) {
    const d = withHistory([15], ex({ type }), previous);
    const before = structuredClone(d);
    assert.deepEqual(firstSetResult(d, 'e1', today, set({ reps: 16, ...previous })),
      { kind: 'clear' });
    assert.deepEqual(firstSetResult(d, 'e1', today, set({ reps: 14, ...previous })),
      { kind: 'short', diff: 2 });
    assert.deepEqual(firstSetResult(d, 'e1', today, set({ reps: 99, ...changed })),
      { kind: 'newload' });
    assert.deepEqual(d, before);
  }
});

test('firstSetResult reports factual differences for up at the same load', () => {
  for (const [type, previous, threshold, next] of [
    ['band', { bandId: 'r' }, 20, '黒'],
    ['weight', { kg: 5 }, 20, '6kg'],
    ['time', {}, 60, '次']
  ]) {
    const d = withHistory([threshold], ex({ type, nextId: type === 'time' ? 'e2' : null }), previous);
    if (type === 'time') d.exercises.push(ex({ id: 'e2', name: '次' }));
    const before = structuredClone(d);
    for (const diff of [-2, 0, 3]) {
      const entry = set({ ...previous, [type === 'time' ? 'sec' : 'reps']: threshold + diff });
      assert.deepEqual(firstSetResult(d, 'e1', today, entry),
        { kind: 'previous', diff, next });
    }
    if (type !== 'time') {
      assert.deepEqual(firstSetResult(d, 'e1', today,
        set({ reps: threshold + 3, bandId: 'k', kg: 6 })), { kind: 'newload' });
    }
    assert.deepEqual(d, before);
  }
});

test('firstSetResult keeps first-ever sets as a baseline and compares seconds', () => {
  const d = data({ exercises: [ex({ type: 'band' })], bands });
  assert.deepEqual(firstSetResult(d, 'e1', today, set({ reps: 10, bandId: 'y' })),
    { kind: 'base' });
  const timed = withHistory([30], ex({ type: 'time' }));
  assert.deepEqual(firstSetResult(timed, 'e1', today, set({ sec: 35 })), { kind: 'clear' });
  assert.deepEqual(firstSetResult(timed, 'e1', today, set({ sec: 34 })),
    { kind: 'short', diff: 1 });
});

test('clearCount and feed exclude changed loads and same-load up comparisons', () => {
  for (const reps of [15, 20]) {
    for (const bandId of ['r', 'k']) {
      const d = withHistory([reps], ex({ type: 'band' }), { bandId: 'r' });
      d.sessions.push(ses(today, [set({ reps: 22, bandId })]));
      const expected = reps === 15 && bandId === 'r';
      assert.equal(clearCount(d, 'e1'), expected ? 1 : 0);
      assert.equal(feed(d, today).some(item => item.kind === 'clear'), expected);
    }
  }
});

test('setHistory groups actual sets by day, including light days and all later sets', () => {
  const d = data({ exercises: [ex({ type: 'band' })], bands, sessions: [
    ses('2026-10-19', [set({ reps: 12, bandId: 'k' }), set({ reps: 9, bandId: 'r' })]),
    ses('2026-10-17', [set({ exerciseId: 'e2', reps: 99 }),
      set({ reps: 20, bandId: 'r' }), set({ reps: 16, bandId: 'r' })]),
    ses('2026-10-18', [set({ reps: 8, bandId: 'r' })], { light: true }),
    ses('2026-10-19', [set({ reps: 7, bandId: 'k' })], { id: 'later' }),
    ses(today, [set({ exerciseId: 'e2', reps: 99 })])
  ] });
  const before = structuredClone(d);
  assert.deepEqual(setHistory(d, 'e1'), [
    { date: '2026-10-17', value: 20, load: 2, others: [16] },
    { date: '2026-10-18', value: 8, load: 2, others: [] },
    { date: '2026-10-19', value: 12, load: 3, others: [9, 7] }
  ]);
  assert.deepEqual(setHistory(data(), 'e1'), []);
  assert.deepEqual(d, before);
});

test('setHistory uses seconds and preserves weight loads and zero values', () => {
  for (const type of ['time', 'weight']) {
    const d = data({ exercises: [ex({ type })], sessions: [
      ses(today, [set({ reps: 0, sec: 0, kg: 12.5 }),
        set({ reps: 8, sec: 25, kg: 5 })], { light: true })
    ] });
    assert.deepEqual(setHistory(d, 'e1'), [
      { date: today, value: 0, load: type === 'weight' ? 12.5 : 0,
        others: [type === 'time' ? 25 : 8] }
    ]);
  }
});

test('personalBest requires a strictly higher actual value at the same load', () => {
  const d = data({
    exercises: [ex({ type: 'band' })], bands,
    sessions: [ses('2026-10-19', [
      set({ reps: 12, bandId: 'r' }), set({ reps: 18, bandId: 'r' }),
      set({ reps: 40, bandId: 'y' }), set({ exerciseId: 'e2', reps: 100, bandId: 'r' })
    ])]
  });
  const before = structuredClone(d);
  assert.equal(personalBest(d, set({ reps: 19, bandId: 'r' }), today), 18);
  assert.equal(personalBest(d, set({ reps: 18, bandId: 'r' }), today), null);
  assert.equal(personalBest(d, set({ reps: 17, bandId: 'r' }), today), null);
  assert.equal(personalBest(d, set({ reps: 50, bandId: 'k' }), today), null);
  assert.deepEqual(d, before);
});

test('personalBest includes light history and earlier sets today but excludes future records', () => {
  const d = data({ sessions: [
    ses('2026-10-19', [set({ reps: 18 })], { light: true }),
    ses(today, [set({ reps: 19 }), set({ reps: 17 })]),
    ses('2026-10-21', [set({ reps: 100 })])
  ] });
  const before = structuredClone(d);
  assert.equal(personalBest(d, set({ reps: 19 }), today), null);
  assert.equal(personalBest(d, set({ reps: 20 }), today), 19);
  assert.deepEqual(d, before);
});

test('personalBest uses seconds and compares weights independently', () => {
  const timed = data({ exercises: [ex({ type: 'time' })],
    sessions: [ses('2026-10-19', [set({ sec: 30 }), set({ sec: 45 })])] });
  assert.equal(personalBest(timed, set({ sec: 45 }), today), null);
  assert.equal(personalBest(timed, set({ sec: 46 }), today), 45);
  const weighted = data({ exercises: [ex({ type: 'weight' })],
    sessions: [ses('2026-10-19', [
      set({ reps: 12, kg: 5 }), set({ reps: 30, kg: 6 })
    ])] });
  assert.equal(personalBest(weighted, set({ reps: 13, kg: 5 }), today), 12);
  assert.equal(personalBest(weighted, set({ reps: 31, kg: 7 }), today), null);
  assert.equal(personalBest(weighted, set({ reps: 12, kg: 5 }), today), null);
});

test('personalBest has no first-ever result and preserves a previous maximum of zero', () => {
  assert.equal(personalBest(data(), set({ reps: 10 }), today), null);
  const d = data({ sessions: [ses(today, [set({ reps: 0 })])] });
  assert.equal(personalBest(d, set({ reps: 0 }), today), null);
  assert.equal(personalBest(d, set({ reps: 1 }), today), 0);
});

test('unreadPosts counts only unseen coach posts without changing inputs', () => {
  const posts = ['reply', 'weekly', 'finding', 'reading', 'clear', 'pr', 'message', 'memo']
    .map(kind => ({ id: kind, at: today, kind, text: kind }));
  const seen = ['reply', 'clear', 'unrelated'];
  const before = structuredClone([posts, seen]);
  assert.deepEqual(unreadPosts(posts, seen).map(post => post.id),
    ['weekly', 'finding', 'reading']);
  assert.deepEqual(unreadPosts(posts, []).map(post => post.id),
    ['reply', 'weekly', 'finding', 'reading']);
  assert.deepEqual(unreadPosts(posts, posts.map(post => post.id)), []);
  assert.deepEqual(unreadPosts([], []), []);
  assert.deepEqual([posts, seen], before);
});

test('coachTimeline orders actual instants and date-only memos without pinning replies', () => {
  const reply = { id: 'reply', at: new Date(2026, 9, 20, 23).toISOString(), kind: 'reply',
    text: '返信', quote: 'メモ', ref: ['s2026-10-20'] };
  const reading = { id: 'reading', at: new Date(2026, 9, 20, 22, 23).toISOString(), kind: 'reading',
    text: '読み物', source: { title: '資料', url: 'https://example.com/form' } };
  const message = { id: 'message', at: new Date(2026, 9, 21, 0, 1).toISOString(), text: '相談' };
  const d = data({
    messages: [message],
    sessions: [
      ses('2026-10-21', [], { toCoach: true, note: '送ったメモ' }),
      ses('2026-10-22', [], { toCoach: false, note: '自分だけのメモ' }),
      ses('2026-10-23', [], { note: '送っていない' }),
      ses('2026-10-24', [], { toCoach: true, note: ' \n ' })
    ]
  });
  const posts = [reading, reply,
    { id: 'clear', at: '2026-10-25', kind: 'clear', text: '突破' }];
  const before = structuredClone([d, posts]);
  const timeline = coachTimeline(d, posts);
  assert.deepEqual(timeline.map(item => item.id),
    ['message', 's2026-10-21', 'reply', 'reading']);
  assert.deepEqual(timeline[0], { ...message, kind: 'message' });
  assert.deepEqual(timeline[1],
    { id: 's2026-10-21', at: '2026-10-21', text: '送ったメモ', kind: 'memo' });
  assert.deepEqual(timeline.slice(2), [reply, reading]);
  assert.deepEqual([d, posts], before);
});

test('coachTimeline compares timezone offsets as instants rather than strings', () => {
  const posts = [
    { id: 'reading', at: '2026-10-21T07:23:00+09:00', kind: 'reading', text: '読み物' },
    { id: 'reply', at: '2026-10-20T23:00:00Z', kind: 'reply', text: '返信' }
  ];
  assert.deepEqual(coachTimeline(data(), posts).map(item => item.id), ['reply', 'reading']);
});

test('date-only timeline entries and waiting comparisons use local midnight', () => {
  const d = data({
    messages: [{ id: 'm', at: new Date(2026, 9, 21, 6).toISOString(), text: '相談' }],
    sessions: [ses('2026-10-21', [], { toCoach: true, note: 'メモ' })]
  });
  const post = { id: 'p', at: new Date(2026, 9, 21, 7, 23).toISOString(),
    kind: 'reply', text: '返信' };
  const timeline = coachTimeline(d, [post]);
  assert.deepEqual(timeline.map(item => item.id), ['p', 'm', 's2026-10-21']);
  assert.equal(coachWaitingNote(timeline, new Date(2026, 9, 21, 12)), null);
  const midnightPost = coachTimeline(d, [{ ...post, at: '2026-10-21' }]);
  assert.equal(midnightPost[0].id, 'm');
  assert.deepEqual(coachWaitingNote(midnightPost, new Date(2026, 9, 21, 12)), {
    id: 'm', text: '返事は明日の朝 7:22 ごろ届きます'
  });
});

test('coachTimeline treats missing and non-array messages as empty', () => {
  assert.deepEqual(coachTimeline(data(), []), []);
  for (const messages of [undefined, null, {}, '', 1]) {
    const d = data({ messages, sessions: [
      ses(today, [], { toCoach: true, note: 'メモ' })
    ] });
    assert.deepEqual(coachTimeline(d, []), [
      { id: 's' + today, at: today, text: 'メモ', kind: 'memo' }
    ]);
  }
});

test('coachTimeLabel distinguishes just now, clock times and date-only values', () => {
  const now = new Date(2026, 9, 21, 7, 23, 30);
  assert.equal(coachTimeLabel(new Date(now.getTime() - 59999).toISOString(), now), 'いま');
  assert.equal(coachTimeLabel(new Date(now.getTime() - 60000).toISOString(), now), '今日 7:22');
  assert.equal(coachTimeLabel(now.toISOString(), now), 'いま');
  assert.equal(coachTimeLabel(new Date(2026, 9, 21, 7, 24).toISOString(), now), '今日 7:24');
  assert.equal(coachTimeLabel(new Date(2026, 9, 20, 21, 30).toISOString(), now), '昨日 21:30');
  assert.equal(coachTimeLabel(new Date(2026, 9, 19, 21, 30).toISOString(), now), '10月19日');
  assert.equal(coachTimeLabel('2026-10-21', now), '今日');
  assert.equal(coachTimeLabel('2026-10-20', now), '昨日');
  assert.equal(coachTimeLabel('2026-10-19', now), '10月19日');
  assert.equal(coachTimeLabel('2026-10-21', new Date(2026, 9, 21, 0, 0, 30)), '今日');
});

test('coachTimeLabel uses local calendar days across midnight and year boundaries', () => {
  const now = new Date(2027, 0, 1, 0, 0, 30);
  assert.equal(coachTimeLabel(new Date(2026, 11, 31, 23, 59, 45).toISOString(), now), 'いま');
  assert.equal(coachTimeLabel(new Date(2026, 11, 31, 21, 30).toISOString(), now), '昨日 21:30');
  assert.equal(coachTimeLabel('2026-12-31', now), '昨日');
  assert.equal(coachTimeLabel('2026-12-30', now), '12月30日');
});

test('coachWaitingNote attaches to the latest own entry and requires a strictly newer coach post', () => {
  const now = new Date(2026, 9, 21, 12);
  const d = data({
    messages: [
      { id: 'old', at: '2026-10-19T12:00:00Z', text: '前の相談' },
      { id: 'latest', at: '2026-10-21T09:00:00Z', text: '新しい相談' }
    ],
    sessions: [ses('2026-10-20', [], { toCoach: true, note: 'メモ' })]
  });
  const sameTime = { id: 'post', at: '2026-10-21T09:00:00Z', kind: 'reply', text: '返信' };
  const timeline = coachTimeline(d, [sameTime]);
  const before = structuredClone(timeline);
  assert.deepEqual(coachWaitingNote(timeline, now), {
    id: 'latest', text: '返事は明日の朝 7:22 ごろ届きます'
  });
  assert.deepEqual(timeline, before);
  for (const kind of ['reply', 'weekly', 'finding', 'reading']) {
    assert.equal(coachWaitingNote(coachTimeline(d, [
      { ...sameTime, kind, at: '2026-10-21T18:00:01+09:00' }
    ]), now), null);
  }
  assert.equal(coachWaitingNote([], now), null);
  assert.equal(coachWaitingNote(coachTimeline(data(), [sameTime]), now), null);
});

test('coachWaitingNote uses the next 7:22 run regardless of when the own item was written', () => {
  for (const at of [
    new Date(2026, 9, 21, 6).toISOString(),
    new Date(2026, 9, 20, 23).toISOString(),
    new Date(2026, 9, 19, 12).toISOString()
  ]) {
    const timeline = coachTimeline(data({ messages: [{ id: 'm', at, text: '相談' }] }), []);
    for (const now of [new Date(2026, 9, 21, 6), new Date(2026, 9, 21, 7, 21, 59)]) {
      assert.deepEqual(coachWaitingNote(timeline, now), {
        id: 'm', text: '返事は今日の朝 7:22 ごろ届きます'
      });
    }
    for (const now of [new Date(2026, 9, 21, 7, 22), new Date(2026, 9, 21, 12)]) {
      assert.deepEqual(coachWaitingNote(timeline, now), {
        id: 'm', text: '返事は明日の朝 7:22 ごろ届きます'
      });
    }
    assert.deepEqual(coachWaitingNote(timeline, new Date(2026, 9, 22, 6)), {
      id: 'm', text: '返事は今日の朝 7:22 ごろ届きます'
    });
  }
  const memo = coachTimeline(data({ sessions: [
    ses('2026-10-20', [], { toCoach: true, note: '昨日のメモ' })
  ] }), []);
  assert.deepEqual(coachWaitingNote(memo, new Date(2026, 9, 21, 6)), {
    id: 's2026-10-20', text: '返事は今日の朝 7:22 ごろ届きます'
  });
  assert.deepEqual(coachWaitingNote(memo, new Date(2026, 9, 21, 7, 22)), {
    id: 's2026-10-20', text: '返事は明日の朝 7:22 ごろ届きます'
  });
});

test('parseImport accepts old data and normalizes only present non-array messages', () => {
  const old = data();
  const imported = parseImport(JSON.stringify(old));
  assert.deepEqual(imported, old);
  assert.deepEqual(coachTimeline(imported, []), []);
  for (const messages of [null, {}, '', 1, false]) {
    assert.deepEqual(parseImport(JSON.stringify(data({ messages }))).messages, []);
  }
  const messages = [{ id: 'm', at: '2026-10-21T12:00:00Z', text: '相談' }];
  assert.deepEqual(parseImport(JSON.stringify(data({ messages }))).messages, messages);
  assert.deepEqual(parseImport(JSON.stringify(data({ messages: [] }))).messages, []);
});

test('recordDelta returns null without an earlier entry at the latest load', () => {
  assert.equal(recordDelta([]), null);
  assert.equal(recordDelta([{ load: 5, value: 12 }]), null);
  assert.equal(recordDelta([
    { load: 5, value: 12 }, { load: 6, value: 8 }
  ]), null);
});

test('recordDelta compares the latest value with the nearest previous same-load value', () => {
  const entries = [
    { load: 5, value: 20 },
    { load: 5, value: 10 },
    { load: 6, value: 30 },
    { load: 5, value: 12 }
  ];
  const before = structuredClone(entries);
  assert.equal(recordDelta(entries), 2);
  assert.deepEqual(entries, before);
  assert.equal(recordDelta([
    { load: 0, value: 30 }, { load: 0, value: 25 }
  ]), -5);
  assert.equal(recordDelta([
    { load: 5, value: 0 }, { load: 5, value: 0 }
  ]), 0);
});

test('loadUpPoints labels decimal weight increases from the preceding recorded day only', () => {
  const d = data({ exercises: [ex({ type: 'weight' })], sessions: [
    ses('2026-10-06', [set({ kg: 6.5, reps: 8 })]),
    ses('2026-10-02', [set({ kg: 5.5, reps: 10 })]),
    ses('2026-10-01', [set({ kg: 5, reps: 12 }), set({ kg: 20, reps: 5 })]),
    ses('2026-10-05', [set({ kg: 5.5, reps: 9 })], { light: true }),
    ses('2026-10-03', [set({ kg: 5.5, reps: 11 })]),
    ses('2026-10-04', [set({ kg: 5, reps: 12 })])
  ] });
  const before = structuredClone(d);
  assert.deepEqual(loadUpPoints(d, 'e1'), [
    { date: '2026-10-02', label: '+0.5kg' },
    { date: '2026-10-05', label: '+0.5kg' },
    { date: '2026-10-06', label: '+1kg' }
  ]);
  assert.deepEqual(d, before);
  assert.deepEqual(loadUpPoints(data({ exercises: [ex({ type: 'weight' })], sessions: [
    ses('2026-10-01', [set({ kg: 0.1, reps: 10 })]),
    ses('2026-10-02', [set({ kg: 0.3, reps: 10 })])
  ] }), 'e1'), [{ date: '2026-10-02', label: '+0.2kg' }]);
});

test('loadUpPoints uses the increased band name and omits unchanged or decreased loads', () => {
  const d = data({ exercises: [ex({ type: 'band' })], bands: [...bands].reverse(), sessions: [
    ses('2026-10-01', [set({ bandId: 'y', reps: 12 })]),
    ses('2026-10-02', [set({ bandId: 'k', reps: 8 })]),
    ses('2026-10-03', [set({ bandId: 'k', reps: 9 })]),
    ses('2026-10-04', [set({ bandId: 'y', reps: 15 })]),
    ses('2026-10-05', [set({ bandId: 'r', reps: 10 })])
  ] });
  assert.deepEqual(loadUpPoints(d, 'e1'), [
    { date: '2026-10-02', label: '黒' },
    { date: '2026-10-05', label: '赤' }
  ]);
});

test('loadUpPoints returns no markers for empty, single-day, reps or time history', () => {
  assert.deepEqual(loadUpPoints(data(), 'e1'), []);
  for (const type of ['weight', 'band', 'reps', 'time']) {
    const d = data({ exercises: [ex({ type })], bands, sessions: [
      ses('2026-10-01', [set({ kg: 5, bandId: 'y', reps: 10, sec: 30 })])
    ] });
    assert.deepEqual(loadUpPoints(d, 'e1'), []);
    if (type === 'reps' || type === 'time') {
      d.sessions.push(ses('2026-10-02', [
        set({ kg: 10, bandId: 'k', reps: 15, sec: 40 })
      ]));
      assert.deepEqual(loadUpPoints(d, 'e1'), []);
    }
  }
});

test('monthCalendar offsets the first day from Monday through Sunday', () => {
  for (const [date, offset] of [
    ['2026-06-15', 0], ['2026-09-15', 1], ['2026-04-15', 2],
    ['2026-10-15', 3], ['2026-05-15', 4], ['2026-08-15', 5],
    ['2026-02-15', 6]
  ]) {
    const result = monthCalendar(data(), date);
    assert.equal(result.offset, offset, date);
    assert.equal(result.year, 2026);
    assert.equal(result.month, Number(date.slice(5, 7)));
    assert.equal(result.done, 0);
    assert.equal(result.rest, 0);
  }
});

test('monthCalendar counts distinct set days before rest and excludes other months and empty sessions', () => {
  const d = data({ sessions: [
    ses('2026-10-01', [set({ reps: 10 })], { light: true }),
    ses('2026-10-01', [set({ reps: 8 })], { id: 'second' }),
    ses('2026-10-31', [set({ reps: 12 })]),
    ses('2026-10-02', []),
    ses('2026-10-03', []),
    ses('2026-09-30', [set({ reps: 10 })]),
    ses('2026-11-01', [set({ reps: 10 })])
  ], skips: [
    { date: '2026-10-01', reason: '疲れ' },
    { date: '2026-10-02', reason: '予定' },
    { date: '2026-10-02', reason: '疲れ' },
    { date: '2026-09-30', reason: '予定' },
    { date: '2026-11-01', reason: '予定' }
  ], body: [{ date: '2026-10-04', kg: 60, waist: null }] });
  const before = structuredClone(d);
  const result = monthCalendar(d, '2026-10-26');
  assert.equal(result.done, 2);
  assert.equal(result.rest, 1);
  assert.deepEqual(result.days.filter(day => day.mark), [
    { date: '2026-10-01', mark: 'd' },
    { date: '2026-10-02', mark: 'r' },
    { date: '2026-10-31', mark: 'd' }
  ]);
  assert.deepEqual(d, before);
});

test('monthCalendar includes today through the last day of 31, 30 and 28-day months and leap February', () => {
  for (const [date, length] of [
    ['2026-10-31', 31], ['2026-04-30', 30],
    ['2026-02-28', 28], ['2028-02-29', 29]
  ]) {
    const d = data({ sessions: [ses(date, [set({ reps: 10 })])] });
    const result = monthCalendar(d, date);
    assert.equal(result.days.length, length, date);
    assert.equal(result.year, Number(date.slice(0, 4)));
    assert.equal(result.month, Number(date.slice(5, 7)));
    assert.deepEqual(result.days.map(day => day.date),
      Array.from({ length }, (_, i) =>
        date.slice(0, 8) + String(i + 1).padStart(2, '0')));
    assert.deepEqual(result.days.at(-1), { date, mark: 'd' });
    assert.equal(result.days.filter(day => day.date === date).length, 1);
    assert.equal(result.done, 1);
    assert.equal(result.rest, 0);
  }
});

test('band order is an immutable strength: removing or moving bands never renumbers', () => {
  const band = ex({ type: 'band' });
  const d = data({
    exercises: [band], bands,
    sessions: [ses('2026-10-19', [set({ bandId: 'k', reps: 10 })])]
  });
  const loadBefore = load(d, band, d.sessions[0].sets[0]);
  const removed = removeBand(d.bands, 'y');
  assert.deepEqual(removed.map(b => [b.id, b.order]), [['r', 2], ['k', 3]]);
  const moved = moveBand(removed, 0, 1);
  assert.deepEqual(moved.map(b => [b.id, b.order]), [['k', 3], ['r', 2]]);
  assert.equal(load({ ...d, bands: moved }, band, d.sessions[0].sets[0]), loadBefore);
  assert.deepEqual(d.bands, bands);
  assert.equal(moveBand(bands, 0, -1), bands);
  assert.equal(moveBand(bands, 2, 1), bands);
});

test('menuExercises drops archived exercises from template and custom menus, but reproduces same menus as recorded', () => {
  const d = data({
    exercises: [ex(), ex({ id: 'e2', archived: true })],
    templates: [{ id: 't1', name: 'a', exerciseIds: ['e2', 'e1'], sets: 3 }],
    sessions: [ses('2026-10-19', [set({ exerciseId: 'e2', reps: 10 }), set({ reps: 10 })])]
  });
  assert.deepEqual(menuExercises(d, { kind: 'template', templateId: 't1' }, today), ['e1']);
  assert.deepEqual(menuExercises(d, { kind: 'custom', exerciseIds: ['e2', 'e1'] }, today), ['e1']);
  // same は前回記録の再現が仕様（リポジトリの確立仕様）。archived の除外は表示・開始側の activeMenuExercises が担う
  assert.deepEqual(menuExercises(d, { kind: 'same' }, today), ['e2', 'e1']);
});

test('parseImport normalizes elements so every screen can render', () => {
  const broken = data({
    exercises: [ex(), ex({ id: 'e2', type: 'mystery', part: 'x', archived: 'yes', nextId: 3 }),
      { id: 5 }, null, ex({ id: 'e1', name: 'dup' })],
    bands: [...bands, { id: 'bad' }, { id: 'n', name: 'n', order: 9, note: 1 }],
    templates: [{ id: 't', name: 't', exerciseIds: ['e1', 'zz'], sets: 'x' }, { name: 'no id' }],
    sessions: [
      { id: 'a', date: '2026-10-01', sets: [set({ reps: 5 }), set({ exerciseId: 'zz', reps: 5 }),
        set({ reps: 'x' }), null] },
      { id: 'b', date: 'oops', sets: [] },
      { id: 'c', date: '2026-10-02', light: false, note: '', sets: 'none' }
    ],
    skips: [{ date: '2026-10-03', reason: '??' }, { reason: '風邪' }],
    body: [{ date: '2026-10-03', kg: 60 }, { date: '2026-10-04', kg: 'x', waist: null }],
    settings: { restSec: 'x' },
    messages: [{ id: 'm', at: 'x', text: 'y' }, { id: 1 }]
  });
  const result = parseImport(JSON.stringify(broken));
  assert.deepEqual(result.exercises.map(e => [e.id, e.type, e.part, e.nextId, e.archived]),
    [['e1', 'reps', '胸', null, false], ['e2', 'reps', '全身', null, false]]);
  assert.deepEqual(result.bands.map(b => [b.id, b.note]), [['y', ''], ['r', ''], ['k', ''], ['n', '']]);
  assert.deepEqual(result.templates.map(t => [t.id, t.exerciseIds, t.sets]), [['t', ['e1'], 3]]);
  assert.deepEqual(result.sessions.map(s => [s.id, s.light, s.sets.length]), [['a', false, 1], ['c', false, 0]]);
  assert.deepEqual(result.skips, [{ date: '2026-10-03', reason: 'その他' }]);
  assert.deepEqual(result.body, [{ date: '2026-10-03', kg: 60, waist: null }]);
  assert.equal(result.settings.restSec, 90);
  assert.deepEqual(result.messages.map(m => m.id), ['m']);
});

test('carryLoad copies the changed load to later sets only', () => {
  const sets = [set({ kg: 5, bandId: 'y' }), set({ kg: 5, bandId: 'y' }), set({ kg: 5, bandId: 'y' })];
  sets[1].kg = 7;
  sets[1].bandId = 'r';
  carryLoad(ex({ type: 'weight' }), sets, 1);
  assert.deepEqual(sets.map(s => s.kg), [5, 7, 7]);
  assert.deepEqual(sets.map(s => s.bandId), ['y', 'r', 'y']);
  carryLoad(ex({ type: 'band' }), sets, 1);
  assert.deepEqual(sets.map(s => s.bandId), ['y', 'r', 'r']);
  carryLoad(ex(), sets, 0);
  assert.deepEqual(sets.map(s => s.kg), [5, 7, 7]);
});

test('nudge posts are kept and counted as unread coach posts', () => {
  const nudge = { id: '2026-11-12-nudge', at: '2026-11-12T17:40:00+09:00', kind: 'nudge', text: '今夜のメニュー' };
  assert.deepEqual(parsePosts(JSON.stringify([nudge])), [nudge]);
  assert.deepEqual(unreadPosts([nudge], []), [nudge]);
});

test('set comparisons keep position, load, count and units separate', () => {
  const before = [10, 9, 8].map(reps => ({ reps, kg: 60 }));
  const sets = [11, 10, 7].map(reps => ({ reps, kg: 60 }));
  const weight = ex({ type: 'weight' });
  assert.deepEqual(compareSets(weight, sets, before),
    { changes: [1, 1, -1], total: 28, previous: 27, delta: 1 });
  assert.equal(compareSets(weight, sets.slice(0, 2), before).delta, null);
  sets[1].kg = 55;
  assert.deepEqual(compareSets(weight, sets, before).changes, [1, null, -1]);
  assert.equal(compareSets(weight, sets, before).delta, null);
  assert.equal(compareSets(ex({ type: 'band' }), [{ bandId: 'a', reps: 15 }],
    [{ bandId: 'b', reps: 10 }]).delta, null);
  assert.equal(compareSets(ex({ type: 'time' }), [{ sec: 45 }], [{ sec: 40 }]).delta, 5);
});

const coachPlan = (overrides = {}) => ({
  version: 1, id: 'p1', generatedAt: '2026-10-18T07:22:00+09:00',
  basedOnUpdatedAt: '2026-10-17T11:00:00Z', reviewOn: '2026-10-25',
  phase: {
    start: '2026-10-05', end: '2026-11-15', goal: '背中と肩を鍛えます。',
    weeklySets: { 背中: 8, 肩: 6, 胸: 3, 脚: 3 }, stages: ['導入', '継続']
  },
  priority: ['背中', '肩'],
  exercises: [
    { exerciseId: 'row', sets: 3, bandId: 'k', target: 13, cue: '肘を腰に向けます。' },
    { exerciseId: 'raise', sets: 3, kg: 2, target: 14 },
    { newExercise: { name: 'プルアパート', type: 'band', part: '背中' }, sets: 2, bandId: 'y', target: 12 },
    { exerciseId: 'e1', sets: 3 }, { exerciseId: 'legs', sets: 3 }
  ],
  review: { decision: '継続します。', reason: '今週は背中が3セットです。', refs: ['s1'], principles: ['plotkin-2022'] },
  ...overrides
});

const coachData = (overrides = {}) => data({
  bands,
  exercises: [
    ex(), ex({ id: 'row', name: 'ロー', part: '背中', type: 'band' }),
    ex({ id: 'raise', name: 'レイズ', part: '肩', type: 'weight', cue: '肘を曲げます。' }),
    ex({ id: 'legs', name: 'スクワット', part: '脚' })
  ],
  sessions: [
    ses('2026-10-19', [12, 11, 9].map(reps => set({ exerciseId: 'row', bandId: 'k', reps }))),
    ses('2026-10-18', [set({ exerciseId: 'raise', kg: 2, reps: 11 })])
  ],
  ...overrides
});

test('parseImport preserves absent coach keys, valid coach fields and explicit no discomfort', () => {
  const read = d => parseImport(JSON.stringify(d));
  const old = data({ sessions: [ses(today, [])] });
  assert.deepEqual(read(old), old);
  const d = data({
    exercises: [ex({ cue: '肘を曲げます。' })],
    settings: { restSec: 60, coach: { daysPerWeek: 4, minutes: 25, priorityParts: ['肩'] } },
    sessions: ['standard', 'short', 'alt', 'custom'].map((variant, i) =>
      ses(today, [], { id: String(i), planId: 'p1', variant,
        feedback: i ? { effort: ['easy', 'just', 'hard'][i - 1] } : { discomfort: [] } }))
  });
  assert.deepEqual(read(d), d);
});

test('parseImport keeps saved menu counts, weekly goals and reflections alongside coach data', () => {
  const d = data({
    templates: [{ id: 't1', name: '胸', exerciseIds: ['e1'], sets: 3, setCounts: { e1: 2 } }],
    settings: { restSec: 90, targetDays: 4, coach: { daysPerWeek: 3, minutes: 25 } },
    reflections: [{ id: 'r1', at: today, text: '振り返り' }],
    sessions: [ses(today, [set({ reps: 10 })], { planId: 'p1', feedback: { effort: 'just' } })]
  });
  assert.deepEqual(parseImport(JSON.stringify(d)), d);
});

test('reflections stay on the timeline without becoming coach requests', () => {
  const d = data({
    messages: [{ id: 'm1', at: '2026-10-19', text: '相談' }],
    reflections: [{ id: 'r1', at: today, text: '振り返り' }]
  });
  assert.deepEqual(coachTimeline(d, []).map(item => item.kind), ['reflection', 'message']);
  assert.deepEqual(unrepliedCoachItems(d, []).map(item => item.id), ['m1']);
});

test('parseImport removes invalid optional fields without fabricating a negative answer', () => {
  const d = parseImport(JSON.stringify(data({
    exercises: [ex({ cue: 8 })],
    settings: { restSec: 30, coach: { daysPerWeek: 8, minutes: -1, priorityParts: ['肩', 0, '肩'] } },
    sessions: [
      ses(today, [], { variant: 'light', planId: 3, feedback: { effort: 'ok', discomfort: [9] } }),
      ses('2026-10-19', [], { feedback: { discomfort: ['胸', null, '胸'], unknown: true } })
    ]
  })));
  assert.deepEqual(d.exercises, [ex()]);
  assert.deepEqual(d.settings.coach, { priorityParts: ['肩'] });
  assert.deepEqual(d.sessions[0], ses(today, []));
  assert.deepEqual(d.sessions[1].feedback, { discomfort: ['胸'] });
  assert.deepEqual(parseImport(JSON.stringify(data({ settings: { coach: [] } }))).settings, { restSec: 90 });
});

test('parsePlan validates the entire prescription and preserves nullable fields', () => {
  const p = coachPlan();
  Object.assign(p.exercises[2], { exerciseId: null, kg: null });
  Object.assign(p.exercises[3], { newExercise: null, bandId: null, target: null });
  assert.deepEqual(parsePlan(JSON.stringify(p)), p);
  p.priority.push('肩');
  p.exercises[2].newExercise.name += ' ';
  const parsed = parsePlan(JSON.stringify(p));
  assert.deepEqual(parsed.priority, ['背中', '肩']);
  assert.equal(parsed.exercises[2].newExercise.name, 'プルアパート');
  for (const text of ['{', '[]', 'null', '{}']) assert.equal(parsePlan(text), null);
  for (const bad of [
    { version: 2 }, { id: ' ' }, { generatedAt: 1 }, { basedOnUpdatedAt: [] }, { phase: null },
    { priority: ['腰'] }, { reviewOn: '2026-02-29' }, { review: { ...p.review, refs: [4] } },
    { review: { ...p.review, principles: 'x' } }, { exercises: [] },
    ...[{ end: '2026-10-01' }, { start: '2026-10-32' }, { weeklySets: { 腰: 2 } },
      { weeklySets: { 胸: -1 } }, { stages: 3 }].map(v => ({ phase: { ...p.phase, ...v } })),
    ...[null, { sets: 1 }, { exerciseId: 'e1', sets: 0 }, { exerciseId: 'e1', sets: 1.5 },
      { ...p.exercises[0], target: -1 }, { ...p.exercises[0], kg: '4' },
      { ...p.exercises[0], cue: [] }, { ...p.exercises[0], bandId: 2 },
      { sets: 3, newExercise: { name: 'x', type: 'other', part: '脚' } }
    ].map(item => ({ exercises: [p.exercises[0], item] }))
  ]) assert.equal(parsePlan(JSON.stringify(coachPlan(bad))), null, JSON.stringify(bad));
});

test('parsePlan accepts only booleans or omission for onePerPart', () => {
  for (const options of [{}, { onePerPart: true }, { onePerPart: false }]) {
    const plan = coachPlan(options);
    assert.deepEqual(parsePlan(JSON.stringify(plan)), plan);
  }
  for (const onePerPart of [null, 'true', 'false', 0, 1, [], {}]) {
    assert.equal(parsePlan(JSON.stringify(coachPlan({ onePerPart }))), null);
  }
});

test('phaseProgress handles start, partial weeks, year boundaries and end without a fictitious week', () => {
  const p = { phase: { start: '2026-11-23', end: '2027-01-03' } };
  assert.deepEqual(phaseProgress(p, '2026-12-26'), {
    currentWeek: 5, totalWeeks: 6, periodLabel: '11/23 〜 1/3', status: 'active'
  });
  assert.equal(phaseProgress(p, '2026-11-22').currentWeek, 0);
  assert.equal(phaseProgress(p, p.phase.start).currentWeek, 1);
  assert.equal(phaseProgress(p, p.phase.end).status, 'active');
  assert.equal(phaseProgress(p, '2027-01-04').status, 'ended');
  assert.equal(phaseProgress(p, '2027-01-04').currentWeek, 6);
  assert.equal(phaseProgress({ phase: { ...p.phase, end: '2026-12-01' } }, today).totalWeeks, 2);
  assert.equal(phaseProgress(null, today), null);
});

test('weeklyPartSets uses calendar boundaries, skips future records and optionally excludes light', () => {
  const d = coachData();
  d.sessions.push(ses(today, [set(), set(), set({ exerciseId: 'unknown' })], { light: true }),
    ses('2026-10-21', [set()]));
  assert.deepEqual(weeklyPartSets(d, today), { 背中: 3, 胸: 2 });
  assert.deepEqual(weeklyPartSets(d, today, { includeLight: false }), { 背中: 3 });
  assert.deepEqual(weeklyPartSets(d, today, { weekStartsMonday: false }), { 背中: 3, 胸: 2, 肩: 1 });
  assert.deepEqual(weeklyPartSets(d, '2026-10-18', { weekStartsMonday: false }), { 肩: 1 });
});

test('resolvePlanExercise reuses existing ids and active names, keeps drafts stable until registration', () => {
  const d = restedCoachData();
  const item = coachPlan().exercises[2];
  const resolved = resolvePlanExercise(d, item);
  assert.ok(resolved.isNew);
  assert.equal(resolved.exerciseId, resolved.newExercise.id);
  assert.deepEqual(resolvePlanExercise(d, item), resolved);
  d.exercises.push(resolved.newExercise);
  assert.equal(resolvePlanExercise(d, item).isNew, false);
  assert.equal(resolvePlanExercise(d, { ...item, exerciseId: 'row' }).name, 'ロー');
  assert.equal(resolvePlanExercise(d, { exerciseId: 'unknown' }), null);
  d.exercises.at(-1).archived = true;
  assert.equal(resolvePlanExercise(d, item), null);
  const { exercises } = buildDailyPlan(d, coachPlan(), today);
  assert.ok(exercises.some(e => e.part === '背中' && e.exerciseId === 'row'));
  assert.ok(!exercises.some(e => e.exerciseId === resolved.exerciseId || e.name === resolved.name));
  // 同名種目を本人が明示的に登録した場合は、その現役の ID を使える。
  d.exercises.push({ ...resolved.newExercise, archived: false, id: 'user-added' });
  assert.equal(resolvePlanExercise(d, item).exerciseId, 'user-added');
  assert.equal(resolvePlanExercise(d, { exerciseId: resolved.exerciseId }), null);
});

for (const planned of [true, false]) {
  const mode = planned ? 'planned' : 'provisional';
  function rankedParts(sessions) {
    const d = coachData({ sessions });
    d.settings.coach = { daysPerWeek: 2, priorityParts: ['背中', '肩'] };
    const plan = planned ? coachPlan() : null;
    if (plan) {
      plan.phase.weeklySets.背中 = 6;
      plan.exercises = d.exercises.map(ex => ({ exerciseId: ex.id, sets: 3 }));
    }
    return (day, options) => buildDailyPlan(d, plan, day, options).exercises.map(e => e.part);
  }
  const back = set({ exerciseId: 'row', reps: 10, bandId: 'k' });
  const shoulder = set({ exerciseId: 'raise', reps: 10, kg: 2 });
  const chest = set({ reps: 10 }), legs = set({ exerciseId: 'legs', reps: 10 });

  test(`${mode} menus prefer 0% over priority parts at 3/6, even after a rest day`, () => {
    const parts = rankedParts([ses('2026-10-19', [back, back, back, shoulder, shoulder, shoulder])]);
    for (const day of [today, '2026-10-21']) {
      assert.deepEqual(parts(day), ['胸', '脚']);
      assert.deepEqual(parts(day, { variant: 'short' }), ['胸', '脚']);
      assert.deepEqual(parts(day, { variant: 'alt' }), ['背中', '肩']);
    }
    assert.deepEqual(parts(today, { avoidParts: ['胸', '脚'] }), ['背中', '肩']);
    assert.deepEqual(parts('2026-10-26'), ['背中', '肩']);
  });

  test(`${mode} menus count yesterday across weeks and rank recovery before ratio, after goal status`, () => {
    const afterSunday = rankedParts([ses('2026-10-18', [back, shoulder], { light: true })]);
    assert.deepEqual(afterSunday('2026-10-19'), ['胸', '脚']);

    const parts = rankedParts([
      ses('2026-10-19', [back, shoulder], { light: true }),
      ses(today, [back, chest, chest, legs, legs, legs])
    ]);
    // Chest has already been trained today, so shoulders are excluded even from alt.
    assert.deepEqual(parts(today), ['胸', '背中']);
    assert.deepEqual(parts(today, { variant: 'alt' }), ['脚']);
  });

  test(`${mode} menus use priority on ties, then the oldest part date through today`, () => {
    const parts = rankedParts([
      ses('2026-10-16', [legs]), ses('2026-10-17', [chest]),
      ses('2026-10-18', [back, shoulder]), ses('2026-10-21', [legs])
    ]);
    assert.deepEqual(parts(today), ['背中', '肩']);
    assert.deepEqual(parts(today, { variant: 'alt' }), ['脚', '胸']);
  });
}

// Keep the previous loads and targets while starting the week with all parts tied.
function restedCoachData() {
  const d = coachData();
  d.sessions[0].date = '2026-10-17';
  return d;
}

test('buildDailyPlan returns one stable prescription for display, training and evaluation', () => {
  const d = restedCoachData(), p = coachPlan();
  p.exercises.push(structuredClone(p.exercises[2]), p.exercises[0]);
  const before = structuredClone([d, p]);
  const daily = buildDailyPlan(d, p, today);
  assert.deepEqual(buildDailyPlan(d, p, today), daily);
  assert.deepEqual([d, p], before);
  assert.equal(daily.status, 'ready');
  assert.equal(daily.planId, p.id);
  assert.equal(daily.variant, 'standard');
  assert.equal(daily.reason, '今週は背中・肩ともに未実施です。');
  assert.equal(daily.exercises.length, 3);
  assert.deepEqual(daily.exercises.map(e => e.name), ['ロー', 'レイズ', 'プルアパート']);
  assert.deepEqual(daily.exercises[0], {
    exerciseId: 'row', newExercise: null, name: 'ロー', type: 'band', part: '背中',
    load: { bandId: 'k', kg: null }, cue: '肘を腰に向けます。', focus: '', sets: 3,
    targets: [13, 11, 9], isNew: false
  });
  const raise = daily.exercises.find(e => e.exerciseId === 'raise');
  assert.equal(raise.cue, '肘を曲げます。');
  assert.deepEqual(raise.load, { kg: 2, bandId: null });
  assert.equal(raise.targets[0], 14);
  assert.equal(daily.exercises.filter(e => e.isNew).length, 1);
  const sundayStart = buildDailyPlan(d, p, today, { weekStartsMonday: false, avoidParts: ['胸', '脚'] });
  assert.match(sundayStart.reason, /今週は背中が0セット、肩が1セットです。$/);
  assert.deepEqual(buildDailyPlan(d, p, today, { variant: 'alt' }).exercises.map(e => e.part), ['胸', '脚']);
});

test('short keeps normal load and first targets, budgets rests and time exercises, and counts toward line', () => {
  const d = restedCoachData(), p = coachPlan();
  const short = buildDailyPlan(d, p, today, { variant: 'short' });
  assert.equal(short.light, false);
  assert.ok(short.estimatedMinutes <= 10);
  assert.deepEqual(short.exercises.map(e => [e.part, e.sets, e.targets[0]]), [['背中', 2, 13], ['肩', 2, 14]]);
  d.sessions.push(ses(today, [set({ exerciseId: 'row', bandId: 'k', reps: 14 })],
    { variant: short.variant, light: short.light }));
  assert.equal(history(d, 'row', '2026-10-21').values[0], 14);
  d.settings.restSec = 300;
  const timed = coachPlan({ exercises: [
    { sets: 3, target: 160, newExercise: { name: 'プランク', type: 'time', part: '体幹' } }
  ] });
  const one = buildDailyPlan(d, timed, today, { variant: 'short' });
  assert.deepEqual(one.exercises[0].targets, [160]);
  assert.equal(one.estimatedMinutes, 3);
});

test('avoid applies to every variant, waiting plans and alternative fallback until explicitly cleared', () => {
  const d = coachData();
  d.sessions[0].feedback = { discomfort: ['背中', '肩'] };
  d.sessions.push(ses(today, [], { feedback: { effort: 'just' } }),
    ses('2026-10-21', [], { feedback: { discomfort: [] } }));
  for (const plan of [coachPlan(), null]) {
    for (const variant of ['standard', 'short', 'alt']) {
      const result = buildDailyPlan(d, plan, today, { variant });
      assert.ok(result.exercises.every(e => !['背中', '肩'].includes(e.part)));
      assert.match(result.reason, /背中・肩を除外/);
    }
  }
  const p = coachPlan({ exercises: coachPlan().exercises.slice(0, 2) });
  assert.deepEqual(buildDailyPlan(d, p, today).exercises, []);
  assert.deepEqual(buildDailyPlan(d, p, today, { avoidParts: [], variant: 'alt' }).exercises.map(e => e.part), ['胸', '脚']);
  d.sessions[2].feedback.discomfort = [];
  assert.equal(buildDailyPlan(d, p, today).exercises.length, 2);
  assert.deepEqual(buildDailyPlan(d, p, today, { avoidParts: ['肩'] }).exercises.map(e => e.part), ['背中']);
});

test('waiting, upcoming and ended plans use preferences and actual history without borrowing expired targets', () => {
  const d = coachData();
  d.settings.coach = { priorityParts: ['肩'], daysPerWeek: 2, minutes: 4 };
  for (const [plan, day, status] of [[null, today, 'waiting'], [coachPlan(), '2026-11-16', 'ended'],
    [coachPlan(), '2026-10-01', 'upcoming']]) {
    const result = buildDailyPlan(d, plan, day);
    assert.equal(result.status, status);
    assert.equal(result.planId, null);
    assert.equal(result.exercises[0].exerciseId, 'raise');
    assert.deepEqual(result.exercises[0].targets, day < '2026-10-18' ? [10, 10] : [12, 12]);
    assert.ok(result.estimatedMinutes <= 4);
  }
  assert.deepEqual(buildDailyPlan(data({ exercises: [] }), null, today).exercises, []);
});

test('weekly goals change choices and new loads never inherit previous targets', () => {
  const p = coachPlan(), d = coachData();
  for (let i = 0; i < 2; i++) d.sessions[0].sets.push(set({ reps: 10 }), set({ exerciseId: 'legs', reps: 10 }));
  p.phase.weeklySets.背中 = 3;
  assert.deepEqual(buildDailyPlan(d, p, today).exercises.map(e => e.part), ['肩', '脚']);
  p.phase.weeklySets.背中 = 8;
  p.exercises[0].bandId = 'r';
  p.exercises[0].target = null;
  const row = buildDailyPlan(d, p, today).exercises.find(e => e.exerciseId === 'row');
  assert.deepEqual(row.targets, [10, 10, 10]);
  p.exercises[0].bandId = 'missing';
  assert.ok(buildDailyPlan(d, p, today).exercises.every(e => e.exerciseId !== 'row'));
});

test('comparison uses first normal sets at identical load nearest four weeks, including today', () => {
  const row = (date, reps, bandId = 'k', light = false) => ses(date, [
    set({ exerciseId: 'row', bandId, reps }), set({ exerciseId: 'row', bandId, reps: 99 })
  ], { light });
  const d = coachData({ sessions: [
    row(today, 11), row('2026-10-21', 13), row('2026-10-01', 14),
    row('2026-09-23', 15), row('2026-09-22', 20, 'r'), row('2026-09-22', 30, 'k', true),
    row('2026-09-01', 3), row('2026-09-29', 18)
  ] });
  const comparison = exerciseProgressComparison(d, 'row', today);
  assert.equal(comparison.kind, 'month');
  assert.equal(comparison.fromDate, '2026-09-23');
  assert.equal(comparison.toDate, today);
  assert.equal(comparison.delta, -4);
  assert.deepEqual(comparison.points.map(p => p.value), [3, 15, 18, 14, 11]);
  assert.equal(exerciseProgressComparison(d, 'unknown', today), null);
  d.sessions = [row('2026-09-29', 11), row(today, 11)];
  assert.equal(exerciseProgressComparison(d, 'row', today).kind, 'month');
  d.sessions[0].date = '2026-09-30';
  assert.equal(exerciseProgressComparison(d, 'row', today).kind, 'since');
  assert.equal(exerciseProgressComparison(d, 'row', today).delta, 0);
});

test('new band is a transfer with actual values, not a decline or a gain versus another load', () => {
  const d = coachData({ bands: structuredClone(bands) });
  d.sessions.push(ses('2026-10-17', [set({ exerciseId: 'row', bandId: 'r', reps: 20 })]));
  const first = exerciseProgressComparison(d, 'row', today);
  assert.equal(first.kind, 'first');
  assert.equal(first.delta, null);
  assert.deepEqual(latestLoadTransfer(d, 'row', today), {
    fromDate: '2026-10-17', toDate: '2026-10-19', fromLoadLabel: '赤', toLoadLabel: '黒',
    fromValue: 20, toValue: 12
  });
  d.sessions.push(ses(today, [set({ exerciseId: 'row', bandId: 'k', reps: 10 })]));
  assert.equal(exerciseProgressComparison(d, 'row', today).delta, -2);
  assert.equal(latestLoadTransfer(d, 'row', today).toValue, 12);
  d.bands[1].order = 3;
  assert.equal(latestLoadTransfer(d, 'row', today), null);
  assert.equal(exerciseProgressComparison(d, 'row', today).delta, -2);
});

test('transfer requires real prior records and an increase in kg or a linked stage', () => {
  const d = coachData();
  d.exercises[0].nextId = 'legs';
  d.sessions.push(ses(today, [set({ exerciseId: 'legs', reps: 8 }), set({ exerciseId: 'raise', kg: 2.5, reps: 9 })]));
  assert.equal(latestLoadTransfer(d, 'legs', today), null);
  assert.equal(latestLoadTransfer(d, 'raise', today).toLoadLabel, '2.5kg');
  d.sessions[0].sets.push(set({ reps: 20 }));
  assert.deepEqual(latestLoadTransfer(d, 'legs', today), {
    fromDate: '2026-10-19', toDate: today, fromLoadLabel: '腕立て', toLoadLabel: 'スクワット',
    fromValue: 20, toValue: 8
  });
  d.sessions[2].sets[1].kg = 1;
  assert.equal(latestLoadTransfer(d, 'raise', today), null);
  d.sessions[2].light = true;
  assert.equal(latestLoadTransfer(d, 'legs', today), null);
});

test('unrepliedCoachItems matches each ref, regardless of newer posts, ignoring blank or private notes', () => {
  const d = data({
    messages: [{ id: 'm', text: '相談', at: '2026-10-18T21:30:00+09:00' }],
    sessions: [ses(today, [], { toCoach: true, note: '報告' }), ses('2026-10-17', [], { note: '私用' }),
      ses('2026-10-16', [], { toCoach: true, note: ' ' })]
  });
  const posts = [{ kind: 'weekly', ref: ['m'], at: '2026-10-22' }, { kind: 'reply', ref: ['unrelated'] }];
  assert.deepEqual(unrepliedCoachItems(d, posts).map(item => item.id), ['s' + today, 'm']);
  posts.push({ kind: 'reply', ref: ['m'] });
  assert.equal(unrepliedCoachItems(d, posts)[0].kind, 'memo');
  posts.push({ kind: 'reply', ref: ['s' + today] });
  assert.deepEqual(unrepliedCoachItems(d, posts), []);
});

test('coach principles keep primary studies separate from application thresholds', () => {
  assert.deepEqual(COACH_PRINCIPLES.research.map(entry => entry.url), [
    'https://pubmed.ncbi.nlm.nih.gov/41843416/', 'https://pubmed.ncbi.nlm.nih.gov/41343037/',
    'https://pubmed.ncbi.nlm.nih.gov/36199287/', 'https://pubmed.ncbi.nlm.nih.gov/30153194/',
    'https://pubmed.ncbi.nlm.nih.gov/29541130/', 'https://pubmed.ncbi.nlm.nih.gov/31230110/',
    'https://pubmed.ncbi.nlm.nih.gov/28698222/'
  ]);
  assert.match(COACH_PRINCIPLES.rules.join(''), /20回/);
  assert.doesNotMatch(COACH_PRINCIPLES.research.map(r => r.text).join(''), /20回|60秒/);
});

test('weekly targets of zero remove the part from every variant, even the fallback', () => {
  const p = coachPlan(), d = coachData();
  p.phase.weeklySets.背中 = 0;
  p.exercises = p.exercises.slice(0, 2);
  for (const variant of ['standard', 'short', 'alt']) {
    const daily = buildDailyPlan(d, p, today, { variant });
    assert.ok(daily.exercises.every(e => e.part !== '背中'));
  }
});

test('daily plan and progress use seconds for time exercises and omit light records', () => {
  const d = data({
    exercises: [ex({ type: 'time', part: '体幹', name: 'プランク' })],
    sessions: [ses('2026-10-12', [set({ sec: 25 })]), ses('2026-10-18', [set({ sec: 30 })]),
      ses('2026-10-19', [set({ sec: 55 })], { light: true })]
  });
  assert.equal(exerciseProgressComparison(d, 'e1', today).delta, 5);
  assert.equal(buildDailyPlan(d, null, today).exercises[0].targets[0], 35);
});

test('plannedFirstSetResult uses the frozen daily target and never scores another load against it', () => {
  const d = coachData(), p = coachPlan();
  const daily = buildDailyPlan(d, p, today, { variant: 'short' });
  const actual = set({ exerciseId: 'raise', kg: 2, reps: 13 });
  assert.equal(firstSetResult(d, 'raise', today, actual).kind, 'clear');
  assert.deepEqual(plannedFirstSetResult(daily, actual), { kind: 'short', diff: 1 });
  assert.deepEqual(plannedFirstSetResult(daily, { ...actual, reps: 14 }), { kind: 'clear' });
  assert.deepEqual(plannedFirstSetResult(daily, { ...actual, kg: 3 }), { kind: 'newload' });
  assert.equal(plannedFirstSetResult(daily, set()), null);
});

test('preferences and joint answers normalize independently without adding optional fields', () => {
  const d = data({ exercises: [ex({ preference: 'prefer' }), ex({ id: 'b', preference: 'bad' }), ex({ id: 'c' })],
    sessions: [ses(today, [], { feedback: { effort: 'hard', discomfort: ['腕'], jointExercises: ['e1', 'e1', 1, 'missing'] } }),
      ses('2026-10-19', [], { feedback: { jointExercises: [] } }),
      ses('2026-10-18', [], { feedback: { jointExercises: [null] } })] });
  const clean = parseImport(JSON.stringify(d));
  assert.equal(clean.exercises[0].preference, 'prefer');
  for (const item of clean.exercises.slice(1)) assert.ok(!('preference' in item));
  assert.deepEqual(clean.sessions.map(item => item.feedback), [
    { effort: 'hard', discomfort: ['腕'], jointExercises: ['e1'] }, { jointExercises: [] }, undefined]);
});

test('provisional moves use the latest recorded set through today and stable ties within a preference', () => {
  const d = data({
    exercises: [ex(), ex({ id: 'old', name: '旧' }), ex({ id: 'new', name: '新' })],
    sessions: [
      ses(today, [set({ exerciseId: 'new', reps: 8 })], { light: true }),
      ses('2026-10-21', [set({ reps: 12 })]),
      ses('2026-10-18', [set({ exerciseId: 'old', reps: 10 })]),
      ses('2026-10-10', [set({ exerciseId: 'new', reps: 9 })])
    ]
  });
  const moves = () => buildDailyPlan(d, null, today).exercises.map(e => e.exerciseId);
  assert.deepEqual(moves(), ['new']);
  d.exercises[1].preference = 'prefer';
  assert.deepEqual(moves(), ['old']);
  delete d.exercises[1].preference;
  d.exercises[2].preference = 'less';
  assert.deepEqual(moves(), ['old']);
  delete d.exercises[2].preference;
  d.sessions[0].sets.push(set({ exerciseId: 'old', reps: 12 }));
  assert.deepEqual(moves(), ['old']);
});

test('untried provisional moves favor a base exercise and require usable equipment and healthy joints', () => {
  const d = data({ exercises: [
    ex({ id: 'upper', name: '上位' }),
    ex({ id: 'band', name: 'バンド', type: 'band', preference: 'prefer' }),
    ex({ id: 'joint', name: '関節', preference: 'prefer' }),
    ex({ id: 'avoid', name: '除外', preference: 'avoid' }),
    ex({ nextId: 'upper' })
  ] });
  const moves = () => buildDailyPlan(d, null, today, { jointExercises: ['joint'] }).exercises.map(e => e.exerciseId);
  assert.deepEqual(moves(), ['e1']);
  d.exercises.at(-1).archived = true;
  assert.deepEqual(moves(), ['upper']);
  d.exercises[0].archived = true;
  assert.deepEqual(moves(), []);
  d.bands = bands;
  assert.deepEqual(moves(), ['band']);
});

test('provisional part order breaks weekly ties by longest gap across all moves, after explicit priority', () => {
  const d = coachData({ sessions: [
    ses('2026-10-17', [set({ exerciseId: 'other', reps: 9 })]),
    ses('2026-10-15', [set({ exerciseId: 'row', reps: 10, bandId: 'r' })]),
    ses('2026-10-11', [set({ exerciseId: 'legs', reps: 8 })]),
    ses('2026-10-01', [set({ reps: 10 })]),
    ses('2026-10-21', [set({ exerciseId: 'raise', reps: 10, kg: 2 })])
  ] });
  d.exercises.push(ex({ id: 'other', name: '別種目', preference: 'less' }));
  const moves = variant => buildDailyPlan(d, null, today, { variant }).exercises.map(e => [e.exerciseId, e.sets]);
  assert.deepEqual(moves('standard'), [['raise', 3], ['legs', 3]]);
  assert.deepEqual(moves('short'), [['raise', 2], ['legs', 2]]);
  assert.deepEqual(moves('alt'), [['row', 3], ['e1', 3]]);
  d.settings.coach = { priorityParts: ['胸', '背中'] };
  assert.deepEqual(moves('standard'), [['e1', 3], ['row', 3]]);
});

test('provisional weekly progress takes precedence over longer gaps and completed priorities', () => {
  const d = data({
    exercises: [ex(), ex({ id: 'legs', name: 'スクワット', part: '脚' })],
    sessions: [
      ses('2026-10-19', [set({ reps: 10 }), set({ reps: 9 })]),
      ses(today, [set({ exerciseId: 'legs', reps: 8 })])
    ]
  });
  const parts = () => buildDailyPlan(d, null, '2026-10-22').exercises.map(e => e.part);
  assert.deepEqual(parts(), ['脚', '胸']);
  d.settings.coach = { priorityParts: ['胸'], daysPerWeek: 1 };
  assert.deepEqual(parts(), ['脚', '胸']);
  d.sessions[1].sets.push(set({ exerciseId: 'legs', reps: 8 }));
  assert.deepEqual(parts(), ['胸', '脚']);
  d.sessions[0].sets.push(set({ reps: 8 }));
  assert.deepEqual(parts(), ['脚', '胸']);
});

test('provisional name collisions keep the priority part first and use its next distinct move', () => {
  const d = data({ exercises: [
    ex({ name: 'プレス', part: '腕' }),
    ex({ id: 'press', part: '肩', name: 'プレス' }),
    ex({ id: 'raise', part: '肩', name: 'レイズ' })
  ] });
  d.settings.coach = { priorityParts: ['肩'] };
  const moves = () => buildDailyPlan(d, null, today).exercises.map(e => e.exerciseId);
  assert.deepEqual(moves(), ['raise', 'e1']);
  d.exercises.pop();
  assert.deepEqual(moves(), ['press']);
  d.exercises.push(ex({ id: 'legs', name: 'スクワット', part: '脚' }));
  assert.deepEqual(moves(), ['press', 'legs']);
});

for (const [variant, minutes, sec] of [['standard', 5, 300], ['short', 30, 600], ['alt', 5, 300]]) {
  test(`provisional ${variant} tries the next move only when the first set cannot fit`, () => {
    const d = data({
      exercises: [
        ex({ id: 'plank', name: 'プランク', part: '体幹', type: 'time' }),
        ex({ id: 'situp', name: '腹筋', part: '体幹' }),
        ex({ id: 'crunch', name: 'クランチ', part: '体幹' })
      ],
      sessions: [ses('2026-10-18', [set({ exerciseId: 'plank', sec })])]
    });
    d.settings.coach = { minutes };
    let plan = null;
    if (variant === 'alt') {
      d.exercises.push(ex());
      plan = coachPlan({ exercises: [{ exerciseId: 'e1', sets: 3 }] });
    }
    const moves = () => buildDailyPlan(d, plan, today, { variant }).exercises.map(e => [e.exerciseId, e.targets]);
    assert.deepEqual(moves(), [['situp', [10, 10]]]);
    d.sessions[0].sets[0].sec -= 5;
    assert.deepEqual(moves(), [['plank', [sec]]]);
  });
}

test('provisional fallback accounts for rest and time spent on the first part', () => {
  const d = data({
    exercises: [ex(), ex({ id: 'plank', name: 'プランク', part: '体幹', type: 'time' }),
      ex({ id: 'situp', name: '腹筋', part: '体幹' })],
    sessions: [ses('2026-10-18', [set({ exerciseId: 'plank', sec: 150 })])]
  });
  d.settings.coach = { minutes: 10 };
  const daily = buildDailyPlan(d, null, today);
  assert.deepEqual(daily.exercises.map(e => [e.exerciseId, e.sets]), [['e1', 3], ['situp', 1]]);
  assert.equal(daily.estimatedMinutes, 9);
});

test('onePerPart rotates A → B → A by actual records including a newly registered B', () => {
  const d = coachData({ sessions: [] });
  const p = coachPlan({ onePerPart: true, exercises: coachPlan().exercises.slice(0, 3) });
  const back = day => {
    const { exercises } = buildDailyPlan(d, p, day);
    assert.deepEqual(exercises.map(e => e.part).sort(), ['肩', '背中']);
    return exercises.find(e => e.part === '背中');
  };
  assert.equal(back(today).exerciseId, 'row');
  d.sessions.push(ses(today, [set({ exerciseId: 'row', reps: 13, bandId: 'k' })]));
  const b = back('2026-10-21');
  assert.equal(b.name, 'プルアパート');
  assert.equal(b.isNew, true);
  assert.deepEqual(b.targets, [12, 12]);
  d.exercises.push(b.newExercise);
  d.sessions.push(ses('2026-10-21', [set({ exerciseId: b.exerciseId, reps: 12, bandId: 'y' })]));
  assert.equal(back(today).exerciseId, b.exerciseId); // Future records do not count.
  assert.equal(back('2026-10-22').exerciseId, 'row');
});

test('onePerPart limits standard, short and alt only when enabled', () => {
  const d = coachData({ sessions: [] });
  d.exercises.push(ex({ id: 'fly', name: 'フライ' }));
  const p = coachPlan({ onePerPart: true });
  p.exercises.push({ exerciseId: 'fly', sets: 3 });
  const moves = variant => buildDailyPlan(d, p, today, { variant }).exercises.map(e => e.exerciseId);
  assert.deepEqual(moves('standard'), ['row', 'raise']);
  assert.deepEqual(moves('alt'), ['e1', 'legs']);
  const push = p.exercises.find(item => item.exerciseId === 'e1');
  push.target = 601;
  assert.deepEqual(moves('alt'), ['fly', 'legs']);
  delete push.target;
  p.exercises = p.exercises.filter(item => ['e1', 'fly'].includes(item.exerciseId));
  assert.deepEqual(moves('short'), ['e1']);
  for (const variant of ['standard', 'short']) {
    delete p.onePerPart;
    assert.deepEqual(moves(variant), ['e1', 'fly']);
    p.onePerPart = false;
    assert.deepEqual(moves(variant), ['e1', 'fly']);
  }
});

test('onePerPart tries the next move only if no set fits, including rest and the short cap', () => {
  const d = coachData({ sessions: [] });
  const p = coachPlan({ onePerPart: true, exercises: [
    { exerciseId: 'row', sets: 2, target: 13 },
    { newExercise: { name: 'ホールド', part: '肩', type: 'time' }, sets: 2, target: 301 },
    { exerciseId: 'raise', sets: 3, target: 14 }
  ] });
  const moves = variant => buildDailyPlan(d, p, today, { variant }).exercises.map(e => [e.name, e.sets]);
  d.settings.coach = { minutes: 10 };
  assert.deepEqual(moves('standard'), [['ロー', 2], ['レイズ', 2]]);
  d.settings.coach.minutes = 30;
  // In short mode the second exercise now has 450 seconds after one row and a rest.
  p.exercises[1].target = 451;
  assert.deepEqual(moves('short'), [['ロー', 2], ['レイズ', 2]]);
  p.exercises[1].target = 450;
  assert.deepEqual(moves('short'), [['ロー', 1], ['ホールド', 1]]);
  p.exercises[1].target = 301;
  assert.deepEqual(moves('short'), [['ロー', 1], ['ホールド', 1]]);
  p.exercises[1].target = 300;
  assert.deepEqual(moves('short'), [['ロー', 2], ['ホールド', 1]]);
  p.exercises.shift();
  p.exercises[0].target = 601;
  assert.deepEqual(moves('short'), [['レイズ', 2]]);
});

test('onePerPart breaks date ties by preference and uses a registered swap only after exclusions', () => {
  const d = data({ exercises: [
    ex({ preference: 'less' }), ex({ id: 'fly', name: 'フライ' }),
    ex({ id: 'press', name: 'プレス', preference: 'prefer' }),
    ex({ id: 'swap', name: '代替', type: 'time' })
  ] });
  const p = coachPlan({ onePerPart: true, exercises: d.exercises.slice(0, 3)
    .map(e => ({ exerciseId: e.id, sets: 2, target: 15 })) });
  const moves = options => buildDailyPlan(d, p, today, options).exercises.map(e => [e.exerciseId, e.targets]);
  assert.deepEqual(moves(), [['press', [15, 15]]]);
  d.sessions.push(ses(today, [set({ exerciseId: 'press', reps: 15 })]));
  assert.deepEqual(moves(), [['fly', [15, 15]]]);
  d.exercises[1].preference = 'avoid';
  assert.deepEqual(moves(), [['e1', [15, 15]]]);
  d.sessions[0].sets.push(set({ exerciseId: 'e1', reps: 15 }));
  assert.deepEqual(moves(), [['press', [15, 15]]]);
  d.exercises[0].archived = true;
  assert.deepEqual(moves({ jointExercises: ['press'] }), [['swap', [30, 30]]]);
  assert.deepEqual(moves({ avoidParts: ['胸'] }), []);
});

test('onePerPart replaces even a lone archived exercise or an unavailable band prescription', () => {
  const d = data({ exercises: [ex(), ex({ id: 'old', name: '旧種目', archived: true }),
    ex({ id: 'band', name: 'バンド', type: 'band' })] });
  const moves = item => buildDailyPlan(d, coachPlan({ onePerPart: true, exercises: [{ ...item, sets: 2 }] }),
    today).exercises.map(e => e.exerciseId);
  assert.deepEqual(moves({ exerciseId: 'old' }), ['e1']);
  assert.deepEqual(moves({ exerciseId: 'band' }), ['e1']);
  d.bands = bands;
  assert.deepEqual(moves({ exerciseId: 'band', bandId: 'missing' }), ['e1']);
});

test('onePerPart tries all registered swaps in rotation order when a single plan slot is blocked', () => {
  const d = data({
    exercises: [ex({ archived: true }), ex({ id: 'hold', name: 'ホールド', type: 'time' }),
      ex({ id: 'press', name: 'プレス' })],
    sessions: [ses('2026-10-15', [set({ exerciseId: 'hold', sec: 295 })]),
      ses('2026-10-18', [set({ exerciseId: 'press', reps: 8 })])]
  });
  d.settings.coach = { minutes: 5 };
  const p = coachPlan({ onePerPart: true, exercises: [{ exerciseId: 'e1', sets: 2 }] });
  const moves = () => buildDailyPlan(d, p, today).exercises.map(e => [e.exerciseId, e.targets]);
  assert.deepEqual(moves(), [['hold', [300]]]);
  d.sessions[0].sets[0].sec = 300; // 305 seconds no longer fit.
  assert.deepEqual(moves(), [['press', [9, 9]]]);
  d.sessions[0].sets[0].sec = 295;
  d.exercises[2].preference = 'prefer';
  assert.deepEqual(moves(), [['hold', [300]]]);
});

test('onePerPart keeps a second registered swap when the first duplicates another part’s name', () => {
  const d = data({ exercises: [ex({ name: 'プレス', part: '腕' }),
    ex({ id: 'old', part: '肩', name: '旧', archived: true }),
    ex({ id: 'press', part: '肩', name: 'プレス' }), ex({ id: 'raise', part: '肩', name: 'レイズ' })] });
  const p = coachPlan({ onePerPart: true, priority: ['腕', '肩'],
    exercises: [{ exerciseId: 'e1', sets: 2 }, { exerciseId: 'old', sets: 2 }] });
  assert.deepEqual(buildDailyPlan(d, p, today).exercises.map(e => e.exerciseId), ['e1', 'raise']);
});

test('onePerPart provisional alt rotates only practiced moves, oldest first', () => {
  const d = data({
    exercises: [ex(), ex({ id: 'squat', part: '脚', name: 'スクワット' }),
      ex({ id: 'lunge', part: '脚', name: 'ランジ' })],
    sessions: [ses('2026-10-15', [set({ exerciseId: 'squat', reps: 10 })]),
      ses('2026-10-18', [set({ exerciseId: 'lunge', reps: 8 })])]
  });
  const p = coachPlan({ exercises: [{ exerciseId: 'e1', sets: 2 }] });
  const moves = () => buildDailyPlan(d, p, today, { variant: 'alt' }).exercises.map(e => e.exerciseId);
  assert.deepEqual(moves(), ['lunge']);
  p.onePerPart = false;
  assert.deepEqual(moves(), ['lunge']);
  p.onePerPart = true;
  assert.deepEqual(moves(), ['squat']);
  d.sessions.push(ses(today, [set({ exerciseId: 'squat', reps: 11 })]));
  assert.deepEqual(moves(), ['lunge']);
});

test('onePerPart provisional alt never substitutes an untried progression for a practiced move', () => {
  const d = data({
    exercises: [ex(), ex({ id: 'advanced', name: '上位', part: '脚', preference: 'prefer' }),
      ex({ id: 'base', name: '基本', part: '脚', nextId: 'advanced', type: 'time' })],
    sessions: [ses('2026-10-18', [set({ exerciseId: 'base', sec: 30 })])]
  });
  d.settings.coach = { minutes: 5 };
  const p = coachPlan({ onePerPart: true, exercises: [{ exerciseId: 'e1', sets: 2 }] });
  const moves = () => buildDailyPlan(d, p, today, { variant: 'alt' }).exercises.map(e => e.exerciseId);
  assert.deepEqual(moves(), ['base']);
  d.sessions[0].sets[0].sec = 305;
  assert.deepEqual(moves(), []);
});

test('manual swaps ignore a missing plan band and its target, using registered history or the default', () => {
  const d = coachData();
  const p = coachPlan({ onePerPart: true, exercises: [
    { exerciseId: 'row', sets: 2, bandId: 'missing', target: 19 }, coachPlan().exercises[2]
  ] });
  const swap = () => {
    const { load, targets } = replacementPrescription(d, 'row', 2, today, p);
    return [load.bandId, targets];
  };
  assert.deepEqual(swap(), ['k', [13, 11]]);
  d.sessions[0].sets.forEach(s => { s.bandId = 'removed'; });
  assert.deepEqual(swap(), ['y', [10, 10]]);
  d.sessions.push(ses('2026-10-15', [set({ exerciseId: 'row', bandId: 'r', reps: 7 })]));
  assert.deepEqual(swap(), ['r', [8, 8]]);
  p.exercises[0].bandId = 'y';
  assert.deepEqual(swap(), ['y', [19, 19]]);
});

test('only the provisional alt fallback limits each part to one move on an active plan', () => {
  const d = restedCoachData();
  d.exercises.push(ex({ id: 'extra', name: '別種目' }), ex({ id: 'lunge', name: 'ランジ', part: '脚' }));
  d.sessions.push(ses('2026-10-10', [set({ exerciseId: 'lunge', reps: 10 })]));
  const p = coachPlan({ exercises: coachPlan().exercises.slice(0, 3) });
  const moves = variant => buildDailyPlan(d, p, today, { variant }).exercises.map(e => e.name);
  assert.deepEqual(moves('standard'), ['ロー', 'レイズ', 'プルアパート']);
  assert.deepEqual(moves('alt'), ['腕立て', 'ランジ']);
  p.exercises.push({ exerciseId: 'legs', sets: 2 }, { exerciseId: 'lunge', sets: 2 });
  assert.deepEqual(moves('alt'), ['スクワット', 'ランジ']);
  p.exercises = p.exercises.slice(-2);
  assert.deepEqual(moves('short'), ['スクワット', 'ランジ']);
});

test('same-part ranking keeps the other part in place and swaps exclude duplicates and blocked moves', () => {
  const d = coachData();
  d.exercises[0].preference = 'less';
  for (const [id, preference] of [['other'], ['best', 'prefer'], ['skip', 'avoid'], ['joint'], ['deleted']]) {
    d.exercises.push(ex({ id, name: id, preference, archived: id === 'deleted' }));
  }
  d.sessions[0].feedback = { jointExercises: ['joint'] };
  const plan = coachPlan({ priority: ['胸', '肩'], exercises: d.exercises.map(e => ({ exerciseId: e.id, sets: 1 })) });
  const before = structuredClone(d);
  for (const p of [plan, null]) {
    const moves = buildDailyPlan(d, p, today).exercises;
    assert.deepEqual(moves.filter(e => e.part === '胸').map(e => e.exerciseId), p ? ['best', 'other', 'e1'] : ['best']);
    assert.notEqual(moves[1].part, '胸');
  }
  assert.deepEqual(swapCandidates(d, 'other').map(e => e.id), ['best', 'e1']);
  assert.deepEqual(swapCandidates(d, 'e1', { excludeIds: ['other'] }).map(e => e.id), ['best']);
  assert.deepEqual(swapCandidates(d, 'e1', { avoidParts: ['胸'] }), []);
  assert.deepEqual(d, before);
});

test('joint report survives unrelated feedback and replaces just one move using its own prescription', () => {
  const d = restedCoachData();
  d.exercises.push(ex({ id: 'other', name: '代替', type: 'time', part: '背中' }));
  d.sessions[0].feedback = { jointExercises: ['row'] };
  d.sessions.push(ses(today, [], { feedback: { effort: 'easy', discomfort: [] } }),
    ses('2026-10-21', [], { feedback: { jointExercises: [] } }));
  const p = coachPlan({ exercises: coachPlan().exercises.slice(0, 2) });
  const daily = () => buildDailyPlan(d, p, today);
  assert.deepEqual(daily().exercises.map(e => e.exerciseId), ['other', 'raise']);
  assert.deepEqual(daily().exercises[0].targets, [30, 30, 30]);
  d.sessions[2].feedback.jointExercises = [];
  assert.equal(daily().exercises[0].exerciseId, 'row');
  d.exercises[1].preference = 'avoid';
  assert.equal(daily().exercises[0].exerciseId, 'other');
});

test('live targets scale symmetrically, respect load, bounds and preserve first-set scoring', () => {
  const reps = ex(), timed = ex({ type: 'time' });
  const targets = Object.freeze([10, 8, 2]);
  assert.deepEqual(adjustRemainingTargets(reps, targets, 13, true), [10, 10, 4]);
  assert.deepEqual(adjustRemainingTargets(reps, targets, 7, true), [10, 6, 1]);
  assert.deepEqual(adjustRemainingTargets(reps, targets, 11, true), targets);
  assert.deepEqual(adjustRemainingTargets(reps, targets, 20, false), targets);
  assert.deepEqual(adjustRemainingTargets(timed, [30, 25], 39, true), [30, 25]);
  assert.deepEqual(adjustRemainingTargets(timed, [30, 25], 40, true), [30, 30]);
  assert.deepEqual(adjustRemainingTargets(timed, [30, 10], 10, true), [30, 5]);
  assert.deepEqual(adjustRemainingTargets(reps, targets, 200, true), [10, 11, 5]);
  const actual = set({ reps: 7 });
  const adjusted = adjustRemainingTargets(reps, targets, actual.reps, true);
  assert.deepEqual(plannedFirstSetResult({ exercises: [{ ...reps, exerciseId: 'e1', load: {}, targets: adjusted }] },
    actual), { kind: 'short', diff: 3 });
});

test('H2: imported prescriptions drive history, feed and counts at the recorded load only', () => {
  const planned = [{ exerciseId: 'row', target: 10, bandId: 'r', kg: null }];
  const d = coachData();
  d.sessions.push(ses(today, [set({ exerciseId: 'row', bandId: 'r', reps: 10 })],
    { planned: [...planned, { exerciseId: 'raise', target: -2 }, null] }));
  const restored = parseImport(JSON.stringify(d));
  assert.deepEqual(restored.sessions.at(-1).planned, planned);
  assert.ok(!('planned' in restored.sessions[0]));
  assert.equal(clearCount(restored, 'row'), 1);
  assert.equal(lineHistory(restored, 'row').at(-1).value, 10);
  assert.match(feed(restored, today).find(item => item.kind === 'clear').text, /10.*突破/);
  restored.sessions.at(-1).sets[0].bandId = 'k';
  assert.equal(clearCount(restored, 'row'), 0);
});

test('H4: a renamed, joint-excluded coach exercise cannot come back under a suffix', () => {
  const d = restedCoachData(), p = coachPlan();
  const original = resolvePlanExercise(d, p.exercises[2]);
  d.exercises.push({ ...original.newExercise, name: '変更後' });
  d.sessions[0].feedback = { jointExercises: [original.exerciseId] };
  const { exercises } = buildDailyPlan(d, p, today);
  assert.ok(exercises.some(e => e.part === '背中' && e.exerciseId === 'row'));
  assert.ok(!exercises.some(e => e.exerciseId === original.exerciseId || e.name === original.name));
});

test('comparison uses month only within 21 to 45 days and selection explains the weekly gap once', () => {
  const d = data({ sessions: [ses('2026-09-04', [set({ reps: 9 })]), ses(today, [set({ reps: 10 })])] });
  assert.equal(exerciseProgressComparison(d, 'e1', today).kind, 'since');
  d.sessions[0].date = '2026-09-05';
  assert.equal(exerciseProgressComparison(d, 'e1', today).kind, 'month');
  assert.equal(buildDailyPlan(coachData({ sessions: [] }), coachPlan(), today).reason, '今週は背中・肩ともに未実施です。');
});

for (const mode of ['provisional', 'planned', 'rotating']) {
  test(`${mode} separates chest and shoulders, keeps the skipped part for alt and explains a solo day`, () => {
    const d = coachData({ sessions: [ses('2026-10-19', [set({ reps: 11 })])] });
    d.exercises = d.exercises.filter(e => ['胸', '肩'].includes(e.part));
    d.exercises.push(ex({ id: 'press', name: '肩プレス', part: '肩' }));
    d.settings.coach = { priorityParts: ['胸', '肩'] };
    const p = mode === 'provisional' ? null : coachPlan({
      onePerPart: mode === 'rotating', priority: ['胸', '肩'],
      exercises: d.exercises.map(e => ({ exerciseId: e.id, sets: 3 }))
    });
    const menu = variant => buildDailyPlan(d, p, today, { variant });
    const parts = variant => menu(variant).exercises.map(e => e.part);
    for (const variant of ['standard', 'short']) {
      assert.deepEqual(parts(variant), ['肩']);
      assert.match(menu(variant).reason, /胸と肩.*別の日.*肩に集中/);
    }
    assert.deepEqual(parts('alt'), ['胸']);
    d.sessions = [];
    assert.deepEqual(parts('standard'), ['胸']);
    d.exercises.push(ex({ id: 'squat', name: 'スクワット', part: '脚' }));
    p?.exercises.push({ exerciseId: 'squat', sets: 3 });
    assert.deepEqual(parts('standard'), ['胸', '脚']);
    assert.deepEqual(parts('short'), ['胸', '脚']);
    assert.deepEqual(parts('alt'), mode === 'planned' ? ['肩', '肩'] : ['肩']);
  });

  test(`${mode} skips completed substitutes when separating chest and shoulders`, () => {
    const d = coachData({ sessions: [] });
    d.exercises = d.exercises.filter(e => e.id !== 'row');
    const priority = ['胸', '肩', '脚'];
    d.settings.coach = { priorityParts: priority, daysPerWeek: 1 };
    const p = mode === 'provisional' ? null : coachPlan({
      onePerPart: mode === 'rotating', priority,
      exercises: d.exercises.map(e => ({ exerciseId: e.id, sets: 3 }))
    });
    if (p) p.phase.weeklySets = { 胸: 3, 肩: 3, 脚: 3 };
    const parts = variant => buildDailyPlan(d, p, today, { variant }).exercises.map(e => e.part);
    const done = id => [10, 9, 8].map(reps => set({ exerciseId: id, reps }));
    d.sessions = [ses('2026-10-19', done('legs'))];
    assert.deepEqual(parts('standard'), ['胸']);
    assert.deepEqual(parts('short'), ['胸']);
    d.sessions[0].sets.push(...done('e1'), ...done('raise'));
    d.settings.coach.priorityParts = ['脚', '胸', '肩'];
    if (p) p.priority = d.settings.coach.priorityParts;
    assert.deepEqual(parts('standard'), ['脚', '胸']);
  });

  test(`${mode} excludes the counterpart of a part already trained today across variants`, () => {
    const d = coachData({ sessions: [] });
    const p = mode === 'provisional' ? null : coachPlan({ onePerPart: mode === 'rotating' });
    for (const [exerciseId, conflict] of [['e1', '肩'], ['raise', '胸']]) {
      d.sessions = [ses(today, [set({ exerciseId, reps: 10 })])];
      for (const variant of ['standard', 'short', 'alt']) {
        const menu = buildDailyPlan(d, p, today, { variant });
        assert.ok(menu.exercises.every(ex => ex.part !== conflict), variant);
        assert.deepEqual(menu.avoidParts, []);
      }
      assert.ok(buildDailyPlan(d, p, '2026-10-21').exercises.some(ex => ex.part === conflict));
    }
  });

  test(`${mode} alt skips a conflicting second part and can choose a fifth part`, () => {
    const d = coachData({ sessions: [] });
    const priority = ['背中', '脚', '肩', '胸', '腕'];
    d.settings.coach = { priorityParts: priority };
    const p = mode === 'provisional' ? null : coachPlan({
      onePerPart: mode === 'rotating', priority,
      exercises: d.exercises.map(e => ({ exerciseId: e.id, sets: 2 }))
    });
    const alt = () => buildDailyPlan(d, p, today, { variant: 'alt' }).exercises.map(e => e.part);
    assert.deepEqual(alt(), ['肩']);
    d.exercises.push(ex({ id: 'curl', part: '腕', name: 'カール' }));
    p?.exercises.push({ exerciseId: 'curl', sets: 2 });
    assert.deepEqual(alt(), ['肩', '腕']);
  });
}

test('focus is optional text and follows each candidate through resolution, fitting and swaps', () => {
  const d = coachData({ sessions: [] }), p = coachPlan();
  const parse = () => parsePlan(JSON.stringify(p));
  const item = p.exercises[0], draft = p.exercises[2];
  for (const invalid of [null, 42, false, [], {}]) {
    item.focus = invalid;
    assert.equal(parse(), null);
  }
  for (const blank of [undefined, '']) {
    item.focus = blank;
    assert.equal(resolvePlanExercise(d, parse().exercises[0]).focus, '');
  }
  item.focus = '広背筋を鍛えます。';
  draft.focus = '背中上部を狙います。';
  const parsed = parse();
  assert.equal(resolvePlanExercise(d, parsed.exercises[2]).focus, draft.focus);
  assert.deepEqual(buildDailyPlan(d, parsed, today).exercises.map(e => e.focus), [item.focus, '', draft.focus]);
  assert.equal(buildDailyPlan(d, parsed, today, { variant: 'short' }).exercises[0].focus, item.focus);
  assert.equal(replacementPrescription(d, 'row', 2, today, parsed).focus, item.focus);
  assert.equal(replacementPrescription(d, 'row', 2, today, null).focus, '');
  assert.equal(buildDailyPlan(d, null, today).exercises[0].focus, '');
});

test('short reserves one set per move before seconds, counting completed work and every rest', () => {
  const items = ['a', 'b'].map(exerciseId => ({ exerciseId, type: 'time', sets: 2, targets: [60, 60] }));
  const fit = (minutes, completed = [], variant = 'short') => {
    const result = fitDailyPlan(items, variant, { restSec: 90, coach: { minutes } }, completed);
    assert.ok(result.estimatedMinutes <= Math.min(10, minutes));
    return result.exercises.map(e => [e.exerciseId, e.targets]);
  };
  assert.deepEqual(fit(4), [['a', [60]], ['b', [60]]]);
  assert.deepEqual(fit(4, [], 'standard'), [['a', [60, 60]]]);
  assert.deepEqual(fit(6), [['a', [60, 60]], ['b', [60]]]);
  assert.deepEqual(fit(6, [{ exerciseId: 'a' }, { exerciseId: 'a' }]), [['a', [60, 60]], ['b', [60]]]);
  assert.deepEqual(fit(3, [{ exerciseId: 'b' }]), [['b', [60]]]);
  items[0].targets = [280, 275];
  assert.deepEqual(fit(30), [['a', [280]], ['b', [60, 60]]]);
  items[0].targets[0] = 301;
  assert.deepEqual(fit(30, [{ exerciseId: 'b' }]), [['a', [301]], ['b', [60]]]);
});

test('split sessions supply one normal first set per date for line, flat and progress without losing sets', () => {
  for (const pair of [[8, 11], [11, 8]]) {
    const d = data({ sessions: [
      ses('2026-10-18', [set({ reps: 12 })]),
      ses('2026-10-19', [set({ reps: 77 })], { light: true }),
      ...pair.map((reps, i) => ses('2026-10-19', [set({ reps }), set({ reps: 30 })], { id: 's' + i }))
    ] });
    const before = structuredClone(d);
    assert.deepEqual(history(d, 'e1', today).values, [pair[0], 12]);
    assert.deepEqual(line(d, 'e1', today), { kind: 'line', value: 13 });
    assert.deepEqual(exerciseProgressComparison(d, 'e1', today).points.map(p => p.value), [12, pair[0]]);
    assert.deepEqual(weeklyPartSets(d, today), { 胸: 5 });
    assert.deepEqual(d, before);
  }
  const d = withHistory([12, 13, 14, 15, 14]);
  d.sessions.push(ses(d.sessions[0].date, [set({ reps: 19 })], { id: 'evening' }));
  assert.deepEqual(line(d, 'e1', today), { kind: 'down', value: 14 });
});

test('a later split cannot supply a different load or trigger a same-day transfer', () => {
  const d = withHistory([10, 9], ex({ type: 'weight' }), { kg: 4 });
  d.sessions.push(ses(d.sessions[0].date, [set({ kg: 6, reps: 20 })], { id: 'later' }));
  assert.deepEqual(history(d, 'e1', today), { load: 4, values: [10, 9] });
  assert.equal(latestLoadTransfer(d, 'e1', today), null);
});

test('next stage must be active and allowed by both latest answers, even on the threshold', () => {
  const d = withHistory([20], ex({ nextId: 'next' }));
  const next = ex({ id: 'next', part: '肩', name: '次' });
  d.exercises.push(next);
  const check = allowed => assert.deepEqual(line(d, 'e1', today),
    allowed ? { kind: 'up', next: '次' } : { kind: 'line', value: 21 });
  check(true);
  next.archived = true;
  check(false);
  next.archived = false;
  next.preference = 'avoid';
  check(false);
  next.preference = 'less';
  d.sessions[0].feedback = { jointExercises: ['next'] };
  d.sessions.push(ses(today, [], { feedback: { effort: 'just' } }),
    ses('2026-10-21', [], { feedback: { discomfort: [], jointExercises: [] } }));
  check(false);
  d.sessions[1].feedback = { jointExercises: [], discomfort: ['肩'] };
  check(false);
  d.sessions[1].feedback.discomfort = [];
  check(true);
});

test('coaching highlights later sets at the same load, using the most recent comparable normal day', () => {
  const row = (reps, bandId = 'k') => set({ exerciseId: 'row', bandId, reps });
  const d = coachData({ sessions: [
    ses('2026-10-16', [row(12), row(9), row(8)]),
    ses('2026-10-17', [row(16, 'r'), row(14, 'r')]),
    ses('2026-10-18', [row(12), row(15), row(15)], { light: true })
  ] });
  const s = ses(today, [row(12), row(11), row(9)]);
  const review = () => sessionCoaching(d, s, null, today);
  assert.match(review().headline, /ロー.*後半.*3回/);
  assert.match(review().detail, /1セット目.*12回.*2〜3セット目.*17回.*20回/);
  // Isolate maintenance from the separate increase back to the black band.
  d.sessions.splice(1, 1);
  s.sets[2].bandId = 'r';
  assert.match(review().headline, /維持/);
  s.sets.pop();
  assert.match(review().headline, /維持/);
  s.sets[0].reps = 10;
  assert.match(review().detail, /12回.*10回/);
  assert.doesNotMatch(review().headline, /維持|伸び/);
});

test('coaching prioritizes actual maximum load across moves and distinguishes a return to a prior load', () => {
  const raise = (kg, reps) => set({ exerciseId: 'raise', kg, reps });
  const d = coachData();
  const s = ses(today, [set({ reps: 15 }), set({ exerciseId: 'row', reps: 16, bandId: 'k' }),
    raise(2, 11), raise(2.5, 8)]);
  const review = () => sessionCoaching(d, s, null, today);
  assert.match(review().headline, /レイズ.*最高重量/);
  assert.match(review().detail, /2kg.*2\.5kg.*8回/);
  d.sessions.push(ses('2026-10-16', [raise(3, 9)]));
  s.sets = [raise(2.5, 8)];
  assert.match(review().headline, /前回より負荷/);
  assert.doesNotMatch(review().headline, /最高/);
  s.sets = [set({ exerciseId: 'row', reps: 9, bandId: 'k' })];
  d.sessions[0].sets.forEach(set => { set.bandId = 'r'; });
  assert.match(review().detail, /赤.*黒.*9回/);
  s.sets[0].bandId = 'unknown';
  assert.doesNotMatch(review().headline, /更新|伸び/);
});

for (const [exerciseId, key, low, high] of [['raise', 'kg', 5, 7], ['row', 'bandId', 'r', 'k']]) {
  test(`coaching ignores zero reps for current and previous maximum ${key}`, () => {
    const move = (load, reps) => set({ exerciseId, [key]: load, reps });
    const past = ses('2026-10-19', [move(low, 10)]);
    const d = coachData({ sessions: [past] });
    const s = ses(today, [move(high, 0)]);
    const review = () => sessionCoaching(d, s, null, today);
    assert.doesNotMatch(review().headline + review().detail, /更新|上げ|0回できました/);
    assert.match(review().detail, /0回/);
    past.sets.push(move(high, 0), move(null, 0));
    s.sets.push(move(high, 8));
    assert.match(review().headline, /更新/);
    assert.match(review().detail, /8回できました/);
  });

  test(`coaching requires recorded ${key} for each later set`, () => {
    const move = (load, reps) => set({ exerciseId, [key]: load, reps });
    const past = ses('2026-10-19', [move(low, 10), move(null, 7)]);
    const d = coachData({ sessions: [past] });
    const s = ses(today, [move(low, 10), move(null, 9)]);
    const result = sessionCoaching(d, s, null, today);
    assert.match(result.headline, /10回を維持/);
    assert.doesNotMatch(result.headline + result.detail, /後半|同じ負荷/);
    assert.deepEqual(compareSets(d.exercises.find(e => e.id === exerciseId), s.sets, past.sets).changes, [0, null]);
  });
}

test('coaching respects seconds, recorded targets, load changes, first sessions and light sessions', () => {
  const d = data({ exercises: [ex({ type: 'time', name: 'プランク' })] });
  const s = ses(today, [set({ sec: 35 })]);
  const review = () => sessionCoaching(d, s, null, today);
  assert.match(review().headline, /初回/);
  assert.match(review().detail, /35秒/);
  d.sessions.push(ses('2026-10-18', [set({ sec: 30 })]));
  assert.match(review().headline, /1セット目.*5秒/);
  assert.match(review().detail, /30秒.*35秒.*ライン.*35秒/);
  s.planned = [{ exerciseId: 'e1', target: 40 }];
  assert.doesNotMatch(review().detail, /到達/);
  s.sets[0].sec = 30;
  s.planned[0].target = 30;
  assert.match(review().headline, /目安.*30秒.*到達/);
  s.light = true;
  assert.match(review().headline, /軽め/);
  assert.doesNotMatch(review().headline, /到達|更新/);
  const changed = ses(today, [set({ exerciseId: 'raise', kg: 1, reps: 16 })], {
    planned: [{ exerciseId: 'raise', kg: 2, target: 12 }]
  });
  assert.doesNotMatch(sessionCoaching(coachData(), changed, null, today).headline, /到達|伸び/);
});

test('coaching is pure before and after saving, counts split days once, and previews tomorrow with exclusions', () => {
  const p = coachPlan({ onePerPart: true });
  p.phase.weeklySets = { 背中: 3, 肩: 4, 胸: 3, 脚: 0 };
  const d = coachData();
  d.sessions[0].light = true;
  d.sessions.push(ses(today, [set({ reps: 6 })], { id: 'morning' }),
    ses('2026-10-21', [set({ reps: 99 })], { feedback: { discomfort: [] } }));
  const s = ses(today, [set({ reps: 9 }), set({ reps: 8 })], { feedback: { discomfort: ['背中', '胸'] } });
  const before = structuredClone([d, s, p]);
  const result = sessionCoaching(d, s, p, today);
  assert.deepEqual([d, s, p], before);
  assert.deepEqual(Object.keys(result), ['headline', 'detail', 'weekSummary', 'nextPreview']);
  assert.doesNotMatch(result.headline, /初回/);
  assert.equal(result.weekSummary, '今週は2日、計6セットです。背中・胸は週目標を達成しました。週目標まで肩があと4セットです。');
  assert.equal(result.nextPreview, '次回の候補は肩のレイズです。');
  assert.doesNotMatch(Object.values(result).join(''), /えらい|お疲れさま|無理しないで/);
  d.sessions.push(structuredClone(s));
  assert.deepEqual(sessionCoaching(d, s, p, today), result);
  assert.equal(sessionCoaching(d, s, null, today, { weekStartsMonday: false }).weekSummary, '今週は3日、計7セットです。');
  s.feedback.jointExercises = ['raise'];
  assert.match(sessionCoaching(d, s, p, today).nextPreview, /候補はありません/);
});

test('split day coaching preserves the order of exclusions and explicit clears when replacing a saved session', () => {
  const p = coachPlan({ exercises: [{ exerciseId: 'raise', sets: 3, kg: 2 }] });
  const a = ses(today, [set({ reps: 9 })], { id: 'a' });
  const b = ses(today, [set({ reps: 8 })], { id: 'b' });
  const d = coachData({ sessions: [a, b] });
  const preview = session => sessionCoaching(d, session, p, today).nextPreview;
  const allowed = '次回の候補は肩のレイズです。';
  const blocked = '現在の条件に合う次回の候補はありません。';
  for (const feedback of [{ discomfort: ['肩'] }, { jointExercises: ['raise'] }]) {
    const clear = { discomfort: [], jointExercises: [] };
    a.feedback = feedback;
    b.feedback = clear;
    assert.equal(preview(a), allowed);
    assert.equal(preview({ ...b, feedback }), blocked);
    b.feedback = feedback;
    a.feedback = clear;
    assert.equal(preview(a), blocked);
    assert.equal(preview({ ...b, feedback: clear }), allowed);
  }
});

test('coaching switches plans at the next date and does not count an empty session', () => {
  const d = coachData({ sessions: [] }), p = coachPlan();
  p.phase.start = '2026-10-21';
  p.exercises = [{ exerciseId: 'legs', sets: 3 }];
  const result = sessionCoaching(d, ses(today, []), p, today);
  assert.equal(result.weekSummary, '今週は0日、計0セットです。');
  assert.equal(result.nextPreview, '次回の候補は脚のスクワットです。');
});

test('coach principles distinguish evidence, programming choices and stop criteria', () => {
  const { research, rules, safety } = COACH_PRINCIPLES;
  const text = id => research.find(r => r.id === id).text;
  assert.match(text('acsm-2026'), /週2日以上.*週10セット前後.*少なくても/);
  assert.match(text('pelland-2026'), /総量.*上積み.*頻度.*筋肥大/);
  assert.match(text('kikuchi-2017'), /腕立て.*胸.*上腕三頭筋/);
  assert.match(text('kubo-2019'), /太もも前.*お尻.*もも裏/);
  assert.match(text('morton-2018'), /体重1kg.*1\.6g.*必達量ではありません/);
  assert.match(rules.join(''), /もも裏.*膝.*股関節/);
  assert.equal(safety.url, 'https://kennet.mhlw.go.jp/information/exercise/s-00-008');
  assert.match(safety.text, /発熱.*強い不調.*休み.*胸痛.*ふらつき.*冷や汗.*強い関節痛.*中止.*別の種目でも続けません/);
});
