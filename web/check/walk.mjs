// Starts Baton with a throw-away data folder and walks every screen of the study in a real browser (Edge or Chrome).
// layout.mjs looks for overflow on each screen; shots.mjs takes pictures of them.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '..', '..');
const port = 5199;
const base = `http://127.0.0.1:${port}`;

/** Every case gets the longest texts and the widest numbers found anywhere in the file, so any case shown is the worst one. */
function stress(study) {
  const longest = (texts) => ({ tr: pick(texts, 'tr'), en: pick(texts, 'en') });
  const pick = (texts, lang) => texts.map((x) => x?.[lang] ?? '').reduce((a, b) => (b.length > a.length ? b : a), '');
  const all = study.cases;
  const most = all.map((c) => c.patient.details ?? []).reduce((a, b) => (b.length > a.length ? b : a), []);
  const details = most.map((_, i) => ({
    label: longest(all.map((c) => c.patient.details?.[i]?.label)),
    text: longest(all.map((c) => c.patient.details?.[i]?.text)),
  }));
  const story = longest(all.map((c) => c.patient.story));
  const sets = Math.max(6, ...all.map((c) => c.observations.length));
  const wide = { respirationRate: 26, spO2: 100, oxygenLitresPerMinute: 2, systolicBp: 100, pulseRate: 131, temperatureCelsius: 39.1, consciousness: 'Confusion' };
  for (const c of all) {
    c.patient.story = story;
    c.patient.details = details;
    c.observations = Array.from({ length: sets }, (_, i) => ({ time: `${String((4 + i * 4) % 24).padStart(2, '0')}:00`, vitals: i % 2 ? wide : { ...wide, oxygenLitresPerMinute: 0, consciousness: 'Alert' } }));
    c.concern && (c.concern.reason = longest(all.map((x) => x.concern?.reason)));
    c.aiAlert && (c.aiAlert.message = longest(all.map((x) => x.aiAlert?.message)));
  }
  return study;
}

