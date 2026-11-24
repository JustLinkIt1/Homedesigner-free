// Cuts the HomeDesigner 30 s promo from the tools/promo/capture.mjs recordings.
//
//   node tools/promo/compose.mjs <out-dir>            # all four cuts
//   CUTS=en-16x9 node tools/promo/compose.mjs <out>   # one cut
//   NO_AI=1 CUTS=en-16x9 node tools/promo/compose.mjs <out>
//       the cut WITHOUT beat 5 (no AI render to show yet): beats 3 and 4 get its
//       time, the AI voice line is left out, 28.5 s, file name ends in -no-ai.
//       Needs the landscape takes b2b, b3r, b3k (KMS=4000) and b4w (WALKS=4.8).
//
// Needs ffmpeg on PATH and Playwright's chromium (captions and the end card are
// set in the site's own font and rendered to PNG). Nothing is uploaded.
//
// Picture: 30.0 s at 30 fps, the same for every language.
//   16:9  1920x1080 = 192 px caption band on top + 1920x888 footage
//   9:16  1080x1920 = 260 px caption band on top + 1080x1660 footage
// The band is at the top because Play covers the bottom 12% of a listing video.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..', '..');
const WORK = join(ROOT, 'store', 'promo-work');
const OUT = resolve(process.argv[2] || join(WORK, 'out'));
const TMP = join(WORK, 'compose');
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });
const VO_DIR = process.env.VO_DIR || 'C:/Projects/DeepBlue/shared/promo/hd-video-2026-11-22';
const ASSETS = join(ROOT, 'site', 'assets');
// EXEC rule: with no kitchen BUILD-UP on screen, beat 3 reads "Furnish every room".
const KITCHEN_CAPTION = process.env.KITCHEN_CAPTION === '1';

const BG = '0E1320'; // app dark navy (editor background)
const PANEL_BG = '131A2B';
const ff = (args, quiet = true) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', quiet ? 'error' : 'info', '-y', ...args], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });

// ---------------------------------------------------------------- timeline
const NO_AI = process.env.NO_AI === '1';
const BEATS = NO_AI // [id, in, out] seconds
  ? [['1', 0, 3.0], ['2a', 3.0, 7.3], ['2b', 7.3, 9.5], ['3', 9.5, 16.5], ['4', 16.5, 24.5], ['end', 24.5, 28.5]]
  : [['1', 0, 3.0], ['2a', 3.0, 7.3], ['2b', 7.3, 9.5], ['3', 9.5, 14.5], ['4', 14.5, 21.0], ['5', 21.0, 26.5], ['end', 26.5, 30.0]];
