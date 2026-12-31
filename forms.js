import { searchKey } from './library.js';

// Names are matched exactly after normalization. Never guess a movement from a
// substring (e.g. a knee push-up and a push-up need different illustrations).
const guides = new Map();
function add(names, id, steps, video, example) {
  const frames = steps.length === 1 ? ['hold'] : steps.length === 3 ? ['start', 'mid', 'end'] : ['start', 'end'];
  const guide = { id, steps, video, example, images: frames.map(frame => './forms/' + id + '/' + frame + '.webp') };
  for (const name of names.split('|')) guides.set(searchKey(name), guide);
}

add('スクワット|自重スクワット', 'bodyweight-squat',
  ['足を肩幅に開く', 'お尻を後ろに引いてしゃがむ'], 'bw-squat');
add('ゴブレットスクワット', 'goblet-squat',
  ['ダンベルを胸の前で持つ', '足裏をつけたまましゃがむ'], 'db-goblet-squat');
add('ダンベルスクワット', 'dumbbell-squat', ['両手にダンベルを持つ', 'お尻を後ろに引いてしゃがむ']);
add('バーベルスクワット', 'squat', ['肩の後ろにバーを担ぐ', '股関節と膝を曲げてしゃがむ'], 'barbell-squat');
add('ランジ|リバースランジ|バックランジ', 'reverse-lunge', ['背すじを伸ばして立つ', '片足を後ろに引いて腰を落とす']);
add('ブルガリアンスクワット|ブルガリアンスプリットスクワット', 'bulgarian-split-squat',
  ['後ろ足を安定した台に置く', '前足に体重を乗せて腰を落とす'], 'db-bulgarian-split-squat');
add('ヒップリフト|グルートブリッジ', 'glute-bridge', ['仰向けで膝を立てる', '肩から膝が一直線になるまでお尻を上げる']);
add('ヒップスラスト', 'hip-thrusts', ['肩甲骨の下を台に当てる', '足裏で床を押してお尻を上げる']);
add('かかと上げ|踵上げ|カーフレイズ', 'calf-raises', ['両足で立つ', 'かかとをゆっくり上げる']);
add('レッグプレス', 'leg-press', ['背もたれに腰をつけて押す', '腰が浮かない範囲で膝を曲げる'], 'machine-leg-press');
add('レッグカール', 'leg-curl', ['うつ伏せで足首をパッドの下へ', '膝を曲げてかかとを引く'], 'machine-lying-leg-curl');
add('レッグエクステンション', 'leg-extension', ['すねの下部をパッドに当てる', '膝を伸ばして持ち上げる'], 'machine-leg-extension');
add('バンドレッグカール|チューブレッグカール', 'band-lying-leg-curl',
  ['バンドを低い位置に固定し、うつ伏せに', '太ももを床につけたまま膝を曲げる']);

add('腕立て伏せ|腕立て|プッシュアップ', 'push-up', ['頭からかかとまで一直線に', '肘を曲げて胸を下ろす'], 'bw-pushup');
add('膝つき腕立て伏せ|膝付き腕立て伏せ|膝つき腕立て|膝付き腕立て|膝つきプッシュアップ|膝付きプッシュアップ|ひざつき腕立て伏せ',
  'knee-push-up', ['膝をつき、頭から膝まで一直線に', '肘を曲げて胸を下ろし、床を押して戻る'],
  null, 'modified-pushup/vid-20084674');
add('ワイド膝つき腕立て伏せ|ワイド膝付き腕立て伏せ|ワイド膝つき腕立て|ワイド膝付き腕立て|ワイド膝つきプッシュアップ|ワイド膝付きプッシュアップ',
  'knee-push-up', ['膝をつき、肩幅より広めに手を開く', '胸を広げながら下ろし、床を押して戻る']);
add('インクライン腕立て伏せ|インクラインプッシュアップ', 'incline-push-up',
  ['安定した台に両手を置く', '体をまっすぐ保って胸を近づける']);
add('壁腕立て伏せ|壁腕立て', 'wall-push-up', ['胸の高さで壁に手をつく', '肘を曲げて体を壁に近づける']);
add('チェストプレス', 'chest-press-machine', ['胸の横でグリップを握る', '背中をつけたまま前へ押す'], 'machine-chest-press');
add('ベンチプレス', 'bench-press', ['胸の上でバーを支える', '胸に向かってゆっくり下ろす'], 'barbell-bench');
add('インクラインベンチプレス', 'incline-bench-press', ['傾斜台でバーを支える', '胸の上部に向かって下ろす'], 'barbell-incline-bench');
add('ダンベルプレス|ダンベルベンチプレス', 'dumbbell-chest-press', ['胸の上でダンベルを支える', '肘を曲げて胸の左右に下ろす']);
add('ダンベルフライ', 'dumbbell-fly', ['胸の上で肘を軽く曲げる', '肘の角度を保って両腕を開く'], 'db-chest-fly');
add('ディップス', 'dips', ['平行棒の上で体を支える', '肘を曲げて体を下ろす'], 'bw-dip');
add('バンドプルアパート|チューブプルアパート', 'band-pull-apart',
  ['胸の高さで両手を前に伸ばしてバンドを持つ', '肩甲骨を寄せながら左右に引き開く']);
add('バンドオーバーヘッドプレス|チューブオーバーヘッドプレス|バンドショルダープレス|チューブショルダープレス',
  'band-overhead-press', ['両足でバンドを踏み、両手を肩の高さに構える', '腰を反らさず頭上へ押し上げる']);
