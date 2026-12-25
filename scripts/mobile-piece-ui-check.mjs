import assert from "node:assert/strict";
import { readFile, unlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import tailwind from "@tailwindcss/postcss";
import { chromium, webkit, expect } from "@playwright/test";

// Real components and production CSS, synthetic content/audio, no app routes or
// database/session/SW changes. Resolve async Server Components before HTML render.
const messages = Object.fromEntries(await Promise.all(["en", "de"].map(async locale =>
  [locale, JSON.parse(await readFile(`messages/${locale}.json`, "utf8"))],
)));
const nodeBundle = ".mobile-piece-ui-test.mjs";
await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import React from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import { MemberHomePage } from './components/home/MemberHomePage';
    import { PieceCard } from './components/PieceCard';
    import { AssignmentDueChip } from './components/practice/AssignmentDueChip';
    import { getTranslations } from 'next-intl/server';
    export { resolvePracticePassageLoop } from './lib/practice-passage-loop';
    async function expand(node) {
      if (Array.isArray(node)) {
        const children = await Promise.all(node.map(expand));
        return children.map((child, index) => React.isValidElement(child)
          ? React.cloneElement(child, { key: child.key ?? index }) : child);
      }
      if (!React.isValidElement(node)) return node;
      if (typeof node.type === 'function') return expand(await node.type(node.props));
      return React.cloneElement(node, {}, await expand(node.props.children));
    }
    export async function renderHome(model) {
      return renderToStaticMarkup(await expand(await MemberHomePage({
        model, organization: { name: 'Choir' },
        navigation: { resourceLinksEnabled: true, piecesHref: '/pieces', practiceHref: '/practice' },
      })));
    }
    export async function renderDueDate(locale) {
      const t = await getTranslations('practice');
      return renderToStaticMarkup(
        <div id="assignment-date" className="flex flex-wrap gap-2 rounded-xl border p-4">
          <strong>Review the final chorus</strong>
          <AssignmentDueChip dueAt="2026-09-23T17:30:00Z" locale={locale} t={t} />
        </div>
      );
    }
    export async function renderLongPiece() {
      return renderToStaticMarkup(await expand(await PieceCard({
        href: '/pieces/long-title', showCategory: true,
        piece: {
          title: 'Es ist ein Ros entsprungen – Fassung für gemischten Chor',
          composer: 'Traditionell', category: 'Traditionals', status: 'in_progress',
          hasPracticeTask: true, lastOpenedAt: null,
        },
      })));
    }
  ` }, bundle: true, packages: "external", platform: "node", format: "esm", outfile: nodeBundle,
  plugins: [{ name: "server-fixture", setup(b) {
    b.onResolve({ filter: /^next\/link$|^next-intl\/server$/ }, a => ({ path: a.path, namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ resolveDir: process.cwd(), loader: "tsx", contents: a.path === "next/link"
      ? `import React from 'react'; export default function Link({ prefetch, ...p }) { return <a {...p} />; }`
      : `import { createTranslator } from 'next-intl';
         export async function getLocale() { return globalThis.fixtureLocale; }
         export async function getTranslations(namespace) {
           return createTranslator({ locale: globalThis.fixtureLocale, messages: globalThis.fixtureMessages, namespace });
         }` }));
  } }],
});
const { renderHome, renderLongPiece, renderDueDate, resolvePracticePassageLoop } = await import(pathToFileURL(`${process.cwd()}/${nodeBundle}`));
await unlink(nodeBundle);
const mapEntries = Array.from({ length: 6 }, (_, index) => ({
  playIndex: index + 1, internalMeasure: index + 1, externalMeasure: null,
  occurrence: 1, startSeconds: index * 2, endSeconds: index * 2 + 2,
  durationSeconds: 2, needsReview: false,
}));
const barOnly = { audioStartSeconds: null, audioEndSeconds: null, startMeasure: 3, endMeasure: 4, mapEntries };
assert.deepEqual(resolvePracticePassageLoop(barOnly), { startSeconds: 4, endSeconds: 8 });
assert.deepEqual(resolvePracticePassageLoop({ ...barOnly, audioStartSeconds: 1, audioEndSeconds: 3 }), { startSeconds: 1, endSeconds: 3 });
for (const patch of [{ mapEntries: [] }, { endMeasure: 20 }, { endMeasure: 1 }, { startMeasure: null }]) {
  assert.deepEqual(resolvePracticePassageLoop({ ...barOnly, ...patch }), { startSeconds: null, endSeconds: null });
}
assert.deepEqual(resolvePracticePassageLoop({ ...barOnly, startMeasure: 3.5, endMeasure: 4.5 }), { startSeconds: 5, endSeconds: 7 });

const home = {};
for (const locale of ["en", "de"]) {
  globalThis.fixtureLocale = locale;
  globalThis.fixtureMessages = messages[locale];
  home[locale] = await renderHome({
    user: { displayName: 'Member', voiceGroupName: null }, enabledFeatures: { rehearsals: true, concerts: true },
    nextRehearsal: null, nextConcert: null, currentPieces: [], primaryPractice: null, recentItem: null,
    practiceItems: [], openPracticeItemCount: 0,
    voiceGroup: { name: null, members: [], memberOverflow: 0, loadFailed: false },
    lastRehearsal: {
      type: 'regular', startsAt: '2026-09-28T17:00:00Z', href: '#rehearsal',
      archiveSummary: 'Altos: try to catch the pure interval at the beginning of Turning Steps.',
      homeworkNotes: 'Please repeat your voices and memorize Turning Steps as well as Five Lines.',
      correctionNotes: null, workedOnNotes: null,
      workedPieces: ['Five Lines', 'Turning Steps', 'Short Arcs'].map((title, i) => ({ title, slug: String(i), href: '#piece' })),
      practiceSections: [{ id: 'passage', title: 'Soprano I & II independent', pieceTitle: 'Turning Steps', href: '#passage' },
        { id: 'long', title: 'LongUnbrokenPassageTitle'.repeat(8), pieceTitle: 'Long piece title', href: '#long' }],
      practiceSectionOverflow: 0,
    },
  });
  home[locale] += await renderLongPiece();
  home[locale] += await renderDueDate(locale);
}
const browserBundle = await build({
  stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { NextIntlClientProvider } from 'next-intl';
    import { PieceSectionNavigation } from './components/pieces/PieceSectionNavigation';
    import { PracticeAudioPlayer } from './components/PracticeAudioPlayer';
    import { VoiceMixerPlayer } from './components/VoiceMixerPlayer';
    import { resolvePracticePassageLoop } from './lib/practice-passage-loop';
    const locale = new URL(location.href).searchParams.get('locale') || 'en';
    const messages = ${JSON.stringify(messages)}[locale];
    const entries = ${JSON.stringify(mapEntries)};
    const loop = resolvePracticePassageLoop({ audioStartSeconds: null, audioEndSeconds: null,
      startMeasure: 3, endMeasure: 4, mapEntries: entries });
    window.mixerCalls = { loops: [], seeks: [], rates: [] };
    const p = messages.pieces;
    const items = ['practiceNotes','difficultPassages','playbacks','sheetMusic','concertRecordings','referenceRecordings'].map((key, i) => ({ href: '#section-' + i, label: p[key], mobileLabel: p[key + 'Short'] }));
    items.splice(1, 0, { href: '#assignments', label: messages.practice.assignments });
    const sets = ['unmapped', 'mapped'].map((id, i) => ({ id, name: id, mapEntries: i ? entries : [], tracks: [], measureMapId: null }));
    const root = createRoot(document.getElementById('root'));
    window.renderFixture = (count = 7) => {
      const menuItems = [...items, { href: '#extra', label: p.playbacks }].slice(0, count);
      root.render(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Berlin">
        <PieceSectionNavigation items={menuItems} />
        <div style={{ height: 600 }} />
        {items.map(item => <section key={item.href} id={item.href.slice(1)} style={{ minHeight: 160 }}><h2>{item.label}</h2></section>)}
        <div id="traditional"><PracticeAudioPlayer src="/tone.wav" loopStart={loop.startSeconds} loopEnd={loop.endSeconds} allowCustomLoopEditing={false} /></div>
        <VoiceMixerPlayer memberVoiceGroupId={null} playbackSets={sets} initialPassage={{ id: 'p', title: 'Passage', playbackSetId: 'mapped', startMeasure: 3, endMeasure: 4, defaultTempoPercent: 75 }} />
      </NextIntlClientProvider>
      );
    };
    window.renderFixture();
  ` }, bundle: true, platform: "browser", format: "iife", write: false,
  plugins: [{ name: "mixer-transport-fixture", setup(b) {
    b.onResolve({ filter: /use-voice-mixer$/ }, () => ({ path: "transport", namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: `
      const noop = () => {};
      const loop = v => window.mixerCalls.loops.push(v);
      const seek = v => window.mixerCalls.seeks.push(v);
      const rate = v => window.mixerCalls.rates.push(v);
      export function useVoiceMixer() { return { status: 'ready', position: 0, duration: 12, isPlaying: false,
        setTrackGain: noop, setTrackMuted: noop, pause: noop, play: noop, seek, setLoop: loop, setPlaybackRate: rate }; }
    ` }));
  } }],
});
const require = createRequire(import.meta.url);
const postcss = createRequire(require.resolve("@tailwindcss/postcss"))("postcss");
const css = (await postcss([tailwind()]).process(await readFile("app/globals.css", "utf8"), { from: "app/globals.css" })).css;
const samples = 20 * 8000;
const wav = Buffer.alloc(44 + samples * 2);
wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
const server = createServer((req, res) => {
  if (req.url === '/bundle.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(browserBundle.outputFiles[0].text); }
  if (req.url === '/style.css') { res.setHeader('Content-Type', 'text/css'); return res.end(css); }
  if (req.url === '/tone.wav') {
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Accept-Ranges', 'bytes');
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1;
    if (range) {
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${wav.length}`);
    }
    res.setHeader('Content-Length', end - start + 1);
    return res.end(wav.subarray(start, end + 1));
  }
  const locale = new URL(req.url, 'http://localhost').searchParams.get('locale') || 'en';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="${locale}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body style="margin:0;font-family:Arial"><header style="height:64px;position:fixed;top:0;width:100%;z-index:40;background:white">Choir</header><main style="padding:80px 16px 16px">${home[locale]}<div id="root" class="mt-8"></div></main><script src="/bundle.js"></script></body></html>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}`;
console.log(`Mobile component fixture: ${url}`);
if (process.argv.includes('--serve')) {
  console.log('Serving real components for visual inspection; stop this process when done.');
} else {
  try {
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch();
      try {
        for (const locale of ['en', 'de']) {
          const page = await browser.newPage({ viewport: { width: 393, height: 852 } });
          const errors = [];
          page.on('pageerror', error => errors.push(error.message));
          await page.goto(`${url}/?locale=${locale}`);
          const nav = page.locator('nav');
          await nav.locator('a').first().waitFor();
          for (const width of [320, 360, 393, 412]) {
            await page.setViewportSize({ width, height: 852 });
            const bounds = await page.evaluate(() => {
              const card = document.querySelector('[aria-labelledby="workspace-last"]');
              const rect = card.getBoundingClientRect();
              return { viewport: innerWidth, width: document.documentElement.scrollWidth,
                outside: [...card.querySelectorAll('li, a, ul')].filter(el => el.getBoundingClientRect().right > rect.right - 10).length,
                rows: new Set([...document.querySelectorAll('nav a')].map(el => el.offsetTop)).size };
            });
            assert.equal(bounds.width, bounds.viewport, `${engine.name()} ${locale} ${width}: horizontal overflow`);
            assert.equal(bounds.outside, 0, `${locale} ${width}: rehearsal content exceeds card`);
            assert.equal(bounds.rows, 3, `${locale} ${width}: seven links use three columns`);
            const date = await page.locator('#assignment-date time').evaluate(time => {
              const range = document.createRange();
              range.selectNodeContents(time);
              const lines = range.getClientRects().length;
              range.setStart(time.firstChild, time.textContent.indexOf('2026'));
              return { lines, yearAndTime: range.getClientRects().length, text: time.textContent };
            });
            assert.match(date.text, /2026.*19:30/);
            assert.ok(date.lines <= 2 && date.yearAndTime === 1,
              `${locale} ${width}: the due time must stay with the year in a one- or two-line pill`);
            const title = page.getByText('Es ist ein Ros entsprungen', { exact: false });
            assert.ok(await title.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
              `${locale} ${width}: arrangement title must wrap without clipping`);
            for (const count of [6, 8]) {
              await page.evaluate(count => window.renderFixture(count), count);
              await expect(nav.locator('a')).toHaveCount(count);
              const layout = await nav.locator('div').first().evaluate(panel => ({
                columns: getComputedStyle(panel).gridTemplateColumns.split(' ').length,
                rows: new Set([...panel.querySelectorAll('a')].map(el => el.offsetTop)).size,
              }));
              assert.equal(layout.columns, count > 7 ? 4 : 3, `${locale} ${width}: columns for ${count} items`);
              assert.equal(layout.rows, 2);
            }
            await page.evaluate(() => window.renderFixture(7));
            await expect(nav.locator('a')).toHaveCount(7);
          }
          await nav.scrollIntoViewIfNeeded();
          const expandedHeight = (await nav.boundingBox()).height;
          await nav.locator('button').click();
          assert.equal(await nav.locator('button').getAttribute('aria-expanded'), 'false');
          assert.equal(await nav.locator('a:visible').count(), 0);
          assert.ok((await nav.boundingBox()).height < expandedHeight / 2);
          await nav.locator('button').focus(); await page.keyboard.press('Enter');
          assert.equal(await nav.locator('a:visible').count(), 7);
          await nav.locator('a[href="#section-3"]').click();
          await page.waitForFunction(() => location.hash === '#section-3');
          const target = await page.locator('#section-3').boundingBox();
          assert.ok(target.y >= (await nav.boundingBox()).y + (await nav.boundingBox()).height);
          await page.setViewportSize({ width: 1280, height: 900 });
          await expect(nav.locator('a:visible'), 'desktop links remain visible after mobile collapse').toHaveCount(7);
          await page.waitForFunction(() => window.mixerCalls.loops.some(l => l?.enabled));
          const calls = await page.evaluate(() => window.mixerCalls);
          assert.ok(calls.loops.some(l => l?.startSeconds === 4 && l.endSeconds === 8 && l.enabled));
          assert.ok(calls.seeks.includes(4)); assert.ok(calls.rates.includes(0.75));
          assert.equal(await page.locator('#voice-mixer select').first().inputValue(), 'mapped');
          await page.locator('#traditional audio').evaluate(audio => audio.load());
          await page.waitForFunction(() => {
            const audio = document.querySelector('#traditional audio');
            return audio && Math.abs(audio.currentTime - 4) < 0.01;
          });
          assert.equal(await page.locator('#traditional audio').evaluate(audio => audio.paused), true, 'loop preparation must not autoplay');
          assert.deepEqual(errors, []);
          await page.close();
        }
      } finally { await browser.close(); }
    }
    console.log('PASS: Chromium/WebKit, EN/DE, 320–412px containment; 3 columns up to 7 items, 4 for 8; accordion/keyboard/anchors/desktop; traditional and mixer loop preparation.');
  } finally { server.close(); }
}
