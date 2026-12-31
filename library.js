// Only exercises the user selects are copied into the saved collection.
export const library = [
  ['スクワット', '脚'], ['腕立て伏せ', '胸'], ['プランク', '体幹', 'time'],
  ['ベンチプレス', '胸', 'weight'], ['ラットプルダウン', '背中', 'weight'],
  ['レッグプレス', '脚', 'weight'], ['ヒップリフト', '脚'], ['膝つき腕立て伏せ', '胸'],
  ['デッドバグ', '体幹'], ['かかと上げ', '脚'], ['ランジ', '脚'],
  ['ブルガリアンスクワット', '脚'], ['バーベルスクワット', '脚', 'weight'],
  ['レッグカール', '脚', 'weight'], ['レッグエクステンション', '脚', 'weight'],
  ['ヒップスラスト', '脚', 'weight'], ['懸垂', '背中'], ['斜め懸垂', '背中'],
  ['デッドリフト', '背中', 'weight'], ['シーテッドロー', '背中', 'weight'],
  ['ダンベルロウ', '背中', 'weight'], ['チェストプレス', '胸', 'weight'],
  ['ダンベルプレス', '胸', 'weight'], ['ダンベルフライ', '胸', 'weight'],
  ['インクラインベンチプレス', '胸', 'weight'], ['ディップス', '胸'],
  ['ショルダープレス', '肩', 'weight'], ['サイドレイズ', '肩', 'weight'],
  ['リアレイズ', '肩', 'weight'], ['アームカール', '腕', 'weight'],
  ['ハンマーカール', '腕', 'weight'], ['プレスダウン', '腕', 'weight'],
  ['クランチ', '体幹'], ['レッグレイズ', '体幹'], ['サイドプランク', '体幹', 'time'],
  ['バイシクルクランチ', '体幹'], ['マウンテンクライマー', '全身', 'time'],
  ['バーピー', '全身'], ['ジャンピングジャック', '全身', 'time'],
  ['バンドロウ', '背中', 'band'], ['バンドプレス', '胸', 'band'],
  ['バックエクステンション', '背中'], ['バードドッグ', '背中'], ['パイクプッシュアップ', '肩'],
  ['バンドカール', '腕', 'band'], ['バンドプルアパート', '背中', 'band'],
  ['バンドオーバーヘッドプレス', '肩', 'band'], ['ワイド膝つき腕立て伏せ', '胸']
].map(([name, part, type = 'reps']) => ({ name, part, type }));

export const starters = [
  { title: '自宅で全身', names: ['スクワット', '腕立て伏せ', 'プランク'] },
  { title: 'ジムで全身', names: ['チェストプレス', 'ラットプルダウン', 'レッグプレス'] },
  { title: '体幹に集中', names: ['クランチ', 'ヒップリフト', 'サイドプランク'] }
];

export function searchKey(text) {
  return text.normalize('NFKC').toLowerCase().replace(/\s/g, '')
    .replace(/[ぁ-ゖ]/g, char => String.fromCharCode(char.charCodeAt(0) + 96));
}

export function sameExercise(a, b) {
  return a.type === b.type && searchKey(a.name) === searchKey(b.name);
}

// Prioritize less-trained areas this week. Home options need no equipment.
const places = {
  home: ['スクワット','腕立て伏せ','プランク','バックエクステンション','パイクプッシュアップ',
    'ヒップリフト','膝つき腕立て伏せ','サイドプランク','バードドッグ','ランジ','クランチ','デッドバグ'],
  gym: ['レッグプレス','チェストプレス','ラットプルダウン','ショルダープレス','アームカール',
    'クランチ','レッグカール','ダンベルプレス','シーテッドロー','サイドレイズ','ハンマーカール',
    'レッグレイズ','レッグエクステンション','ダンベルフライ','ダンベルロウ','プレスダウン','リアレイズ']
};

export function routineChoices(place, partSets) {
  const choices = places[place].map(name => library.find(item => item.name === name));
  const byPart = [...new Set(choices.map(item => item.part))]
    .sort((a, b) => (partSets[a] ?? 0) - (partSets[b] ?? 0));
  return byPart.flatMap(part => choices.filter(item => item.part === part));
}
