// What flies across the screen when a team scores, and sits beside its score.
// In order: a picture the venue supplied, the team's logo (when logos are on and it loaded),
// a mascot (the made-up demo teams), then a burning ball for the sport in the team's color.
// Everything is drawn facing right in a 400 x 400 box; `edge` is the outline, `art` sits on top.
const INK = '#120c14';
const mirror = (points) => {
  const right = points.map(([x, y]) => [400 - x, y]).reverse();
  return `M${[...points, ...right].map((p) => p.join(' ')).join('L')}Z`;
};
const both = (shape) => `${shape}<g transform="matrix(-1 0 0 1 400 0)">${shape}</g>`;

const MASCOTS = {
  HAR: {
    edge: 'M42 262C44 130 150 62 250 74C318 82 368 124 378 186C384 222 376 246 360 272C352 246 334 234 308 232C298 250 280 262 262 268L286 318L226 296L232 352L170 312L148 362L112 304L58 330L72 282Z',
    fill: '#2f7bf0',
    art: `<path d="M42 262C44 130 150 62 250 74C180 92 120 140 108 214L160 196L130 246L196 226L170 272L236 252L226 296L232 352L170 312L148 362L112 304L58 330L72 282Z" fill="#12397f"/>
      <path d="M292 122C346 124 374 156 378 190C383 224 376 246 360 272C352 246 334 234 308 232C280 224 268 204 270 176Z" fill="#ffb81c"/>
      <path d="M270 196C300 204 330 206 364 200C340 222 312 230 296 228C280 220 272 210 270 196Z" fill="#c97a00"/>
      <path d="M176 122L286 160L272 184C236 186 200 164 176 122Z" fill="#fff"/><circle cx="252" cy="168" r="11" fill="${INK}"/>
      <path d="M166 106L296 150L290 164L186 134Z" fill="${INK}"/>`,
  },
  MET: {
    edge: 'M8 40C90 52 150 70 214 112C300 96 376 158 380 246C382 330 316 386 238 382C160 378 108 322 110 244L20 214L88 206L30 142L118 162Z',
    fill: '#ffb300',
    art: `<path d="M8 40C90 52 150 70 214 112L172 150L118 162L30 142L88 206L110 244L62 220L20 214L88 206Z" fill="#ff6a00"/>
      <path d="M60 78C130 92 180 120 214 150L150 220L104 176L130 172Z" fill="#fff0a8"/>
      <circle cx="246" cy="248" r="118" fill="#8a3b1e"/><path d="M246 130A118 118 0 0 1 246 366A150 150 0 0 0 246 130Z" fill="#5f2412"/>
      <circle cx="180" cy="300" r="20" fill="#5f2412"/><circle cx="222" cy="166" r="14" fill="#5f2412"/><circle cx="318" cy="308" r="16" fill="#3f160a"/>
      <path d="M176 206L240 236L232 262C204 262 184 240 176 206Z" fill="#fff0a8"/><path d="M334 206L270 236L278 262C306 262 326 240 334 206Z" fill="#fff0a8"/>
      <path d="M194 294L222 282L240 296L258 282L276 296L294 282L318 294C300 338 212 338 194 294Z" fill="${INK}"/>`,
  },
  RIV: {
    edge: mirror([[200, 118], [160, 106], [88, 18], [70, 150], [28, 222], [76, 238], [62, 282], [120, 292], [158, 352], [200, 384]]),
    fill: '#8fa3b3',
    art: both(`<path d="M160 106L88 18L70 150L28 222L76 238L62 282L120 292L104 214L150 170Z" fill="#4c5f70"/>
      <path d="M102 56L92 138L140 122Z" fill="${INK}"/>
      <path d="M200 232L172 244L112 232L128 286L166 346L200 372Z" fill="#fff"/>
      <path d="M200 118L186 200L200 236Z" fill="#4c5f70"/>
      <path d="M108 184L176 216L166 238C138 238 116 218 108 184Z" fill="#ffe14a"/><path d="M96 168L184 208L178 222L108 190Z" fill="${INK}"/>
      <path d="M200 272L164 274L176 300L200 312Z" fill="${INK}"/><path d="M200 322L160 312L150 306L168 342L200 358Z" fill="${INK}"/><path d="M164 314L180 319L174 336Z" fill="#fff"/>`),
  },
  PIN: {
    edge: 'M52 112A52 52 0 0 1 138 72Q200 48 262 72A52 52 0 0 1 348 112Q352 142 338 158Q366 226 334 288Q288 372 200 374Q112 372 66 288Q34 226 62 158Q48 142 52 112Z',
    fill: '#8b5a2b',
    art: both(`<circle cx="98" cy="112" r="26" fill="#4c2c10"/><path d="M62 158Q34 226 66 288L92 262L82 220L104 206L76 184Z" fill="#5e3816"/>
      <path d="M200 226Q122 226 122 290Q130 352 200 354Z" fill="#e7c79a"/>
      <path d="M112 166L182 196L174 220C142 220 120 200 112 166Z" fill="#fff"/><circle cx="160" cy="204" r="9" fill="${INK}"/><path d="M100 148L188 186L182 202L112 172Z" fill="${INK}"/>
      <path d="M200 232Q158 232 162 254Q176 274 200 276Z" fill="${INK}"/><path d="M200 290L148 290Q154 338 200 342Z" fill="${INK}"/><path d="M154 290L174 290L166 316Z" fill="#fff"/><path d="M200 342Q176 340 170 328Q186 316 200 322Z" fill="#d8344a"/>`),
  },
  SUM: {
    edge: 'M20 122L112 186L200 40L288 186L380 122L342 346L58 346Z',
    fill: '#fff2b0',
    art: `<path d="M20 122L112 186L200 40L200 346L58 346Z" fill="#fff8d8"/><path d="M200 40L288 186L380 122L342 346L200 346Z" fill="#f3b61f"/>
      <path d="M50 296L350 296L342 346L58 346Z" fill="#a01b3c"/><path d="M200 176L232 224L200 272L168 224Z" fill="#d8264f"/><path d="M200 176L232 224L200 224Z" fill="#ff7b98"/>
      <circle cx="106" cy="248" r="17" fill="#2f7bf0"/><circle cx="294" cy="248" r="17" fill="#2f7bf0"/>${[100, 150, 200, 250, 300].map((x) => `<circle cx="${x}" cy="321" r="10" fill="#fff2b0"/>`).join('')}`,
  },
  NOR: {
    edge: 'M200 8L238 128L318 82L272 162L392 200L272 238L318 318L238 272L200 392L162 272L82 318L128 238L8 200L128 162L82 82L162 128Z',
    fill: '#cfe6ff',
    art: `<path d="M200 200L82 82L162 128ZM200 200L318 82L272 162ZM200 200L318 318L238 272ZM200 200L82 318L128 238Z" fill="#7a56ff"/><path d="M200 200L82 82L128 162ZM200 200L318 82L238 128ZM200 200L318 318L272 238ZM200 200L82 318L162 272Z" fill="#b9a4ff"/>
      <path d="M200 8L238 162L200 200ZM392 200L238 238L200 200ZM200 392L162 238L200 200ZM8 200L162 162L200 200Z" fill="#fff"/><path d="M200 8L162 162L200 200ZM392 200L238 162L200 200ZM200 392L238 238L200 200ZM8 200L162 238L200 200Z" fill="#9cc6ff"/>`,
  },
  BAY: {
    edge: 'M200 14L226 14L226 60A142 142 0 0 1 281 83L314 50L350 86L317 119A142 142 0 0 1 340 174L386 174L386 226L340 226A142 142 0 0 1 317 281L350 314L314 350L281 317A142 142 0 0 1 226 340L226 386L174 386L174 340A142 142 0 0 1 119 317L86 350L50 314L83 281A142 142 0 0 1 60 226L14 226L14 174L60 174A142 142 0 0 1 83 119L50 86L86 50L119 83A142 142 0 0 1 174 60L174 14Z',
    fill: '#b8772e',
    art: `<circle cx="200" cy="200" r="126" fill="none" stroke="#f0c27a" stroke-width="16"/><circle cx="200" cy="200" r="98" fill="#7d0f22"/>
      ${[0, 45, 90, 135].map((a) => `<rect x="188" y="100" width="24" height="200" fill="#d99a4e" transform="rotate(${a} 200 200)"/>`).join('')}
      <circle cx="200" cy="200" r="46" fill="#fff"/><path d="M200 166L209 191L236 191L214 207L222 233L200 217L178 233L186 207L164 191L191 191Z" fill="#c4122f"/>`,
  },
  DES: {
    edge: 'M96 196A66 66 0 0 1 88 76A96 96 0 0 1 262 58A78 78 0 0 1 340 190L286 204L330 204L166 392L206 268L120 268L152 200Z',
    fill: '#59606e',
    art: `<path d="M96 196A66 66 0 0 1 88 76A96 96 0 0 1 262 58A70 70 0 0 0 190 92A60 60 0 0 0 120 130A50 50 0 0 0 96 196Z" fill="#a9b2c2"/>
      <path d="M196 150L300 150L258 214L330 204L166 392L206 268L120 268Z" fill="#ffd21f"/><path d="M196 150L240 150L176 246L236 246L166 392L206 268L120 268Z" fill="#fff3a6"/>
      <path d="M112 96L176 118L168 138C140 138 120 122 112 96Z" fill="#fff"/><path d="M292 96L228 118L236 138C264 138 284 122 292 96Z" fill="#fff"/>`,
  },
};


