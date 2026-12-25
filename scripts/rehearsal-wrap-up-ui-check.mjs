import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { createRequire } from "node:module";
import tailwind from "@tailwindcss/postcss";

const require = createRequire(import.meta.url);
const postcss = createRequire(require.resolve("@tailwindcss/postcss"))(
  "postcss",
);
const id = (n) => `72000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const locales = Object.fromEntries(
  ["en", "de"].map((locale) => [
    locale,
    JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")),
  ]),
);
const model = {
  organizationId: id(1),
  ensemble: { id: id(2), name: "Chamber choir" },
  canPublish: true,
  revision: { rehearsal: "2026-09-01T22:00:00Z", tasks: { [id(20)]: null, [id(21)]: null } },
  rehearsal: {
    id: id(3),
    starts_at: "2026-09-01T18:00:00Z",
    ends_at: "2026-09-01T20:00:00Z",
    type: "rehearsal",
    archived_at: null,
    location: "Hall",
    archive_summary: null,
  },
  pieces: [
    {
      id: id(4),
      title: "Evening song",
      composer: "Composer",
      status: "in_progress",
    },
    {
      id: id(13),
      title: "Finished anthem",
      composer: "Former composer",
      status: "ready",
    },
    {
      id: id(14),
      title: "Archived motet",
      composer: "Archive composer",
      status: "archived",
    },
  ],
  voiceGroups: [
    { id: id(5), name: "Soprano", short_name: "S" },
    { id: id(12), name: "Alto", short_name: "A" },
  ],
  audioFiles: [],
  playbackOptions: { audioFiles: [], sets: [], maps: {}, passages: [] },
  measureMaps: [],
  nextRehearsal: null,
  attendance: { attended: 1, recorded: 2 },
  attendanceModel: {
    candidates: [
      {
        userId: id(7),
        displayName: "Bea",
        voiceGroupId: id(5),
        attendance: null,
      },
      {
        userId: id(9),
        displayName: "Zara",
        voiceGroupId: id(12),
        attendance: null,
      },
      {
        userId: id(6),
        displayName: "Anna",
        voiceGroupId: id(5),
        attendance: { attended: true, note: "Existing note" },
      },
      {
        userId: id(10),
        displayName: "Aaron",
        voiceGroupId: null,
        attendance: null,
      },
      {
        userId: id(11),
        displayName: "Mira",
        voiceGroupId: id(5),
        attendance: null,
      },
    ],
    formerParticipants: [
      { attendanceId: id(8), attended: false, voiceGroupLabel: "Alto" },
    ],
    unlinkedAttendance: [],
  },
  initialDraft: {
    privateNotes: "Existing leadership note",
    assignments: [{
      id: id(20), title: "Existing shared task", description: "", dueAt: "",
      pieceId: id(4), targetRehearsalId: "", audienceScope: "selected",
      voiceGroupIds: [id(5), id(12)],
    }, {
      id: id(21), title: "Removed task", description: "", dueAt: "",
      pieceId: "", targetRehearsalId: "", audienceScope: "all", voiceGroupIds: [],
    }],
    sections: [],
    summary: "Existing recap",
    pieceIds: [id(4), id(13)],
    pieceNotes: {
      [id(4)]: "Existing piece note",
      [id(13)]: "Previously selected piece",
    },
    workedOnNotes: "Existing work",
    correctionNotes: "Existing correction",
    homeworkNotes: "Existing homework",
    attendance: [
      { userId: id(7), attended: null, note: "" },
      { userId: id(9), attended: null, note: "" },
      { userId: id(6), attended: true, note: "Existing note" },
      { userId: id(10), attended: null, note: "" },
      { userId: id(11), attended: null, note: "" },
    ],
  },
};
const mocks = {
  "next/link": `import React from 'react'; export default function Link({children, ...props}) { return React.createElement('a', props, children); }`,
  "next/navigation": `export function useRouter() { return { push() {}, refresh() {} }; }`,
  "@/lib/actions/rehearsal-wrap-up": `import { validateRehearsalWrapUpDraft } from '@/lib/rehearsal-wrap-up-core'; export async function saveRehearsalWrapUpAction(org, ensemble, rehearsal, draft, revision, confirmed, unchanged) { window.review = { revision, confirmed, unchanged }; const parsed = validateRehearsalWrapUpDraft(draft); if (!parsed.ok) return parsed; window.savedDraft = parsed.value; return { ok: true }; }`,
};
const bundle = await build({
  stdin: {
    contents: `
  import React from 'react'; import { createRoot } from 'react-dom/client';
  import { NextIntlClientProvider } from 'next-intl';
  import { RehearsalWrapUp } from './components/rehearsals/RehearsalWrapUp';
  const locale = new URL(location.href).searchParams.get('locale') || 'en';
  createRoot(document.getElementById('root')).render(<NextIntlClientProvider locale={locale} messages={${JSON.stringify(locales)}[locale]} timeZone="Europe/Berlin"><RehearsalWrapUp model={${JSON.stringify(model)}} adminDetailHref="/detail" successHref="/success" /></NextIntlClientProvider>);
