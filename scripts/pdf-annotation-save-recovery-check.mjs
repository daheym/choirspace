import assert from "node:assert/strict";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium } from "@playwright/test";

// Mount the real React hook without requiring a database or changing the app.
const bundle = await build({
  stdin: {
    contents: `
      import React from "react";
      import { createRoot } from "react-dom/client";
      import { usePdfAnnotationEditor } from "./components/pdf/usePdfAnnotationEditor";
      function Harness() {
        window.editor = usePdfAnnotationEditor({
          activePageNumber: 1, apiUrl: "/api/annotations", initialAnnotations: [],
          initialCanEditShared: true,
          organizationId: "10000000-0000-4000-8000-000000000001",
          pieceFileId: "60000000-0000-4000-8000-000000000001",
          readOnly: false, unsavedWarning: "Unsaved annotations",
          userId: "20000000-0000-4000-8000-000000000001",
        });
        return React.createElement("pre", null, JSON.stringify({
          failed: window.editor.failedCount, pending: window.editor.pendingCount,
          annotations: window.editor.annotations.length,
        }));
      }
      createRoot(document.getElementById("root")).render(React.createElement(Harness));
    `,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  write: false,
});
const server = createServer((request, response) => {
  response.setHeader("Content-Type", request.url === "/bundle.js" ? "text/javascript" : "text/html");
  response.end(request.url === "/bundle.js" ? bundle.outputFiles[0].text : '<div id="root"></div><script src="/bundle.js"></script>');
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch();
try {
  for (const scenario of ["http-failure", "timeout", "response-body-timeout", "keepalive-quota", "lost-response", "login-redirect", "pending-group", "shared-layer"]) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(scenario)) continue;
    const page = await browser.newPage();
    page.setDefaultTimeout(5_000);
    await page.addInitScript((scenario) => {
      window.attempts = [];
      window.saved = new Map();
      window.saveMode = scenario;
      const realSetTimeout = window.setTimeout.bind(window);
      // Advance only the production save timeout, leaving React/grouping alone.
      window.setTimeout = (callback, ms, ...args) => realSetTimeout(callback, ms === 20_000 ? 80 : ms, ...args);
      window.fetch = async (url, options) => {
        const body = options.body ? JSON.parse(options.body) : null;
        const id = body?.id ?? String(url).split("/").at(-1);
        window.attempts.push({ body, id, keepalive: options.keepalive, method: options.method, url });
        const mode = window.saveMode;
        window.saveMode = "success";
        if (["http-failure", "pending-group", "shared-layer"].includes(mode)) return new Response("failure", { status: 500 });
        if (mode === "timeout" || mode === "response-body-timeout") {
          const stalled = () => new Promise((_, reject) => {
            options.signal.addEventListener("abort", () => reject(new DOMException("Timed out", "AbortError")), { once: true });
          });
          return mode === "timeout" ? stalled() : { status: 201, redirected: false, text: stalled };
        }
        if (mode === "keepalive-quota") {
          if (!options.keepalive) throw new Error("expected keepalive attempt");
          throw new TypeError("Keepalive quota exhausted");
        }
        if (mode === "login-redirect") return { status: 200, redirected: true, text: async () => "login" };
        if (options.method === "POST") window.saved.set(id, body);
        else window.saved.delete(id);
        if (mode === "lost-response") {
          // The server committed but the browser never received the response.
          throw new TypeError("Connection lost after commit");
        }
        return new Response(options.method === "POST" ? "{}" : null, { status: options.method === "POST" ? 201 : 204 });
      };
    }, scenario);
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => window.editor?.editingAvailable);
    if (scenario === "shared-layer") {
      await page.evaluate(() => window.editor.setEditingTarget("shared"));
      await page.waitForFunction(() => window.editor.editingTarget === "shared");
    }
    await page.evaluate((scenario) => {
      const editor = window.editor;
      const now = Date.now();
      editor.createStroke({
        annotationType: "pen", completedAtMs: now + 1, startedAtMs: now,
        pageNumber: 1, points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }],
        style: editor.styles.pen,
      });
      editor.setTool("pen"); // Flush the pending group.
      if (scenario === "pending-group") {
        // The failure callback must flush and preserve a second unfinished group.
        editor.createStroke({
          annotationType: "pen", completedAtMs: now + 3, startedAtMs: now + 2,
          pageNumber: 1, points: [{ x: 0.7, y: 0.8 }, { x: 0.8, y: 0.9 }],
          style: editor.styles.pen,
        });
      } else {
        // Enqueue an undo while the create is still in flight.
        editor.undo();
      }
    }, scenario);
    if (["keepalive-quota", "lost-response"].includes(scenario)) {
      await page.waitForFunction(() => window.editor.pendingCount === 0);
      const state = await page.evaluate(() => ({
        failed: window.editor.failedCount,
        attempts: window.attempts,
        saved: window.saved.size,
      }));
      assert.equal(state.failed, 0, scenario);
      assert.equal(state.saved, 0, "undo remains the final saved state");
      assert.deepEqual(state.attempts.map((a) => a.method), ["POST", "POST", "DELETE"]);
      assert.equal(state.attempts[0].id, state.attempts[1].id, "fallback retains the UUID");
      assert.equal(state.attempts[1].keepalive, false, "foreground fallback releases keepalive dependency");
    } else {
      await page.waitForFunction(() => window.editor.failedCount === 2 && window.editor.pendingCount === 0);
      assert.equal(await page.evaluate(() => window.attempts.length), 1, "later writes must wait behind the failure");
      assert.equal(await page.evaluate(() => window.editor.editingAvailable), false);
      if (scenario === "pending-group") {
        assert.equal(await page.evaluate(() => window.editor.annotations.length), 2, "unsaved marks remain visible");
        // A second failed retry must preserve both marks and their order.
        await page.evaluate(() => { window.saveMode = "http-failure"; window.editor.retry(); });
        await page.waitForFunction(() => window.editor.failedCount === 2 && window.editor.pendingCount === 0);
      }
      await page.evaluate(() => { window.editor.retry(); window.editor.retry(); });
      await page.waitForFunction(() => window.editor.pendingCount === 0 && window.editor.failedCount === 0);
      const state = await page.evaluate(() => ({ attempts: window.attempts, saved: window.saved.size, canEdit: window.editor.editingAvailable }));
      assert.deepEqual(state.attempts.map((a) => a.method), scenario === "pending-group"
        ? ["POST", "POST", "POST", "POST"]
        : ["POST", "POST", "DELETE"]);
      assert.equal(state.attempts[0].id, state.attempts[1].id, "retry retains the UUID");
      assert.equal(state.saved, scenario === "pending-group" ? 2 : 0, "retry preserves the final edit state");
      assert.equal(state.canEdit, true, "editing recovers without reloading");
      if (scenario === "shared-layer") assert.equal(state.attempts[1].body.layerType, "shared");
    }
    // Exercise another actual write after recovery, not only the enabled flag.
    await page.evaluate(() => {
      const editor = window.editor;
      const now = Date.now();
      editor.createStroke({
        annotationType: "pen", completedAtMs: now + 1, startedAtMs: now,
        pageNumber: 1, points: [{ x: 0.4, y: 0.5 }, { x: 0.5, y: 0.6 }],
        style: editor.styles.pen,
      });
      editor.setTool(editor.tool === "pen" ? "navigate" : "pen");
    });
    await page.waitForFunction(() => window.editor.pendingCount === 0 && window.editor.failedCount === 0);
    assert.equal(await page.evaluate(() => window.saved.size), scenario === "pending-group" ? 3 : 1, "new marks save in the same editor session");
    await page.close();
    console.log(`PDF annotation save recovery passed: ${scenario}`);
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
