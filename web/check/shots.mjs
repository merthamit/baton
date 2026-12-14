// node check/shots.mjs <folder> [screen names…]: a picture of every screen, wide and narrow, light and dark.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { walk } from './walk.mjs';

const [folder = 'shots', ...only] = process.argv.slice(2);
mkdirSync(folder, { recursive: true });
await walk({
  only: only.length > 0 ? only : undefined,
  langs: ['tr'],
  raw: true,
  async visit(page, screen) {
    for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [390, 'light'], [390, 'dark']]) {
      await page.setViewportSize({ width, height: width > 700 ? 900 : 844 });
      await page.evaluate((x) => (document.documentElement.dataset.theme = x), theme);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.screenshot({ path: join(folder, `${screen.name}-${width}-${theme}.png`), fullPage: !screen.name.includes('large') });
    }
  },
});