const END_IN = BEATS.at(-1)[1];
const TOTAL = BEATS.at(-1)[2];
const BODY_IDS = BEATS.map(([id]) => id).filter((id) => id !== 'end');
const CAPTION_IN = { 1: 0.3 }; // other captions start with their beat
const TEXT = {
  en: {
    1: 'Your home, before you build it', '2a': 'Draw your floor plan to scale', '2b': 'Import a plan: walls auto-traced',
    3: KITCHEN_CAPTION ? 'Furnish every room. Plan the kitchen.' : 'Furnish every room', 4: 'Walk through it in 3D',
    5: '3D to photo-like image, with AI', small: 'Free account and points needed',
    name: 'Home Designer: Floor Plans 3D', line: 'Free to start. No account needed.', cta: 'Start your first plan',
  },
  es: {
    1: 'Tu casa, antes de construirla', '2a': 'Dibuja tu plano a escala', '2b': 'O importa un plano. Los muros se calcan solos.',
    3: KITCHEN_CAPTION ? 'Amuebla cada habitación. Diseña la cocina.' : 'Amuebla cada habitación', 4: 'Recórrela en 3D',
    5: 'Del 3D a imagen realista con IA', small: 'Requiere cuenta gratuita y puntos',
    name: 'Home Designer: Floor Plans 3D', line: 'Gratis para empezar. Sin cuenta.', cta: 'Empieza tu primer plano',
  },
  ptbr: {
    1: 'Sua casa, antes de construir', '2a': 'Desenhe sua planta em escala', '2b': 'Ou importe uma planta. As paredes são traçadas para você.',
    3: KITCHEN_CAPTION ? 'Mobilie cada cômodo. Planeje a cozinha.' : 'Mobilie cada cômodo', 4: 'Caminhe por ela em 3D',
    5: 'Do 3D a imagem realista com IA', small: 'Requer conta gratuita e pontos',
    name: 'Home Designer: Floor Plans 3D', line: 'Grátis para começar. Sem conta.', cta: 'Comece sua primeira planta',
  },
};
// Voiceover: one sentence per segment, cut in the middle of the pauses found by
// ffmpeg silencedetect (-35 dB, 0.18 s). [source in, source out, place at].
// Never sped up; a long localized line runs on under the next picture and the
// next line starts later instead.
const VO = {
  en: { file: 'hd-promo-vo-en-take3-river-20261122-195437.mp3', segs: [
    [0, 1.73, 0.3], [1.73, 6.16, 4.73], [6.16, 10.5, 9.41], [10.5, 13.47, 14.68], [13.47, 16.72, 21.06], [16.72, 20.53, 26.23]] },
  es: { file: 'hd-promo-vo-es-river-20261123-213354.mp3', segs: [
    [0, 1.97, 0.3], [1.97, 3.72, 3.12], [3.72, 6.76, 6.9], [6.76, 12.69, 9.28], [12.69, 16.07, 14.68], [16.07, 20.1, 20.97], [20.1, 23.78, 26.2]] },
  ptbr: { file: 'hd-promo-vo-ptbr-river-20261123-213355.mp3', segs: [
    [0, 2.28, 0.3], [2.28, 4.2, 3.03], [4.2, 7.7, 6.41], [7.7, 13.03, 9.63], [13.03, 16.92, 14.79], [16.92, 20.4, 21.0], [20.4, 24.47, 26.15]] },
};
// NO_AI: the same sentences minus "Turn any view into a photo-like image with
// AI" (EN source 13.47-16.72, both cuts in the middle of a pause), placed so that
// "or import a plan" lands on 2b (7.3), "Plan the kitchen" on the kitchen (12.5)
// and "and you walk through it" on the walk (19.0); the last word ends at 28.0.
// es / pt-BR: set the same way from their own silencedetect before rendering.
const VO_NO_AI = {
  en: { file: VO.en.file, segs: [
    [0, 1.73, 0.3], [1.73, 6.16, 5.2], [6.16, 10.5, 10.2], [10.5, 13.47, 17.77], [16.72, 20.53, 24.48]] },
  // es: AI sentence = source 16.07-20.1. pt-BR: 16.92-20.4; its import line ends
  // 0.4 s after the cut to beat 3 (not sped up, picture timeline kept).
  es: { file: VO.es.file, segs: [
    [0, 1.97, 0.3], [1.97, 3.72, 4.5], [3.72, 6.76, 7.0], [6.76, 12.69, 9.8], [12.69, 16.07, 17.17], [20.1, 23.78, 24.4]] },
  ptbr: { file: VO.ptbr.file, segs: [
    [0, 2.28, 0.3], [2.28, 4.2, 4.0], [4.2, 7.7, 6.6], [7.7, 13.03, 10.1], [13.03, 16.92, 17.36], [20.4, 24.47, 24.5]] },
};
const CUTS = {
  'en-16x9': { lang: 'en', layout: 'land', end: 'listing' },
  'es-16x9': { lang: 'es', layout: 'land', end: 'listing' },
  'ptbr-16x9': { lang: 'ptbr', layout: 'land', end: 'listing' },
  'en-9x16': { lang: 'en', layout: 'port', end: existsSync(join(ASSETS, 'google-play-badge.png')) ? 'badge' : 'listing' },
};
const GEO = {
  land: { W: 1920, H: 1080, band: 192, fw: 1920, fh: 888, main: 64, small: 32 },
  port: { W: 1080, H: 1920, band: 260, fw: 1080, fh: 1660, main: 58, small: 34 },
};

// ---------------------------------------------------------------- footage
const marks = (layout, beat) => JSON.parse(readFileSync(join(WORK, layout, beat, 'marks.json'), 'utf8'));
/** One piece of a recording: [from, to] on the recording's clock, played in
 *  `dur` seconds (so speed = (to-from)/dur), last frame held if it runs short.
 *  A portrait recording used in the 16:9 cut sits centred on a plain panel. */