`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "ui-boundaries",
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, ({ path }) =>
          path in mocks ? { path, namespace: "fixture" } : undefined,
        );
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
          contents: mocks[path],
          loader: "ts",
          resolveDir: process.cwd(),
        }));
      },
    },
  ],
});
const css = (
  await postcss([tailwind()]).process(readFileSync("app/globals.css", "utf8"), {
    from: path.resolve("app/globals.css"),
  })
).css;
const html = `<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body style="padding:16px;background:var(--workspace-bg)"><main id="root" style="max-width:900px;margin:auto"></main><script>${bundle.outputFiles[0].text}</script></body></html>`;
const browser = await chromium.launch({ headless: true });
try {
  for (const locale of ["en", "de"]) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    await context.route("https://wrap-up.test/**", (route) =>
      route.fulfill({ contentType: "text/html", body: html }),
    );
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`https://wrap-up.test/?locale=${locale}`);
    const t = locales[locale].rehearsalWrapUp;
    const privateNotes = locales[locale].rehearsalPrivateNotes;
    const privateField = page.getByRole("textbox", { name: privateNotes.title, exact: true });
    await expect(privateField).toHaveValue("Existing leadership note");
    await expect(page.getByText(privateNotes.visibility, { exact: true })).toBeVisible();
    await privateField.fill("Discuss next steps privately");
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    await page.screenshot({ path: path.join(tmpdir(), `wrap-up-private-notes-${locale}.png`), fullPage: true });
    const next = () =>
      page
        .getByRole("button", { name: t.actions.continue, exact: true })
        .click();
    const back = () =>
      page.getByRole("button", { name: t.actions.back, exact: true }).click();
    await expect(page.getByText("Evening song", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: /Finished anthem/u }),
    ).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: /Archived motet/u }),
    ).toBeHidden();
    await page
      .getByText(`${locales[locale].admin.addOtherPieces} (1)`, { exact: true })
      .click();
    await page
      .getByRole("checkbox", { name: /Archived motet/u })
      .check();
    await expect(
      page.getByRole("checkbox", { name: /Archived motet/u }),
    ).toBeVisible();
    await page
      .getByRole("textbox", {
        name: t.notes.piece.replace("{piece}", "Archived motet"),
        exact: true,
      })
      .fill("Added during wrap-up");
    await expect(
      page.getByRole("textbox", { name: t.notes.workedOn, exact: true }),
    ).toHaveValue("Existing work");
    await page
      .getByRole("textbox", { name: t.notes.workedOn, exact: true })
      .fill("Blend and phrasing");
    await page
      .getByRole("textbox", {
        name: t.notes.piece.replace("{piece}", "Evening song"),
        exact: true,
      })
      .fill("Bars 8–12");
    await next();
    await page.getByRole("button", { name: t.actions.remove, exact: true }).last().click();
    const audience = locales[locale].voiceGroups.audience;
    const targets = page.getByRole("group", { name: t.fields.target, exact: true });
    await expect(targets.first().getByRole("checkbox", { name: "Soprano", exact: true })).toBeChecked();
    await expect(targets.first().getByRole("checkbox", { name: "Alto", exact: true })).toBeChecked();
    await page.getByRole("button", { name: t.assignments.add, exact: true }).click();
    await page.getByRole("textbox", { name: t.fields.instruction, exact: true }).last().fill("New shared task");
    await expect(targets.last().getByRole("radio", { name: audience.all, exact: true })).toBeChecked();
    await targets.last().getByRole("radio", { name: audience.selected, exact: true }).check();
    await next();
    await expect(page.getByText(t.errors.assignment_invalid, { exact: true })).toBeVisible();
    await targets.last().getByRole("checkbox", { name: "Soprano", exact: true }).check();
    await targets.last().getByRole("checkbox", { name: "Alto", exact: true }).check();
    await targets.last().getByRole("checkbox", { name: "Alto", exact: true }).uncheck();
    await expect(targets.first().getByRole("checkbox", { name: "Alto", exact: true })).toBeChecked();
    await targets.last().getByRole("radio", { name: audience.all, exact: true }).check();
    await targets.last().getByRole("radio", { name: audience.selected, exact: true }).check();
    await expect(targets.last().getByRole("checkbox", { name: "Soprano", exact: true })).not.toBeChecked();
    await targets.last().getByRole("checkbox", { name: "Soprano", exact: true }).check();
    await targets.last().getByRole("checkbox", { name: "Alto", exact: true }).check();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    await next();
    await back();
    await expect(targets.last().getByRole("checkbox", { name: "Alto", exact: true })).toBeChecked();
    await expect(targets.last().getByRole("checkbox", { name: "Soprano", exact: true })).toBeChecked();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(tmpdir(), `wrap-up-assignment-audience-${locale}.png`), fullPage: true });
    await page
      .getByRole("textbox", { name: t.notes.homework, exact: true })
      .fill("Read the poem");
    await next();
    await page
      .getByRole("textbox", { name: t.notes.corrections, exact: true })
      .fill("Short final consonants");
    await next();
    await expect(
      page.getByRole("heading", { name: t.attendance.question }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: t.attendance.former }),
    ).toBeVisible();
    const attendanceRoster = page.locator("[data-attendance-roster]");
    const attendanceRows = await attendanceRoster
      .locator("[data-attendance-member]")
      .evaluateAll((names) =>
        names.map((name) => name.firstChild.textContent.trim()),
      );
    assert.deepEqual(
      attendanceRows,
      ["Anna", "Bea", "Mira", "Zara", "Aaron"],
      `${locale}: attendance should follow configured voice-group and member order`,
    );
    const attendanceGroupCaptions = await attendanceRoster
      .locator("legend")
      .evaluateAll((captions) =>
        captions.map((caption) =>
          caption.innerText.replace(/\s+/gu, " ").trim(),
        ),
      );
    assert.deepEqual(
      attendanceGroupCaptions,
      ["Soprano (3)", "Alto (1)", `${t.attendance.noVoiceGroup} (1)`],
      `${locale}: attendance should caption each group and its member count`,
    );
    const bea = attendanceRoster
      .getByRole("group", { name: "Soprano (3)" })
      .getByRole("checkbox")
      .nth(1);
    await expect(bea).not.toBeChecked();
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await expect(page.getByRole("combobox")).toHaveCount(0);
    await bea.check();
    await back();
    await next();
    await expect(bea).toBeChecked();
    await bea.uncheck();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
        `${locale}: attendance overflow at ${width}`,
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: path.join(tmpdir(), `wrap-up-attendance-${locale}.png`),
      fullPage: true,
    });
    await next();
    await expect(
      page.getByText("Blend and phrasing", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Bars 8–12", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Read the poem", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Short final consonants", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Soprano, Alto:", { exact: true })).toHaveCount(2);
    await expect(page.getByText(/Removed task/u)).toBeVisible();
    await expect(page.getByRole("button", { name: t.actions.publish, exact: true })).toBeDisabled();
    await page.getByRole("checkbox", { name: t.confirmRemovals }).check();
    await page
      .getByRole("button", { name: t.actions.publish, exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => window.savedDraft?.homeworkNotes))
      .toBe("Read the poem");
    const saved = await page.evaluate(() => window.savedDraft);
    const review = await page.evaluate(() => window.review);
    assert.deepEqual(review.confirmed, [id(21)]);
    assert.deepEqual(review.revision, model.revision);
    assert.deepEqual(review.unchanged, [id(20)]);
    assert.equal(saved.assignments.length, 2);
    assert.equal(saved.assignments[1].audienceScope, "selected");
    assert.deepEqual(saved.assignments[1].voiceGroupIds, [id(5), id(12)]);
    assert.deepEqual(saved.assignments[0].voiceGroupIds, [id(5), id(12)]);
    assert.equal(saved.privateNotes, "Discuss next steps privately");
    assert.equal(
      saved.attendance.find((row) => row.userId === id(7)).attended,
      false,
    );
    assert.equal(saved.attendance.find((row) => row.userId === id(7)).note, "");
    assert.equal(
      saved.attendance.find((row) => row.userId === id(6)).note,
      "Existing note",
    );
    assert.equal(saved.pieceNotes[id(4)], "Bars 8–12");
    assert.equal(saved.pieceNotes[id(14)], "Added during wrap-up");
    assert.deepEqual(saved.pieceIds, [id(4), id(13), id(14)]);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log(
    "Wrap-up English/German flow, draft retention, validation, publish payload and 320–1280px checks passed.",
  );
} finally {
  await browser.close();
}