const FLAME = '<path d="M8 40C90 52 150 70 214 112L172 150L118 162L30 142L88 206L110 244L62 220L20 214L88 206Z" fill="#ff6a00"/><path d="M60 78C130 92 180 120 214 150L150 220L104 176L130 172Z" fill="#fff0a8"/>';
const FACE = `<path d="M176 206L240 236L232 262C204 262 184 240 176 206Z" fill="#fff"/><path d="M334 206L270 236L278 262C306 262 326 240 334 206Z" fill="#fff"/>
  <path d="M168 190L244 226L238 240L172 212ZM342 190L266 226L272 240L338 212Z" fill="${INK}"/><circle cx="222" cy="244" r="8" fill="${INK}"/><circle cx="288" cy="244" r="8" fill="${INK}"/>
  <path d="M186 284Q250 312 316 284Q304 346 250 348Q198 346 186 284Z" fill="${INK}"/><path d="M200 294Q250 312 302 294L297 308Q250 322 206 308Z" fill="#fff"/>`;
const seam = (d, color = INK) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round"/>`;
const BALLS = {
  football: seam('M150 190Q178 248 150 306') + seam('M342 190Q314 248 342 306') + seam('M206 152L286 152') + [222, 246, 270].map((x) => seam(`M${x} 140L${x} 164`)).join(''),
  basketball: seam('M246 130L246 366') + seam('M128 248L364 248') + seam('M164 164Q226 248 164 332') + seam('M328 164Q266 248 328 332'),
  baseball: seam('M160 168Q206 248 160 328', '#fff') + seam('M332 168Q286 248 332 328', '#fff') + [190, 220, 276, 306].map((y) => seam(`M172 ${y}L192 ${y - 6}`, '#fff') + seam(`M320 ${y}L300 ${y - 6}`, '#fff')).join(''),
  hockey: seam('M132 214Q246 272 360 214') + seam('M132 282Q246 340 360 282'),
  soccer: `<path d="M246 146L282 172L268 212L224 212L210 172ZM128 240L160 262L150 304L138 300ZM364 240L332 262L342 304L354 300Z" fill="${INK}"/>`,
};
const SPORT = { nfl: 'football', ncaaf: 'football', nba: 'basketball', wnba: 'basketball', ncaab: 'basketball', ncaaw: 'basketball', mlb: 'baseball', nhl: 'hockey', mls: 'soccer', epl: 'soccer' };