async function call(path, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!response.ok) {
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

const answer = (trialIndex) => ({ trialIndex, decision: 'IncreaseMonitoring', worry: 5, confidence: 3, rtMs: 9000, firstDecision: 'IncreaseMonitoring', firstRtMs: 8000, infoOpens: 0, infoMs: 0 });

/** A session taken as far as `until`: new, agreed, profiled, a number of answered cases, forms or done. */
async function session(until) {
  const { nextCodes } = await call('/api/study');
  const { sessionId: id } = await call('/api/study/sessions', { participant: nextCodes.abc, conditions: ['A', 'B', 'C'] });
  const at = (step) => `/api/study/sessions/${id}/${step}`;
  if (until === 'new') return id;
  await call(at('consent'), { agreed: true });
  if (until === 'agreed') return id;
  await call(at('profile'), { role: 'Nurse', experience: 'From3To5', news2Used: true, aiAtWork: false, aiTrust: 4 });
  if (until === 'profiled') return id;
  const view = await call(`/api/study/sessions/${id}`);
  const answers = typeof until === 'function' ? until(view) : view.total;
  for (let i = 0; i < answers; i++) {
    await call(at('answers'), answer(i));
  }
  if (typeof until === 'function') return id;
  if (until === 'answered') return id;
  await call(at('questionnaires'), { sus: view.sus.map(() => 3), tlx: Object.fromEntries(view.tlx.map((x) => [x.key, 50])) });
  if (until === 'forms') return id;
  const order = ['Concern', 'News2', 'Ai'];
  await call(at('closing'), { useful: order, fastest: order, preferred: order, concernRight: 60, aiRight: 55, howUsed: 'x', comments: null });
  return id;
}

/** The screens in the order they are met. `open` brings a page to the screen. */
async function screensOf(samples) {
  const of = (id) => `${base}/study?session=${id}`;
  // Not the first case (practice comes before it) and not the one after the break.
  const cue = (kind) => (view) =>
    view.trials.findIndex((x) => x.index > 0 && x.index !== view.breakAfter && (kind === 'none' ? !x.case.concern && !x.case.aiAlert : x.case[kind]));
  /** Lets the parts shown large go by, one at a time: each starts its timer only once the one before it has left. */
  const placed = async (page) => {
    while (await page.locator('.reveal-large').count()) {
      await page.clock.runFor(1100);
    }
  };
  const profiled = await session('profiled');
  const toPractice = async (page) => {
    await page.goto(of(profiled));
    await page.locator('.study-how').waitFor();
    await page.locator('.study-actions .btn').last().click();
    await page.locator('.case-frame').waitFor();
  };
  const at = async (until) => of(await session(until));
  /** A session stopped at a case with this cue. In a short case file not everybody meets one in the middle. */
  const atCue = async (kind) => {
    for (let i = 0; i < 24; i++) {
      let found = false;
      const id = await session((view) => {
        const index = cue(kind)(view);
        found = index > 0;
        return index;
      });
      if (found) return of(id);
    }
    throw new Error(`no case with the cue '${kind}' after the first one`);
  };
  const [fresh, agreed, caseA, caseB, caseC, half, answered, forms, done] = [
    await at('new'), await at('agreed'), await atCue('none'), await atCue('concern'), await atCue('aiAlert'),
    await at((view) => view.breakAfter ?? 0), await at('answered'), await at('forms'), await at('done'),
  ];
  const go = (url, wait) => async (page) => {
    await page.goto(url);
    await page.locator(wait).first().waitFor();
  };
  const caseAt = (url) => async (page) => {
    await go(url, '.case-frame')(page);
    await placed(page);
  };
  const tab = (n, wait) => async (page) => {
    await go(`${base}/study`, '.study-tabs')(page);
    await page.locator('.study-tabs .seg button').nth(n).click();
    await page.locator(wait).first().waitFor();
  };
  // The form is a download; the expert opens the file from their own disk.
  const form = async (page) => {
    await page.route('**/uzman-formu.html', async (route) => route.fulfill({ contentType: 'text/html', body: await (await fetch(`${base}/api/study/experts/form.html`)).text() }));
    await go(`${base}/uzman-formu.html`, 'h1')(page);
  };
  return [
    { name: 'opening', open: async (page) => {
      await page.route('**/api/study', (route) => route.fulfill({ status: 401, contentType: 'application/problem+json', body: '{"type":"urn:baton:study:sign-in"}' }));
      await go(`${base}/study`, '.opening-team')(page);
    } },
    { name: 'join', open: async (page) => {
      await page.route('**/api/study', (route) => route.fulfill({ status: 403, body: '{}' }));
      await go(`${base}/study`, '.join')(page);
    } },
    { name: 'join-web', open: async (page) => {
      await page.route('**/api/study', (route) => route.fulfill({ status: 401, contentType: 'application/problem+json', body: '{"type":"urn:baton:study:sign-in"}' }));
      await go(`${base}/study`, '.join')(page);
    } },
    { name: 'sign-in', open: async (page) => {
      await page.route('**/api/study', (route) => route.fulfill({ status: 401, contentType: 'application/problem+json', body: '{"type":"urn:baton:study:sign-in"}' }));
      await go(`${base}/study`, '.join')(page);
      await page.locator('.join-team .btn').first().click();
      await page.locator('.password').first().waitFor();
    } },
    { name: 'register', open: async (page) => {
      await page.route('**/api/study', (route) => route.fulfill({ status: 401, contentType: 'application/problem+json', body: '{"type":"urn:baton:study:sign-in"}' }));
      await go(`${base}/study`, '.join')(page);
      await page.locator('.join-team .btn').nth(1).click();
      await page.locator('.password').nth(2).waitFor();
    } },
    { name: 'choose-password', open: async (page) => {
      await page.route('**/api/study', (route) => route.fulfill({ status: 401, contentType: 'application/problem+json', body: '{"type":"urn:baton:study:choose-password"}' }));
      await go(`${base}/study`, '.password')(page);
    } },
    { name: 'visits', open: async (page) => {
      await page.route('**/api/study', async (route) => { const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), online: true, closed: true } }); });
      const at = (m) => new Date(Date.now() - m * 60_000).toISOString();
      const one = { account: 'a', name: 'Uzun Adlı Bir Araştırmacı Hemşire Adayı', detail: null, times: 1 };
      await page.route('**/api/study/visits', (route) => route.fulfill({ json: {
        last: [{ account: 'a', name: one.name, at: at(0), minutes: 135 }, { account: '', name: '', at: at(2000), minutes: 4 }],
        all: [
          { ...one, at: at(0), kind: 'SignedOut' }, { ...one, at: at(1), kind: 'Opened', detail: 'nurse-guide' },
          { ...one, at: at(1), kind: 'DownloadedCsv', detail: 'P07' }, { ...one, at: at(5), kind: 'SignedIn', until: at(0) }, { ...one, at: at(6), kind: 'WrongPassword', times: 3 },
          { at: at(90), kind: 'WrongPassword', account: null, name: null, detail: null, times: 1 }, { at: at(2000), kind: 'CameBack', account: '', name: '', detail: null, times: 1 },
        ],
      } }));
      await go(`${base}/study`, '.tiles')(page);
      await page.locator('.study-tabs .seg button').nth(5).click();
      await page.locator('.visits').waitFor();
    } },
    { name: 'my-profile', open: async (page) => {
      await page.route('**/api/study', async (route) => { const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), online: true, closed: true, role: 'Viewer', name: 'Uzun Adlı Bir Araştırmacı Hemşire Adayı' } }); });
      await go(`${base}/study`, '.account')(page);
      await page.locator('.account summary').click();
      await page.locator('.account .menu-item').first().click();
      await page.locator('.profile').waitFor();
    } },
    { name: 'bar-menus', open: async (page) => {
      await page.route('**/api/study', async (route) => { const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), online: true, closed: true, role: 'Viewer', name: 'Uzun Adlı Bir Araştırmacı Hemşire Adayı' } }); });
      await go(`${base}/study`, '.account')(page);
      await page.locator('.settings summary').click();
      await page.locator('.settings-rows').waitFor();
    } },
    { name: 'opening-signed-in', open: async (page) => {
      await page.route('**/api/study', async (route) => { const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), online: true, closed: true, role: 'Viewer', name: 'Uzun Adlı Bir Araştırmacı Hemşire Adayı' } }); });
      await go(`${base}/study`, '.opening-who')(page);
    } },
    { name: 'members', open: async (page) => {
      await page.route('**/api/study', async (route) => { const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), online: true, closed: true, waiting: 2 } }); });
      await page.route('**/api/study/members', (route) => route.fulfill({ json: [
        { id: 'a', name: 'Uzun Adlı Bir Araştırmacı Hemşire Adayı', askedAt: '2026-12-14T09:00:00Z', role: 'Waiting' },
        { id: 'b', name: 'Deneme', askedAt: '2026-12-13T09:00:00Z', role: 'Researcher' },
      ] }));
      await go(`${base}/study`, '.tiles')(page);
      await page.locator('.study-tabs .seg button').nth(4).click();
      await page.locator('.members').waitFor();
    } },
    { name: 'researcher-web', open: async (page) => {
      await page.route('**/api/study', async (route) => { const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), online: true, closed: true, waiting: 2, joinAddresses: ['https://baton.example.org/study'] } }); });
      await go(`${base}/study`, '.tiles')(page);
    } },
    { name: 'consent', open: go(fresh, '.study-consent') },
    { name: 'profile', open: go(agreed, '.choices-7') },
    { name: 'instructions', open: go(of(profiled), '.study-how') },
    { name: 'practice-large', open: async (page) => { await toPractice(page); } },
    { name: 'practice', open: async (page) => { await toPractice(page); await placed(page); } },
    { name: 'case-a', open: caseAt(caseA) },
    { name: 'case-b', open: caseAt(caseB) },
    { name: 'case-c', open: caseAt(caseC) },
    { name: 'case-answered', open: async (page) => {
      await caseAt(caseB)(page);
      await page.locator('.decision .choice').nth(1).click();
      await page.locator('.choices-11 .choice').nth(10).click();
      await page.locator('.case-side .choices-5 .choice').nth(3).click();
    } },
    { name: 'case-large-news2', open: go(caseB, '.reveal-large.case-news2') },
    { name: 'case-large-cue', open: async (page) => { await go(caseB, '.case-frame')(page); await page.clock.runFor(1100); await page.locator('.reveal-large.cue').waitFor(); } },
    { name: 'case-large-patient', open: async (page) => { await go(caseB, '.case-frame')(page); await page.clock.runFor(1100); await page.locator('.reveal-large.cue').waitFor(); await page.clock.runFor(1100); await page.locator('.reveal-large.case-patient').waitFor(); } },
    { name: 'case-news2-info', open: async (page) => { await caseAt(caseA)(page); await page.locator('.news2-open').last().click(); } },
    { name: 'case-term', open: async (page) => { await caseAt(caseA)(page); const term = page.locator('.reveal-place .term').first(); if (await term.count()) await term.click(); } },
    // The short page between two cases is left out for people who want no movement.
    { name: 'recorded', open: async (page) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await caseAt(await atCue('none'))(page);
      await page.locator('.decision .choice').nth(1).click();
      await page.locator('.choices-11 .choice').nth(5).click();
      await page.locator('.case-side .choices-5 .choice').nth(3).click();
      await page.locator('.study-answer .btn.confirm').click();
      await page.locator('.study-recorded').waitFor();
    } },
    { name: 'break', open: go(half, '.study-split') },
    { name: 'forms', open: go(answered, '.sus-list') },
    { name: 'closing', open: go(forms, '.ranks') },
    { name: 'closing-missing', open: async (page) => { await go(forms, '.ranks')(page); await page.locator('.study-actions .btn').click(); await page.locator('[data-missing]').first().waitFor(); } },
    { name: 'thanks', open: go(done, '.study-debrief') },
    { name: 'left', open: async (page) => { await caseAt(caseA)(page); await page.locator('.leave-actions .btn').first().click(); } },
    { name: 'delete-question', open: async (page) => { await caseAt(caseA)(page); await page.locator('.leave-actions .btn').last().click(); } },
    { name: 'about', open: tab(0, '.about'), paper: true },
    { name: 'researcher', open: go(`${base}/study`, '.tiles'), paper: true },
    { name: 'researcher-remote-code', open: async (page) => {
      await page.route('**/api/study/sessions/many', (route) => route.fulfill({ json: { opened: 1, codes: [{ id: 'n1', participant: 'H74', joinCode: 'KTR852' }] } }));
      await go(`${base}/study`, '.tiles')(page);
      await page.locator('.remote-go').click();
      const ask = page.locator('dialog .btn:not(.primary)');
      if (await ask.count()) {
        await ask.last().click();
      }
      await page.locator('.remote-big').waitFor();
    } },
    { name: 'researcher-edit', open: async (page) => {
      await go(`${base}/study`, '.tiles')(page);
      await page.locator('tr', { has: page.locator('td[data-status="Completed"]') }).first().locator('button:not(.danger-outline)').last().click();
      await page.locator('.edit-field select').first().waitFor();
    } },
    { name: 'researcher-unapproved', open: async (page) => {
      await page.route('**/api/study', async (route) => { const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), madeUp: false, approved: 0, sessions: [] } }); });
      await go(`${base}/study`, '.tiles')(page);
      await page.locator('.study-start .btn.primary').click();
      await page.locator('dialog').waitFor();
    } },
    { name: 'experts', open: tab(2, '.study-card'), paper: true },
    { name: 'experts-case', open: async (page) => {
      await tab(2, '.study-card')(page);
      await page.locator('details.study-card summary').click();
      await page.locator('.case-code').first().click();
      await page.locator('.case-look .case-look-answer').waitFor();
    } },
    { name: 'report', open: tab(3, '.study-report .bars'), paper: true },
    { name: 'report-running', open: async (page) => {
      await page.route('**/api/study/analysis', () => {}); // never answered: the analysis stays running
      await page.route('**/api/study/analysis/progress', (route) => route.fulfill({ json: { running: true, done: 0.42, secondsLeft: 28 } }));
      await page.route('**/api/study/report', async (route) => { const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), canAnalyse: true } }); });
      await tab(3, '.study-report .bars')(page);
      await page.locator('.study-card.analysis .btn').first().click();
      await page.locator('.analysis-busy.known').waitFor();
    } },
    ...(samples.analysis ? [{ name: 'report-analysis', paper: true, open: async (page) => {
      await page.route('**/api/study/analysis', (route) => route.fulfill({ json: samples.analysis }));
      await page.route('**/api/study/report', async (route) => { const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), canAnalyse: true } }); });
      await tab(3, '.study-report .bars')(page);
      await page.locator('.study-card.analysis .btn').first().click();
      await page.locator('.analysis-result').waitFor();
    } }] : []),
    { name: 'guide-researcher', open: go(`${base}/arastirmaci-kilavuzu.html`, 'main'), paper: true, once: true },
    { name: 'guide-nurse', open: go(`${base}/hemsire-kilavuzu.html`, 'main'), paper: true, once: true },
    { name: 'expert-form', open: form, paper: true, once: true },
    { name: 'expert-form-case', once: true, open: async (page) => {
      await form(page);
      await page.locator('#expert').fill('U1');
      await page.locator('#start').click();
      await page.locator('summary').click();
      await page.locator('section:not([hidden]) .opts label').nth(1).click();
    } },
    { name: 'expert-form-end', once: true, open: async (page) => {
      await form(page);
      await page.locator('#expert').fill('U1');
      await page.locator('#start').click();
      await page.locator('#to-end').click();
    } },
  ];
}