add('バンドプレス|バンドチェストプレス', 'band-chest-press', ['背後に固定したバンドを持つ', '胸の横から前へ押す']);

add('シーテッドバンドローイング|シーテッドバンドロウ|シーテッドバンドロー|バンドロウ|バンドロー|バンドローイング|チューブローイング',
  'band-row', ['両足にバンドを掛け、膝を軽く曲げて座る', '上体を起こしたまま肘を後ろに引く'],
  null, 'seated-row/vid-20084669');
add('シーテッドロー|シーテッドロウ|シーテッドローイング', 'seated-cable-row',
  ['両足を台に置き、腕を伸ばす', '肘を引いてグリップをお腹へ'], 'cable-seated-row');
add('ダンベルロウ|ダンベルロー|ワンハンドダンベルロウ|ワンハンドダンベルロー|ワンハンドローイング',
  'dumbbell-row', ['片手と片膝を台に置く', '脇腹に向かって肘を引く'], 'db-row');
add('懸垂|プルアップ', 'pull-up', ['順手でバーを握る', '肘を引いて体を上げる'], 'bw-pullup');
add('斜め懸垂|インバーテッドロウ', 'inverted-row', ['低いバーにぶら下がる', '体を一直線に保ち胸をバーへ']);
add('ラットプルダウン', 'lat-pulldown', ['頭上のバーを広めに握る', '肘を下げて胸の上部まで引く'], 'machine-lat-pulldown-wide');
add('デッドリフト', 'deadlift', ['股関節と膝を曲げてバーを握る', 'バーを脚に沿わせて立ち上がる']);
add('バックエクステンション|スーパーマン', 'superman', ['うつ伏せで両腕を前に伸ばす', '両手と両足を少し浮かせる']);
add('バードドッグ', 'bird-dog', ['四つんばいになる', '片腕と反対の脚をまっすぐ伸ばす']);

add('ショルダープレス|ダンベルショルダープレス', 'dumbbell-shoulder-press', ['座って肩の高さで構える', '頭上にダンベルを押し上げる']);
add('サイドレイズ|ダンベルサイドレイズ|ラテラルレイズ', 'lateral-raises',
  ['体の横で肘を軽く曲げる', '肩の高さまで両腕を横に上げる'], 'db-lateral-raise');
add('リアレイズ', 'rear-delt-fly', ['股関節から上体を倒す', '肘を軽く曲げたまま両腕を開く']);
add('パイクプッシュアップ', 'pike-push-up', ['手と足で支え、お尻を高く上げる', '肘を曲げて頭を床に近づける']);
add('アームカール|ダンベルカール', 'biceps-curl', ['手のひらを前に向ける', '肘の位置を保って曲げる'], 'db-curl');
add('ハンマーカール', 'hammer-curls', ['手のひらを内に向ける', '親指を上に向けて肘を曲げる']);
add('プレスダウン|トライセプスプレスダウン', 'tricep-pushdowns', ['脇を締めてロープを握る', '肘を伸ばして押し下げる'], 'cable-pushdown-rope');
add('バンドカール|チューブカール', 'band-bicep-curl', ['両足でバンドを踏む', '肘を脇につけて曲げる']);

add('プランク|フロントプランク', 'plank', ['肩の下に肘を置き、頭からかかとまで一直線に保つ']);
add('サイドプランク', 'side-plank', ['横向きで肩の下に肘を置き、腰を浮かせて保つ']);
add('デッドバグ', 'dead-bug', ['仰向けで腕を上げ、両膝を曲げる', '腰を浮かせず片腕と反対の脚を伸ばす']);
add('クランチ', 'crunches', ['仰向けで膝を立てる', 'お腹を丸めて肩を浮かせる']);
add('レッグレイズ', 'leg-raises', ['仰向けで脚を浮かせる', '腰を反らさずに両脚を上げる']);
add('バイシクルクランチ', 'bicycle-crunch', ['片肘を反対の膝へ近づける', '左右を入れ替えてひねる']);
add('マウンテンクライマー', 'mountain-climbers', ['両手で支え、片膝を胸へ', '引き寄せる膝を入れ替える'], 'bw-mountain-climber');
add('バーピー|バーピージャンプ', 'burpees', ['両手を床につき、脚を後ろに伸ばして胸を下ろす', '床を押して足を手元へ', '上に跳ぶ'], 'bw-burpee');
add('ジャンピングジャック', 'jumping-jacks', ['両足をそろえて立つ', '跳びながら脚を開き、両手を上げる']);

// The log can use the same name for different equipment.
const bands = new Map([
  ['プルアパート', 'バンドプルアパート'], ['オーバーヘッドプレス', 'バンドオーバーヘッドプレス'],
  ['ショルダープレス', 'バンドオーバーヘッドプレス'],
  ['レッグカール', 'バンドレッグカール'], ['シーテッドロー', 'バンドロウ'],
  ['シーテッドロウ', 'バンドロウ'], ['シーテッドローイング', 'バンドロウ'],
  ['アームカール', 'バンドカール'], ['チェストプレス', 'バンドプレス']
]);

export function formGuide(ex) {
  if (typeof ex?.name !== 'string') return null;
  let key = searchKey(ex.name).replace(/\([左右]\)$/, '');
  if (ex.type === 'weight' && key === 'スクワット') key = 'ゴブレットスクワット';
  if (ex.type === 'band') {
    key = bands.get(key) ?? key;
    if (!/バンド|チューブ/.test(key)) return null;
  }
  return guides.get(key) ?? null;
}