function piece(layout, id, srcLayout, beat, from, to, dur) {
  const g = GEO[layout];
  const out = join(TMP, `${layout}-${id}.mp4`);
  const fit = srcLayout === layout
    ? `scale=${g.fw}:${g.fh}:flags=lanczos`
    : `scale=-2:${g.fh}:flags=lanczos,pad=${g.fw}:${g.fh}:(ow-iw)/2:0:color=0x${PANEL_BG}`;
  const speed = (to - from) / dur;
  ff(['-f', 'concat', '-safe', '0', '-i', join(WORK, srcLayout, beat, 'list.ffconcat'),
    '-vf', `trim=start=${from.toFixed(3)}:end=${to.toFixed(3)},setpts=(PTS-STARTPTS)/${speed.toFixed(4)},fps=30,${fit},tpad=stop_mode=clone:stop_duration=3,format=yuv420p`,
    '-frames:v', String(Math.round(dur * 30)), '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', out]);
  return { out, dur, src: `${srcLayout}/${beat} ${from.toFixed(2)}-${to.toFixed(2)} s at ${speed.toFixed(2)}x` };
}
/** Beat 5 second half: the existing AI render pair (site assets), the "after"
 *  with the app's own free-account watermark, shown whole on the panel colour. */
function wipe(layout, dur) {
  const g = GEO[layout];
  const out = join(TMP, `${layout}-5b.mp4`);
  const fit = `scale=${g.fw}:${g.fh}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${g.fw}:${g.fh}:(ow-iw)/2:(oh-ih)/2:color=0x${PANEL_BG},setsar=1,fps=30,format=yuv420p`;
  ff(['-loop', '1', '-t', String(dur), '-i', join(ASSETS, 'ai-before.webp'), '-loop', '1', '-t', String(dur), '-i', join(WORK, 'ai-after-marked.png'),
    '-filter_complex', `[0]${fit}[a];[1]${fit}[b];[a][b]xfade=transition=wiperight:duration=1.4:offset=0.7,format=yuv420p`,
    '-frames:v', String(Math.round(dur * 30)), '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', out]);
  return { out, dur, src: 'site/assets/ai-before.webp -> ai-after.webp + app watermark (lib/watermark.ts), wipe' };
}
function body(layout) {
  const L = layout;
  // REUSE_BODY=1: same footage as the last run of this variant, only captions/voice change.
  const done = join(TMP, `${L}-body${NO_AI ? '-no-ai' : ''}.mp4`);
  if (process.env.REUSE_BODY === '1' && existsSync(done)) return { out: done, parts: { reused: [{ dur: 0, src: done }] } };
  const m1 = marks(L, 'b1').marks;
  const m2a = marks(L, 'b2a').marks;
  const L2b = existsSync(join(WORK, L, 'b2b', 'marks.json')) ? L : 'port'; // the take in this cut's own shape if there is one
  const m2b = marks(L2b, 'b2b').marks;
  const m3 = marks('port', 'b3').marks;
  const m5 = marks('port', 'b5').marks;
  const d2a = marks(L, 'b2a').duration;
  const parts = {
    1: [piece(L, '1a', L, 'b1', m1.tap - 0.8, m1.tap + 0.3, 1.1), piece(L, '1b', L, 'b1', m1.orbit, m1.orbit + 1.9, 1.9)],
    '2a': [piece(L, '2a', L, 'b2a', m2a.start, Math.min(d2a, (m2a.finish ?? m2a.closed) + 1.5), 4.3)],
    '2b': [piece(L, '2b1', L2b, 'b2b', m2b.detected + 0.3, m2b.detected + 1.0, 0.7), piece(L, '2b2', L2b, 'b2b', m2b.tapTrace - 0.15, m2b.tapTrace + 0.45, 0.5),
      piece(L, '2b3', L2b, 'b2b', m2b.traced + (L2b === 'port' ? 0.5 : 0), m2b.traced + (L2b === 'port' ? 1.5 : 1.0), 1.0)],
    3: [piece(L, '3a', 'port', 'b3', m3.pick0 - 0.6, m3.done0 + 0.35, 2.7), piece(L, '3k', L, 'b3k', 0, 2.3, 2.3)],
    4: [piece(L, '4a', L, 'b4', 0, 4.5, 3.4), piece(L, '4w', L, 'b4w', 0, 3.2, 3.1)],
    5: [piece(L, '5a', 'port', 'b5', m5.tapRender - 0.3, m5.dialog + 1.3, 1.9), wipe(L, 3.6)],
  };
  if (NO_AI) {
    // Beat 3 all in this cut's own shape: furnished great room of the sample
    // home, then the kitchen run (both FREE items only). Beat 4: a short orbit,
    // then the walk carries the beat (its midpoint is in walk mode).
    parts[3] = [piece(L, '3r', L, 'b3r', 0, 3.0, 3.0), piece(L, '3k', L, 'b3k', 0, 4.0, 4.0)];
    parts[4] = [piece(L, '4a', L, 'b4', 0, 3.75, 2.5), piece(L, '4w', L, 'b4w', 0, 5.5, 5.5)];
    delete parts[5];
  }
  for (const [id, a, b] of BEATS) {
    if (id === 'end') continue;
    const sum = parts[id].reduce((s, p) => s + p.dur, 0);
    if (Math.abs(sum - (b - a)) > 0.001) throw new Error(`beat ${id}: pieces are ${sum}s, slot is ${b - a}s`);
  }
  const list = join(TMP, `${L}-body.txt`);
  writeFileSync(list, BODY_IDS.flatMap((id) => parts[id]).map((p) => `file '${p.out.replace(/\\/g, '/')}'`).join('\n') + '\n');
  const out = join(TMP, `${L}-body${NO_AI ? '-no-ai' : ''}.mp4`);
  ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out]);
  return { out, parts };
}