/** Runs `visit(page, screen, lang)` on every screen in both languages. */
export async function walk({ only, langs = ['tr', 'en'], raw = false, visit }) {
  const temp = mkdtempSync(join(tmpdir(), 'baton-check-'));
  const source = process.env.BATON_CHECK_STUDY ?? join(root, 'src/Baton.Api/Study/sample-study.json');
  const study = JSON.parse(readFileSync(source, 'utf8'));
  const file = join(temp, 'study.json');
  writeFileSync(file, JSON.stringify(raw ? study : stress(study)));
  const program = join(root, 'src/Baton.Api/bin', process.env.BATON_CHECK_BUILD ?? 'Debug', 'net10.0/Baton.Api.dll');
  const log = [];
  const server = spawn('dotnet', [program, '--Baton:Source=InMemory', `--Baton:StudyFile=${file}`, `--Baton:StudyDataPath=${join(temp, 'data')}`, '--Baton:StudyMadeUp=true'], {
    cwd: join(root, 'src/Baton.Api'),
    env: { ...process.env, ASPNETCORE_URLS: base, ASPNETCORE_WEBROOT: join(root, 'web/dist') },
  });
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (x) => log.push(String(x)));
  let browser;
  try {
    for (let i = 0; ; i++) {
      if (await fetch(`${base}/health`).then((r) => r.ok, () => false)) break;
      if (i > 120 || server.exitCode !== null) throw new Error(`Baton did not start:\n${log.join('')}`);
      await new Promise((r) => setTimeout(r, 500));
    }
    browser = await chromium.launch(existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe') ? { channel: 'msedge' } : { channel: 'chrome' });
    await call('/api/study/sessions/many', { count: 4, conditions: ['A', 'B', 'C'] });
    const analysis = join(import.meta.dirname, 'analysis.json');
    const screens = await screensOf({ analysis: existsSync(analysis) ? JSON.parse(readFileSync(analysis, 'utf8')) : null });
    for (const screen of screens.filter((s) => !only || only.some((x) => s.name.startsWith(x)))) {
      for (const lang of screen.once ? ['tr'] : langs) {
        const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
        await context.addInitScript(([l, opening]) => {
          localStorage.setItem('baton.lang', l);
          localStorage.setItem('baton.aboutRead', 'yes');
          if (!opening) { // as after a reload: behind the opening
            performance.getEntriesByType = () => [];
            if (history.state === null) history.replaceState({ inside: true, depth: 0 }, '');
          }
        }, [lang, screen.name.startsWith('opening')]);
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        await page.clock.install();
        try {
          await screen.open(page);
          await page.evaluate(() => document.fonts.ready);
          await visit(page, screen, lang);
        } catch (e) {
          throw new Error(`${screen.name} (${lang}): ${e.message}`, { cause: e });
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser?.close();
    server.kill();
    await new Promise((r) => (server.exitCode === null ? server.once('exit', r) : r()));
    rmSync(temp, { recursive: true, force: true });
  }
}
