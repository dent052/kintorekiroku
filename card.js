// An optional highlight includes only the chosen exercise name and set result.
export function workoutCard({ date, days, weekDays, sets, exercises, bests, breaks, highlight }) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  canvas.setAttribute('role', 'img');
  const stats = highlight ? [['セット', sets], ['種目', exercises], ['通算日数', days]] : [['種目', exercises], breaks ? ['突破', breaks] : ['今週の日数', weekDays],
    bests ? ['自己ベスト', bests] : ['通算日数', days]];
  const footer = bests ? '通算 ' + days + ' 日目' : '今日も、積み重ねた。';
  canvas.setAttribute('aria-label', date + ' 通算' + days + '日目 ' + exercises + '種目 ' +
    sets + 'セット 今週' + weekDays + '日' + (breaks ? ' 突破' + breaks + '種目' : '') +
    (bests ? ' 自己ベスト' + bests + '種目' : '') + (highlight ? ' ' + highlight.title + ' ' + highlight.result : ''));
  const ctx = canvas.getContext('2d');
  const orange = '#ff7048', white = '#fffdf7', pale = '#b6c7e7';
  function label(text, x, y, size, color = white, width = 920, font = 'sans-serif') {
    ctx.fillStyle = color;
    ctx.font = '900 ' + size + 'px ' + font;
    ctx.fillText(String(text), x, y, width);
  }
  function stripe(x, y, width, height, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  }
  if (highlight) {
    const bg = ctx.createLinearGradient(60, 1020, 990, 120);
    bg.addColorStop(0, '#101729');
    bg.addColorStop(0.68, '#60222a');
    bg.addColorStop(1, '#b13c19');
    stripe(0, 0, 1080, 1350, bg);
    ctx.save();
    ctx.transform(1, 0, -0.55, 1, 0, 0);
    for (let x = 620; x < 1800; x += 46) stripe(x, 0, 3, 1350, '#ff996530');
    ctx.restore();
    const bolt = new Path2D('M 976 185 L 1128 185 L 899 443 L 1034 443 L 605 859 L 773 540 L 643 540 Z');
    const light = ctx.createLinearGradient(0, 185, 0, 840);
    light.addColorStop(0, '#ffe49e');
    light.addColorStop(.5, '#ff7b36');
    light.addColorStop(1, '#f33818');
    ctx.fillStyle = light;
    ctx.fill(bolt);
  } else {
    const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
    bg.addColorStop(0, '#293f6a');
    bg.addColorStop(1, '#0e1932');
    stripe(0, 0, 1080, 1350, bg);
    ctx.save();
    ctx.translate(872, 490);
    for (let i = 0; i < 80; i++) {
      ctx.rotate(Math.PI / 40);
      stripe(350, -3, i % 5 ? 22 : 56, 7, '#425983');
    }
    ctx.lineWidth = 58;
    ctx.strokeStyle = '#314972';
    ctx.beginPath();
    ctx.arc(0, 0, 282, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.strokeStyle = orange;
    ctx.beginPath();
    ctx.arc(0, 0, 282, 1.14 * Math.PI, 1.72 * Math.PI);
    ctx.stroke();
    ctx.restore();
  }
  label(highlight ? 'SET  /  HIGHLIGHT' : 'WORKOUT  /  LOG', 76, 110, 38);
  ctx.textAlign = 'right';
  label(date.replaceAll('-', '.'), 1004, 110, 38, pale);
  ctx.textAlign = 'left';
  stripe(76, 158, 928, 3, '#61769b');
  ctx.save();
  ctx.transform(1, 0, -0.13, 1, 0, 0);
  label(breaks ? 'BREAK!' : bests ? 'BEST!' : 'DONE!', 116, 380, 152, white, 668);
  ctx.restore();
  if (highlight) {
    label(highlight.title, 76, 485, 48, white, 554);
    label(highlight.score, 70, 708, 206, '#ffdf90', 535);
    label(highlight.result, 76, 815, 47, white, 530);
  } else {
    label(sets, 62, 721, 364, white, 608, '"Barlow Condensed", sans-serif');
    label(sets === 1 ? 'SET' : 'SETS', 80, 803, 62, orange);
  }
  stripe(76, 889, 928, 3, '#61769b');
  for (const [i, [title, count]] of stats.entries()) {
    const x = 76 + i * 324;
    label(title, x, 984, 39, pale);
    label(count, x, 1118, 112, white, 270);
  }
  stripe(76, 1192, 928, 3, '#61769b');
  label(footer, 76, 1282, 42);
  ctx.textAlign = 'right';
  label('筋トレ記録', 1004, 1282, 40, pale);
  return canvas;
}
