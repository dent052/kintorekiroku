let ac,
  timer,
  frame,
  sound = false;
try {
  sound = localStorage.getItem('kintore:breakSound') === '1';
} catch {}
export function soundEnabled() {
  return sound;
}
export function toggleSound() {
  if (!sound) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return false;
    ac ??= new Audio();
    ac.resume().catch(() => {});
  }
  localStorage.setItem('kintore:breakSound', sound ? '0' : '1');
  sound = !sound;
  if (sound) tone(600, 900, 0, 0.1, 0.06);
  return true;
}
function tone(a, b, delay, d, v) {
  if (!sound) return;
  const o = ac.createOscillator(),
    g = ac.createGain(),
    t = ac.currentTime + delay;
  o.frequency.setValueAtTime(a, t);
  o.frequency.exponentialRampToValueAtTime(b, t + d);
  g.gain.setValueAtTime(0.001, t);
  g.gain.exponentialRampToValueAtTime(v, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.001, t + d);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + d);
}

export function burst(index, final, msg, badge, hit = false) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  closeFx();
  const level = final && index > 1 ? 3 : Math.min(index, 2);
  const fx = document.createElement('div');
  fx.className = 'shoutfx';
  fx.setAttribute('role', 'status');
  fx.innerHTML = `<canvas></canvas><div class="hit"><label></label>
<svg viewBox="0 0 384 98" role="img" aria-label="BREAK!"><defs><linearGradient id="metal" x2="0" y2="1"><stop stop-color="#fff"/><stop offset=".59" stop-color="#fff"/><stop offset=".6" stop-color="#ffdd9b"/><stop offset="1" stop-color="#ffb537"/></linearGradient></defs>
<g transform="translate(23 6) skewX(-12)" fill="url(#metal)" fill-rule="evenodd">
<path d="M0 0H48L59 11V34L50 42L59 49V75L48 86H0ZM22 17V34H37V17ZM22 51V69H37V51Z"/>
<path transform="translate(64)" d="M0 0H49L60 11V43L49 54L63 86H39L27 56H22V86H0ZM22 18V38H38V18Z"/>
<path transform="translate(131)" d="M0 0H54V19H22V34H49V51H22V67H54V86H0Z"/>
<path transform="translate(188)" d="M0 86L17 0H51L67 86H44L42 71H25L22 86ZM27 53H39L33 16Z"/>
<path transform="translate(259)" d="M0 0H22V32L41 0H66L39 41L64 86H37L22 53V86H0Z"/>
<path transform="translate(328)" d="M0 0H27L22 59H4ZM2 65H24V86H2Z"/></g></svg><p></p><b></b></div>`;
  fx.dataset.level = level;
  if (hit) fx.classList.add('victory');
  fx.querySelector('label').textContent =
    (hit ? '★ ' : '') + (final && index > 1 ? 'FINAL SET' : 'SET ' + String(index).padStart(2, '0'));
  fx.querySelector('p').textContent = msg;
  fx.querySelector('b').textContent = badge;
  const skip = document.createElement('button');
  skip.type = 'button';
  skip.textContent = '×';
  skip.setAttribute('aria-label', '閉じる');
  skip.className = 'dismiss-break';
  fx.append(skip);
  fx.addEventListener('click', closeFx);
  fx.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeFx();
  });
  document.body.append(fx);
  timer = setTimeout(closeFx, 2140);
  try {
    if (sound) {
      ac ??= new (window.AudioContext || window.webkitAudioContext)();
      ac.resume().catch(() => {});
    }
    tone(105, 490, 0, 0.21, 0.07);
    tone(175, 39, 0.215, 0.48, 0.32);
    tone(1080, 90, 0.215, 0.09, 0.1);
    [440, 554, 659, 880, 1109]
      .slice(0, level + 2)
      .forEach((f, j) => tone(f, f, 0.25 + j * 0.085, 0.41, 0.065));
  } catch {
    sound = false;
  }
  if (still) return;
  const c = fx.querySelector('canvas'),
    ctx = c.getContext('2d'),
    w = (c.width = innerWidth),
    h = (c.height = innerHeight),
    start = performance.now();
  const shards = Array.from({ length: 75 + level * 45 }, () => [
    Math.random() * 6.28,
    Math.random() * Math.max(w, h) * 0.93 + 60,
    Math.random() * 5 + 1,
    Math.random(),
  ]);
  function paint(t) {
    const s = (t - start) / 1000;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.105);
    if (s < 0.22) {
      ctx.fillStyle = '#ffd777';
      ctx.fillRect(-w / 2, 0, (w * s) / 0.22, 3);
    } else {
      const u = s - 0.22,
        r = 1 - Math.exp(-3 * u);
      ctx.globalAlpha = Math.max(0, 1 - 1.7 * u);
      ctx.strokeStyle = '#ffad50';
      ctx.lineWidth = 10 * (1 - r);
      ctx.beginPath();
      ctx.arc(0, 0, w * r, 0, 7);
      ctx.stroke();
      for (const [a, v, z, q] of shards) {
        ctx.save();
        ctx.rotate(a);
        ctx.translate(v * r, 0);
        ctx.globalAlpha = Math.max(0, 1 - u * 0.55) * q;
        ctx.fillStyle = q > 0.76 ? '#fff4be' : q > 0.45 ? '#ff9a20' : '#ff4212';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(z * (3 + 16 * (1 - r)), z);
        ctx.lineTo(-z, z * 1.5);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
    frame = requestAnimationFrame(paint);
  }
  frame = requestAnimationFrame(paint);
}

export function closeFx() {
  clearTimeout(timer);
  if (frame) cancelAnimationFrame(frame);
  document.querySelector('.shoutfx')?.remove();
}
