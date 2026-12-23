// The mascot takeover. One world runs across both TVs: the mascot flies over the other
// team's screen, crosses to its own and lands there. Every frame of every screen is drawn, copied and
// encoded on one PC, so: only transform and opacity move, nothing uses clip-path or a
// gradient while it moves, and nothing large keeps moving once the mascot has landed.
class Celebration {
  // `host` is the W x H stage to play on; `shake` an element in it to rattle on impact.
  constructor(host, W, H, shake = null) {
    Object.assign(this, { host, W, H, shake });
    this.queue = [];
  }

  play(job) {
    if (this.queue.length < 3) this.queue.push(job);
    if (!this.busy) this.next();
  }

  async next() {
    const job = this.queue.shift();
    this.busy = Boolean(job);
    if (!job) return;
    await this.run(job);
    this.next();
  }

  // `team`: { color, name }. `art`: an SVG facing the way it flies. `dir`: 1 flies right, -1 left.
  // `role`: 'scorer' for the TV it lands on, 'other' for the one it crosses first.
  run({ team, word, dir, role, art, onHit, onEnd }) {
    const { W, H } = this;
    const HIT = 950;
    const END = 4600;
    const box = document.createElement('div');
    box.className = 'party';
    box.style.cssText = `--c:${team.color};--ink:${inkOn(team.color)}`;
    this.host.append(box);
    const add = (cls, css = '', html = '') => {
      const el = document.createElement('div');
      el.className = cls;
      el.style.cssText = css;
      el.innerHTML = html;
      box.append(el);
      return el;
    };
    const go = (el, frames, duration, delay = 0, easing = 'ease-out') => el.animate(frames, { duration, delay, easing, fill: 'both' });
    const scorer = role === 'scorer';
    const shake = (at, size) => this.shake && go(this.shake, [0, 1, -0.8, 0.6, -0.4, 0.2, 0].map((k, i) => ({ transform: `translate(${k * size * dir}px, ${(i % 2 ? 1 : -1) * k * size * 0.5}px) rotate(${k * size * 0.02}deg)` })), 520, at, 'linear');

    // slashes of team color race ahead of the mascot
    const from = `translateX(${-1.6 * W * dir}px) skewX(${-18 * dir}deg)`;
    const to = `translateX(${1.6 * W * dir}px) skewX(${-18 * dir}deg)`;
    const lead = scorer ? 330 : 0;
    const bolts = () => ['#fff', team.color, INK, team.color].forEach((color, i) => {
      go(add('bolt', `top:${i * 25 - 2}%;height:29%;background:${color}`), [{ transform: from }, { transform: to }], 620, lead + [60, 0, 110, 30][i], 'linear');
    });

    if (scorer) {
      const field = add('field');
      go(field, [{ transform: `translateX(${-1.1 * W * dir}px)` }, { transform: 'none' }], 300, 560);
      const wedges = Array.from({ length: 20 }, (_, i) => [i * 18, i * 18 + 9].map((a) => `${100 * Math.cos(a * Math.PI / 180)} ${100 * Math.sin(a * Math.PI / 180)}`).join('L'));
      const rays = add('rays', '', `<svg viewBox="-100 -100 200 200"><path d="${wedges.map((w) => `M0 0L${w}Z`).join('')}" fill="#fff3"/></svg>`);
      go(rays, [{ transform: 'scale(0)' }, { transform: 'scale(1) rotate(12deg)' }], 380, HIT);
    } else {
      go(add('dark'), [{ opacity: 0 }, { opacity: 0.62, offset: 0.1 }, { opacity: 0.62, offset: 0.88 }, { opacity: 0 }], END - 500, 500, 'linear');
      shake(520, 60);
    }
    bolts();

    // the mascot, with a ghost trailing it
    const size = Math.min(W, H) * (W > H ? 0.74 : 0.92);
    const y = H * (W > H ? 0.38 : 0.36) - size / 2;
    const shift = scorer ? -W : 0;
    const x = (k) => dir > 0 ? k * W + shift - size / 2 : W - (k * W + shift) - size / 2;
    const pose = (k, scale, tilt) => `translate(${x(k)}px, ${y}px) rotate(${tilt * dir}deg) scale(${scale})`;
    for (const [lag, opacity] of [[70, 0.4], [0, 1]]) {
      const beast = add('beast', `width:${size}px;height:${size}px;opacity:${opacity}`, art);
      go(beast, [{ transform: pose(-0.6, 1.5, -14) }, { transform: pose(1.5, 1.5, 8) }], HIT - 100, 100 + lag, 'cubic-bezier(.45,0,.9,.7)');
      // done with once it has landed, or left for the other TV
      if (lag || !scorer) go(beast, [{ opacity }, { opacity: 0 }], 80, HIT + lag);
      else {
        beast.animate([
          { transform: pose(1.5, 1.5, 8) }, { transform: pose(1.5, 0.82, -4), offset: 0.04 }, { transform: pose(1.5, 1.08, 2), offset: 0.09 },
          { transform: pose(1.5, 1, 0), offset: 0.14 }, { transform: pose(1.5, 1.05, -3), offset: 0.4 }, { transform: pose(1.5, 1, 3), offset: 0.65 }, { transform: pose(1.5, 1.05, 0) },
        ], { duration: END - HIT, delay: HIT, fill: 'forwards' });
      }
    }

    if (scorer) {
      shake(HIT, 46);
      const ring = add('ring', `width:${size}px;height:${size}px;left:${W / 2 - size / 2}px;top:${y}px`);
      go(ring, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(.5)', opacity: 1, offset: 0.05 }, { transform: 'scale(2.6)', opacity: 0 }], 700, HIT);
      const colors = ['#fff', INK, '#ffd21f', '#fff'];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const far = W * (0.32 + ((i * 7) % 10) / 22);
        const s = 44 + ((i * 13) % 50);
        const [dx, dy] = [Math.cos(a) * far, Math.sin(a) * far * 0.75];
        go(add('shard', `left:${W / 2}px;top:${y + size / 2}px;border-width:0 ${s * 0.4}px ${s}px ${s * 0.6}px;border-bottom-color:${colors[i % 4]}`), [
          { transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.02 },
          { transform: `translate(${dx}px, ${dy}px) rotate(${i * 50}deg)`, opacity: 1, offset: 0.45, easing: 'ease-in' },
          { transform: `translate(${dx * 1.15}px, ${dy + H}px) rotate(${i * 90}deg)`, opacity: 1 },
        ], 2300, HIT, 'cubic-bezier(.1,.7,.3,1)');
      }
      const fit = Math.min(H * 0.27, (W * 0.94) / (word.length * 0.5));
      const top = W > H ? H * 0.87 - fit : H * 0.72 - fit / 2;
      const text = add('word', `top:${top}px;font-size:${fit}px`, [...word].map((c) => `<span>${c}</span>`).join(''));
      [...text.children].forEach((c, i) => go(c, [
        { transform: 'translateY(-120%) scale(3.4)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.6 }, { transform: 'scale(1.12, .84)', offset: 0.75 }, { transform: 'none', opacity: 1 },
      ], 420, HIT + 140 + i * 45, 'ease-in'));
      const who = add('team-name', `top:${top + fit * 1.03}px;font-size:${H * (W > H ? 0.085 : 0.055)}px`);
      who.textContent = team.name;
      go(who, [{ opacity: 0, transform: 'translateY(60px)' }, { opacity: 1, transform: 'none' }], 300, HIT + 700);
      go(add('flash'), [{ opacity: 0 }, { opacity: 0.9, offset: 0.1 }, { opacity: 0 }], 330, HIT - 30);
      // and out the far side, uncovering the new score
      box.animate([{ translate: '0 0' }, { translate: `${W * 1.05 * dir}px 0` }], { duration: 380, delay: END - 380, easing: 'ease-in', fill: 'forwards' });
      setTimeout(() => onHit?.(), HIT + 200);
    }
    return new Promise((done) => setTimeout(() => { box.remove(); onEnd?.(); done(); }, END));
  }
}

// What to shout for `n` new points. Basketball scores every few seconds, so it gets no
// takeover, only a pop of the number. The feed gives totals, so a touchdown usually
// arrives as 6, or as 7 or 8 once the extra points are in.
function shout(leagueKey, n) {
  if (leagueKey === 'nfl' || leagueKey === 'ncaaf') return n >= 6 && n <= 8 ? 'TOUCHDOWN' : n === 3 ? 'FIELD GOAL' : n > 8 ? `+${n}` : '';
  if (leagueKey === 'nhl' || leagueKey === 'mls' || leagueKey === 'epl') return n === 1 ? 'GOAL' : `${n} GOALS`;
  if (leagueKey === 'mlb') return n === 1 ? 'RUN SCORES' : `${n} RUNS SCORE`;
  return '';
}