// ---------------------------------------------------------------- captions, end card
const b64 = (p) => readFileSync(p).toString('base64');
const css = `@font-face{font-family:PJS;src:url(data:font/woff2;base64,${b64(join(ASSETS, 'pjs.woff2'))}) format('woff2');font-weight:200 800}
*{margin:0;box-sizing:border-box}html,body{background:transparent;font-family:PJS,system-ui,sans-serif;color:#fff;-webkit-font-smoothing:antialiased}`;
async function renderPng(page, w, h, html, file) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<style>${css}</style>${html}`);
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const el of document.querySelectorAll('[data-fit]')) { // shrink a line that is too wide, never cut words
      let px = parseFloat(getComputedStyle(el).fontSize);
      while ((el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 2) && px > 30) { px -= 2; el.style.fontSize = px + 'px'; }
      el.dataset.px = px;
    }
  });
  const px = await page.evaluate(() => [...document.querySelectorAll('[data-fit]')].map((e) => +e.dataset.px));
  await page.screenshot({ path: file, omitBackground: true });
  return px;
}
async function overlays(page, cutName, cut) {
  const g = GEO[cut.layout];
  const t = TEXT[cut.lang];
  const port = cut.layout === 'port';
  const files = {};
  const sizes = {};
  for (const id of BODY_IDS) {
    const small = id === '5' ? `<div style="font:600 ${g.small}px PJS;color:#B9C6E4;margin-top:${port ? 10 : 6}px">${t.small}</div>` : '';
    const mainH = port ? g.band - 40 - (small ? g.small + 20 : 0) : Math.round(g.main * 1.3);
    const html = `<div style="width:${g.W}px;height:${g.band}px;background:#${BG};border-bottom:4px solid #2F6BFF;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">
      <div data-fit style="font:800 ${g.main}px/1.2 PJS;letter-spacing:-.01em;width:${g.W - 96}px;max-height:${mainH}px;overflow:hidden;${port ? 'text-wrap:balance' : 'white-space:nowrap'}">${t[id]}</div>${small}</div>`;
    files[id] = join(TMP, `${cutName}-cap-${id}.png`);
    sizes[id] = (await renderPng(page, g.W, g.band, html, files[id]))[0];
  }
  const icon = `data:image/png;base64,${b64(join(ASSETS, 'icon-512.png'))}`;
  const k = port ? 1.15 : 1;
  const cta = cut.end === 'badge'
    ? `<img src="data:image/png;base64,${b64(join(ASSETS, 'google-play-badge.png'))}" style="height:150px;margin-top:70px"><div style="font:600 38px PJS;margin-top:34px;opacity:.92">homedesignerapp.com</div>`
    : `<div style="margin-top:${52 * k}px;background:#fff;color:#0B3FCC;font:800 ${44 * k}px PJS;padding:${22 * k}px ${60 * k}px;border-radius:999px;box-shadow:0 10px 30px rgba(0,0,0,.25)">${t.cta}</div>`;
  const end = `<div style="width:${g.W}px;height:${g.H}px;background:linear-gradient(160deg,#2F7DFF 0%,#1257F0 55%,#0B3FCC 100%);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 60px ${port ? 0 : 60}px">
    <img src="${icon}" style="width:${210 * k}px;height:${210 * k}px;border-radius:${48 * k}px;box-shadow:0 18px 50px rgba(0,0,0,.3)">
    <div style="font:800 ${66 * k}px/1.15 PJS;letter-spacing:-.01em;margin-top:${40 * k}px">${t.name}</div>
    <div style="font:600 ${44 * k}px/1.25 PJS;margin-top:${18 * k}px;opacity:.95">${t.line}</div>${cta}</div>`;
  files.end = join(TMP, `${cutName}-end.png`);
  await renderPng(page, g.W, g.H, end, files.end);
  return { files, sizes };
}

// ---------------------------------------------------------------- final cut
function finish(cutName, cut, bodyFile, ov) {
  const g = GEO[cut.layout];
  const vo = (NO_AI ? VO_NO_AI : VO)[cut.lang];
  if (!vo) throw new Error(`no voice placement for ${cut.lang} in this variant`);
  const caps = BEATS.filter(([id]) => id !== 'end').map(([id, a, b]) => ({ id, a: CAPTION_IN[id] ?? a, b }));
  const args = ['-f', 'lavfi', '-i', `color=c=0x${BG}:s=${g.W}x${g.H}:r=30:d=${TOTAL}`, '-i', bodyFile];
  for (const c of caps) args.push('-loop', '1', '-framerate', '30', '-t', String(TOTAL), '-i', ov.files[c.id]);
  args.push('-loop', '1', '-framerate', '30', '-t', String(TOTAL), '-i', ov.files.end, '-i', join(VO_DIR, vo.file));
  let f = `[0][1]overlay=0:${g.band}:eof_action=pass[v0];`;
  caps.forEach((c, i) => {
    f += `[${i + 2}]format=rgba,fade=t=in:st=${c.a}:d=0.2:alpha=1,fade=t=out:st=${(c.b - 0.15).toFixed(2)}:d=0.15:alpha=1[c${i}];[v${i}][c${i}]overlay=0:0:enable='between(t,${c.a},${c.b})'[v${i + 1}];`;
  });
  const n = caps.length;
  f += `[${n + 2}]format=rgba,fade=t=in:st=${END_IN}:d=0.3:alpha=1[e];[v${n}][e]overlay=0:0:enable='gte(t,${END_IN})',format=yuv420p[v];`;
  const ai = n + 3;
  f += `[${ai}]asplit=${vo.segs.length}${vo.segs.map((_, i) => `[s${i}]`).join('')};`;
  vo.segs.forEach(([a, b, at], i) => { f += `[s${i}]atrim=${a}:${b},asetpts=PTS-STARTPTS,adelay=${Math.round(at * 1000)}:all=1[a${i}];`; });
  f += `${vo.segs.map((_, i) => `[a${i}]`).join('')}amix=inputs=${vo.segs.length}:normalize=0:duration=longest,apad=whole_dur=${TOTAL},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]`;
  const out = join(OUT, `hd-promo-${cutName}${NO_AI ? '-no-ai' : ''}.mp4`);
  ff([...args, '-filter_complex', f, '-map', '[v]', '-map', '[a]', '-t', String(TOTAL), '-r', '30', '-c:v', 'libx264', '-profile:v', 'high', '-crf', '18', '-preset', 'medium',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart', out]);
  // One still at each beat's midpoint, for the review.
  mkdirSync(join(OUT, 'stills'), { recursive: true });
  for (const [id, a, b] of BEATS) {
    ff(['-ss', ((a + b) / 2).toFixed(2), '-i', out, '-frames:v', '1', join(OUT, 'stills', `${cutName}${NO_AI ? '-no-ai' : ''}-${id}.png`)]);
  }
  return out;
}

const want = process.env.CUTS ? process.env.CUTS.split(',') : Object.keys(CUTS);
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
const bodies = {};
const report = { noAi: NO_AI, total: TOTAL, beats: BEATS, kitchenCaption: KITCHEN_CAPTION, cuts: {} };
for (const name of want) {
  const cut = CUTS[name];
  bodies[cut.layout] ??= body(cut.layout);
  const ov = await overlays(page, name, cut);
  const out = finish(name, cut, bodies[cut.layout].out, ov);
  report.cuts[name] = { out, end: cut.end, captionPx: ov.sizes, vo: VO[cut.lang],
    pieces: Object.fromEntries(Object.entries(bodies[cut.layout].parts).map(([k, v]) => [k, v.map((p) => `${p.dur}s  ${p.src}`)])) };
  console.log('wrote', out);
}
await browser.close();
writeFileSync(join(TMP, NO_AI ? 'report-no-ai.json' : 'report.json'), JSON.stringify(report, null, 1));