const safe = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  return r * 0.3 + g * 0.59 + b * 0.11 > 150 ? INK : '#fff';
}

// Pictures are used only once they have loaded, so a missing one never leaves a hole.
const pictures = new Map(); // url -> loaded?
function pictureReady(url, onReady) {
  if (!url) return false;
  if (!pictures.has(url)) {
    pictures.set(url, false);
    const img = new Image();
    img.onload = () => { pictures.set(url, true); onReady?.(); };
    img.onerror = () => setTimeout(() => pictures.delete(url), 60000); // try again later
    img.src = url;
  }
  return pictures.get(url);
}

// `flip`: face left. Pictures and logos are never mirrored, as many have lettering.
function teamArt(team, leagueKey, { logos = true, flip = false, onReady } = {}) {
  const turn = (inner) => `<g${flip ? ' transform="matrix(-1 0 0 1 400 0)"' : ''}>${inner}</g>`;
  const outlined = (edge, fill, art) => turn(`<path d="${edge}" fill="#fff" stroke="#fff" stroke-width="34" stroke-linejoin="round"/><path d="${edge}" fill="${fill}" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>${art}`);
  const comet = MASCOTS.MET;
  let body;
  if (pictureReady(team.art, onReady)) {
    body = `<image href="${safe(team.art)}" x="-10" y="-10" width="420" height="420"/>`;
  } else if (logos && pictureReady(team.logo, onReady)) {
    const x = flip ? 154 : 246;
    body = `${outlined(comet.edge, '#ffb300', FLAME)}<circle cx="${x}" cy="236" r="158" fill="${INK}"/><circle cx="${x}" cy="236" r="146" fill="#fff"/>
      <image href="${safe(team.logo)}" x="${x - 112}" y="124" width="224" height="224"/>`;
  } else if (MASCOTS[team.mascot]) {
    const m = MASCOTS[team.mascot];
    body = outlined(m.edge, m.fill, m.art);
  } else {
    body = outlined(comet.edge, '#ffb300', `${FLAME}<circle cx="246" cy="248" r="118" fill="${safe(team.color)}" stroke="${INK}" stroke-width="8"/>${BALLS[SPORT[leagueKey]] || ''}${FACE}`);
  }
  return `<svg viewBox="-20 -20 440 440" aria-hidden="true">${body}</svg>`;
}
