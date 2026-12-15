// npm run check:layout [screen names…]: opens every screen in a real browser and fails when something does not fit.
// Widths 320 to 1440, light and dark, Turkish and English, 200 % zoom and paper, each case with the longest texts of the
// case file. BATON_CHECK_STUDY names another case file. Needs the built API and the built web (dotnet build, npm run build).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { walk } from './walk.mjs';

const widths = [320, 375, 768, 1024, 1440];
const researcher = /^(about|members|visits|my-profile|researcher|experts|report|guide)/;

/** Runs in the page. Returns one line for each thing that is wrong. */
function inspect({ paper, smallest }) {
  const wrong = [];
  const root = document.documentElement;
  const modal = [...document.querySelectorAll('dialog[open]')].find((d) => d.matches(':modal'));
  const name = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? `.${el.className.trim().replace(/\s+/g, '.')}` : ''} "${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const width = root.clientWidth;
  if (root.scrollWidth > width + 1) wrong.push(`page is ${root.scrollWidth - width}px wider than the screen`);

  // A heading row squeezed to one pixel is there for screen readers only.
  const squeezed = (el) => { const head = el.closest('thead'); return head !== null && head.getBoundingClientRect().width <= 1; };
  const shown = (el) => !squeezed(el) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('.visually-hidden, [aria-hidden="true"]') && (!modal || modal.contains(el));
  const clips = (style) => /hidden|clip|auto|scroll/.test(style.overflowX);
  const boxed = 'button, .btn, .choice > span, .choice-n, .opts span, td, th, legend, label, .tag, .score, dd, dt';

  // Text: inside the screen, inside its own box and inside anything that would cut it.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!node.data.trim() || !el || /^(SCRIPT|STYLE|OPTION|TITLE)$/i.test(el.tagName) || !shown(el)) continue;
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    if (rects.length === 0) continue;
    const left = Math.min(...rects.map((r) => r.left));
    const right = Math.max(...rects.map((r) => r.right));
    const top = Math.min(...rects.map((r) => r.top));
    const bottom = Math.max(...rects.map((r) => r.bottom));
    if (!el.closest('svg') && (left < -1 || right > width + 1)) wrong.push(`text outside the screen: ${name(el)}`);
    const svg = el.closest('svg');
    if (svg) {
      const r = svg.getBoundingClientRect();
      if (left < r.left - 2 || right > r.right + 2 || top < r.top - 2 || bottom > r.bottom + 2) wrong.push(`chart text cut: ${name(el)}`);
      continue;
    }
    const box = el.closest(boxed);
    if (box) {
      const r = box.getBoundingClientRect();
      if (left < r.left - 1 || right > r.right + 1 || top < r.top - 3 || bottom > r.bottom + 3) wrong.push(`text leaves its box: ${name(box)}`);
    }
    for (let up = el; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up);
      if (style.position === 'fixed') break;
      if (!clips(style)) continue;
      const r = up.getBoundingClientRect();
      if (left < r.left - 1 || right > r.right + 1) wrong.push(`text cut sideways by ${name(up).split(' ')[0]}: ${name(el)}`);
    }
  }

  // Nothing scrolls sideways: what is beside the screen is not seen.
  for (const el of document.body.querySelectorAll('*')) {
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && shown(el) && /auto|scroll/.test(getComputedStyle(el).overflowX) && !/^(TEXTAREA|INPUT)$/.test(el.tagName)) wrong.push(`scrolls sideways: ${name(el)}`);
  }
  if (paper) return [...new Set(wrong)];

  // What can be pressed: large enough, and not on top of each other.
  const press = [...document.querySelectorAll('button, a[href], input, textarea, select, summary')].filter((el) => shown(el) || (el.matches('input') && (!modal || modal.contains(el)) && el.checkVisibility() && !el.closest('[inert]')));
  const cut = (el) => {
    // Only the part that is in sight: a list that scrolls hides the rest.
    const r = el.getBoundingClientRect();
    let [top, bottom] = [r.top, r.bottom];
    for (let up = el.parentElement; up; up = up.parentElement) {
      if (/hidden|clip|auto|scroll/.test(getComputedStyle(up).overflowY) && up !== document.body) {
        const u = up.getBoundingClientRect();
        [top, bottom] = [Math.max(top, u.top), Math.min(bottom, u.bottom)];
      }
    }
    return { left: r.left, right: r.right, width: r.width, height: r.height, top, bottom };
  };
  const seen = press.map((el) => ({ el, r: cut(el) })).filter(({ r }) => r.width > 0 && r.bottom > r.top);
  for (const { el, r } of seen) {
    const inText = el.matches('a, .term') && getComputedStyle(el).display.startsWith('inline');
    const least = inText ? 0 : el.closest('.appbar') ? 24 : smallest;
    if (r.height < least - 0.5 || r.width < Math.min(least, 24) - 0.5) wrong.push(`only ${Math.round(r.width)}×${Math.round(r.height)}px to press: ${name(el)}`);
  }
  for (let i = 0; i < seen.length; i++) {
    for (let j = i + 1; j < seen.length; j++) {
      const [a, b] = [seen[i], seen[j]];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (a.el.matches('.term') || b.el.matches('.term')) continue; // words in running text; their boxes share line height
      if (!a.el.closest('.bar-menu-panel') !== !b.el.closest('.bar-menu-panel')) continue; // an open menu lies over the page on purpose
      const across = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const down = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (across > 1 && down > 1) wrong.push(`overlap: ${name(a.el)} and ${name(b.el)}`);
    }
  }

  // Contrast of text with the colour behind it (WCAG AA). Colours are read as painted on a canvas, so any notation works.
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (colour) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = colour; canvas.fillRect(0, 0, 1, 1); const d = canvas.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const light = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const behind = (el) => {
    const layers = [];
    for (let up = el; up; up = up.parentElement) { const c = rgba(getComputedStyle(up).backgroundColor); layers.push(c); if (c[3] > 0.99) break; }
    return layers.reverse().reduce((under, c) => over(c, under), [255, 255, 255, 1]);
  };
  for (const el of document.body.querySelectorAll('*')) {
    if (!shown(el) || el.closest('svg, :disabled, [aria-disabled="true"]') || ![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
    const style = getComputedStyle(el);
    const back = behind(el);
    const [a, b] = [light(over(rgba(style.color), back)), light(back)].sort((x, y) => y - x);
    const size = parseFloat(style.fontSize);
    const need = size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
    const ratio = (a + 0.05) / (b + 0.05);
    if (ratio < need - 0.02) wrong.push(`contrast ${ratio.toFixed(1)} (needs ${need}): ${name(el)}`);
  }
  return [...new Set(wrong)];
}

const only = process.argv.slice(2);
const table = new Map();
const problems = [];
const settle = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
await walk({
  only: only.length > 0 ? only : undefined,
  async visit(page, screen, lang) {
    const smallest = researcher.test(screen.name) ? 24 : 40;
    const note = async (column, options) => {
      // The charts redraw themselves one frame after the width has changed.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))));
      // A frozen page clock also holds requestAnimationFrame; let it run a little.
      await Promise.all([settle(page), page.clock.runFor(50)]);
      const found = await page.evaluate(inspect, { paper: false, smallest, ...options });
      const row = table.get(screen.name) ?? table.set(screen.name, {}).get(screen.name);
      row[column] = (row[column] ?? 0) + found.length;
      problems.push(...found.map((x) => `${screen.name} ${column} ${lang}${options?.theme ? ` ${options.theme}` : ''}: ${x}`));
    };
    for (const theme of ['light', 'dark']) {
      await page.evaluate((x) => (document.documentElement.dataset.theme = x), theme);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      for (const width of widths) {
        await page.setViewportSize({ width, height: width < 700 ? 700 : 900 });
        await note(String(width), { theme });
      }
      await page.setViewportSize({ width: 640, height: 400 }); // a 1280 px screen at 200 %
      await note('200%', { theme });
    }
    if (screen.paper) {
      await page.emulateMedia({ media: 'print', colorScheme: 'light', reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 703, height: 1000 }); // A4 less its margins
      await note('paper', { paper: true });
    }
  },
});

const columns = [...widths.map(String), '200%', 'paper'];
const lines = [`| Screen | ${columns.join(' | ')} |`, `|---|${columns.map(() => '---').join('|')}|`];
for (const [screen, row] of table) lines.push(`| ${screen} | ${columns.map((c) => (row[c] === undefined ? '–' : row[c] === 0 ? 'ok' : `${row[c]} wrong`)).join(' | ')} |`);
console.log(lines.join('\n'));
if (process.env.BATON_CHECK_OUT) writeFileSync(join(process.env.BATON_CHECK_OUT), `${lines.join('\n')}\n`);
if (problems.length > 0) {
  console.error(`\n${problems.length} problems:\n${problems.join('\n')}`);
  process.exitCode = 1;
}
