// End-to-end tests for room-copilot.html, run in real headless Chromium against
// the local mock services in mock-servers.mjs (no API keys or network needed).
//
// The browser gets a FAKE MICROPHONE that plays a generated audio file, so the
// real audio path runs: getUserMedia → AudioWorklet → 16 kHz PCM → WebSocket.
//
// Scenarios:
//   1. Desktop, live mode: settings entry & persistence across reload, mic →
//      Deepgram streaming, transcript lines (incl. a two-speaker utterance split),
//      local tone cues, Gemini tone clips, gate → streamed note cards, PASS
//      suppression, Ask, ledger, connection pass, prompt caching layout, stop,
//      export, and session restore after reload.
//   2. Phone (Pixel 7 emulation): demo mode, layout fits the screen (no sideways scroll).
//   3. Bad keys: clear error messages for a rejected Anthropic key and Deepgram key.
//
// Usage: npm test   (after npm run build). Screenshots go to test/screenshots/.

import { createRequire } from "node:module";
// Playwright is loaded with require() so a globally installed copy (NODE_PATH) works too.
// On your own machine: `npm i -D playwright && npx playwright install chromium`.
const { chromium, devices } = createRequire(import.meta.url)("playwright");
import { execFileSync } from "node:child_process";
import { mkdirSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startMockServers, TEST_KEYS, DG_SCRIPT } from "./mock-servers.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = path.join(root, "test", "screenshots");
mkdirSync(shots, { recursive: true });

// ---------- tiny assertion helper ----------
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${!ok && detail ? `  — ${detail}` : ""}`);
}
async function waitFor(page, fn, arg, timeout = 30000) {
  try { await page.waitForFunction(fn, arg, { timeout, polling: 200 }); return true; }
  catch { return false; }
}

// ---------- fake microphone audio: 60 s of pink noise with a slow volume swell ----------
const fakeWav = path.join(root, "test", "fake-mic.wav");
if (!existsSync(fakeWav)) {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i",
    "anoisesrc=d=60:c=pink:a=0.3,volume='0.4+0.4*sin(2*PI*t/3)':eval=frame",
    "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", fakeWav]);
}

const mock = await startMockServers({ htmlPath: path.join(root, "room-copilot.html") });
const base = mock.origin;
console.log(`Mock services on ${base}`);

const browser = await chromium.launch({
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-audio-capture=${fakeWav}`,
    "--autoplay-policy=no-user-gesture-required",
  ],
});

/** Collect uncaught page errors: any of these fails the run. */
function watchErrors(page, bucket) {
  page.on("pageerror", (e) => bucket.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/401|403|authentication|invalid credentials|Failed to load resource/i.test(m.text())) bucket.push("console: " + m.text()); });
}

/* =====================================================================
 * Scenario 1: desktop, live mode
 * ===================================================================== */
console.log("\nScenario 1: desktop, live microphone → Deepgram → Claude");
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, acceptDownloads: true });
  await ctx.grantPermissions(["microphone"], { origin: base });
  const page = await ctx.newPage();
  const errors = []; watchErrors(page, errors);
  await page.goto(base);

  check("SDK bundle loaded", await page.evaluate(() => !!window.AnthropicSDK?.Anthropic));
  check("first run opens the settings drawer", await page.locator("#settingsDrawer.open").isVisible());

  // Enter keys and settings through the real UI
  await page.fill("#anthropicKey", TEST_KEYS.anthropic);
  await page.fill("#deepgramKey", TEST_KEYS.deepgram);
  await page.fill("#geminiKey", TEST_KEYS.gemini);
  await page.fill("#instructions", "Focus on risks to the launch date. Keep notes short.");
  await page.fill("#background", "Weekly launch sync.");
  await page.fill("#speakerNames", "1=Alex, 2=Priya, 3=Sam");
  await page.check("#toneAudio");
  await page.locator('[data-preset="tone"]').click();
  await page.locator("#frequency").evaluate((e) => { e.value = "5"; e.dispatchEvent(new Event("input")); });
  await page.locator("#settingsDrawer summary").click(); // open Advanced
  await page.fill("#anthropicBaseURL", `${base}/anthropic`);
  await page.fill("#deepgramURL", `${base.replace("http", "ws")}/deepgram`);
  await page.fill("#geminiBaseURL", `${base}/gemini`);

  // Reload: everything must persist
  await page.reload();
  const persisted = await page.evaluate(() => ({
    a: document.querySelector("#anthropicKey").value, d: document.querySelector("#deepgramKey").value,
    g: document.querySelector("#geminiKey").value, i: document.querySelector("#instructions").value,
    f: document.querySelector("#frequency").value, tone: document.querySelector("#toneAudio").checked,
    presets: window.__roomCopilot.S.presets,
  }));
  check("API keys persist after reload", persisted.a === TEST_KEYS.anthropic && persisted.d === TEST_KEYS.deepgram && persisted.g === TEST_KEYS.gemini, JSON.stringify(persisted));
  check("instructions, frequency, toggles and presets persist", persisted.i.startsWith("Focus on risks") && persisted.f === "5" && persisted.tone && persisted.presets.includes("tone"), JSON.stringify(persisted));
  check("settings drawer stays closed once keys exist", !(await page.locator("#settingsDrawer.open").isVisible()));

  // Speed up the connection pass for the test (normally every 4 minutes)
  await page.evaluate(() => { window.__roomCopilot.S.connectionMinutes = 0.3; });

  await page.click("#btnStart");
  check("Start switches to listening", await waitFor(page, () => document.querySelector("#stateText").textContent === "Listening", null, 8000));

  // The mock emits the 17 scripted utterances over ~45 s of audio (18 lines: one is split)
  const expectedLines = DG_SCRIPT.length + DG_SCRIPT.filter((u) => u.then).length;
  const gotAll = await waitFor(page, (n) => window.__roomCopilot.session.lines.length >= n, expectedLines, 90000);
  const lines = await page.evaluate(() => window.__roomCopilot.session.lines);
  check(`all ${expectedLines} transcript lines arrived`, gotAll, `got ${lines.length}`);

  const conn = mock.log.deepgram.connections[0] || {};
  check("Deepgram auth via WebSocket subprotocol [token, key]", conn.protocols?.[0] === "token" && conn.protocols?.[1] === TEST_KEYS.deepgram, JSON.stringify(conn.protocols));
  check("Deepgram params: linear16 16 kHz, diarize, interim, filler words",
    conn.params?.encoding === "linear16" && conn.params?.sample_rate === "16000" && conn.params?.diarize === "true" && conn.params?.interim_results === "true" && conn.params?.filler_words === "true", JSON.stringify(conn.params));
  check("microphone audio streamed (≥ 30 s of PCM)", mock.log.deepgram.bytes >= 30 * 32000, `${mock.log.deepgram.bytes} bytes`);

  const split = lines.findIndex((l) => l.text === "I think so.");
  check("two speakers in one utterance → two lines", split >= 0 && lines[split + 1]?.text.startsWith("Great, marketing") && lines[split].speaker !== lines[split + 1].speaker);
  check("line timestamps increase", lines.every((l, i) => i === 0 || l.start >= lines[i - 1].start));
  check("speaker names applied in transcript", (await page.evaluate(() => { document.querySelector("#btnTranscript").click(); return document.querySelector("#transcriptList").innerText; })).includes("Priya:"));
  await page.screenshot({ path: path.join(shots, "desktop-transcript.png") });
  await page.click("#transcriptDrawer [data-close]");

  check("local cue: hesitation detected from filler words", lines.some((l) => l.cues.some((c) => c.startsWith("hesitant"))), JSON.stringify(lines.map((l) => l.cues)));
  check("local cue: loudness measured from the ring buffer", lines.filter((l) => l.rms > 0).length >= lines.length - 2);

  check("Gemini tone clips sent as WAV with the key", mock.log.gemini.length > 0 && mock.log.gemini.every((g) => g.wavHeader === "RIFF" && g.key === TEST_KEYS.gemini && g.mimeType === "audio/wav"), JSON.stringify(mock.log.gemini.slice(0, 2)));
  check("Gemini tone attached to transcript lines", lines.some((l) => /tone: dry, flat; sarcasm likely/.test(l.tone)));

  // Claude traffic
  const reqs = mock.log.anthropic;
  if (!reqs.length) console.log("    (debug) toasts:", await page.textContent("#toasts"), "| baseURL:", await page.evaluate(() => window.__roomCopilot.S.anthropicBaseURL));
  const gates = reqs.filter((r) => r.kind === "gate");
  const comments = reqs.filter((r) => r.kind === "comment");
  check("gate ran (Haiku, structured JSON output, low effort)", gates.length >= 2 && gates.every((g) => g.body.model === "claude-haiku-5-5" && g.body.output_config.effort === "low"), `${gates.length} gate calls`);
  check("browser-access header sent", reqs.every((r) => r.headers["anthropic-dangerous-direct-browser-access"] === "true"));
  check("notes written by Opus 5.5, streamed, with refusal fallback beta",
    comments.length >= 1 && comments.every((c) => c.body.model === "claude-opus-5-5" && c.body.stream === true && c.body.fallbacks === "default" && /server-side-fallback-2026-07-01/.test(c.headers["anthropic-beta"] || "")),
    JSON.stringify(comments.map((c) => [c.body.model, c.headers["anthropic-beta"]])));
  const sys = comments[0]?.body.system || "";
  check("system prompt carries presets, user instructions, names, background",
    /Tone & dynamics/.test(sys) && /Focus on risks to the launch date/.test(sys) && /Speaker 2 is Priya/.test(sys) && /Weekly launch sync/.test(sys));
  const lastComment = comments[comments.length - 1]?.body.messages[0].content;
  check("prompt includes transcript with cue tags, ledger and earlier notes",
    JSON.stringify(lastComment || "").includes("{hesitant") && JSON.stringify(lastComment || "").includes("YOUR EARLIER NOTES"));

  const notes = await page.evaluate(() => window.__roomCopilot.session.notes);
  const passReplies = comments.filter((c) => c.replyText === "PASS").length;
  const shownAuto = notes.filter((n) => n.trigger === "gate").length;
  check("gate-approved notes appear as cards", shownAuto >= 1 && (await page.locator(".card").count()) >= 1);
  check("PASS replies never become cards", notes.every((n) => !/^PASS/.test(n.text)) && shownAuto === comments.length - passReplies, `comments=${comments.length} pass=${passReplies} shown=${shownAuto}`);
  const timed = notes.filter((n) => n.trigger === "gate");
  check("automatic notes carry a ⏱ readout with a stage breakdown",
    timed.length >= 1 && timed.every((n) => n.timing && n.timing.total >= 0 && n.timing.total < 30 && /transcription .* "comment\?" check .* note started/.test(n.timing.breakdown)),
    JSON.stringify(timed.map((n) => n.timing)));
  check("⏱ badge shown on cards", (await page.locator(".card .timing").count()) >= 1 && /⏱ \d+\.\ds/.test(await page.locator(".card .timing").first().textContent()));
  check("standard speed when fast mode is off", mock.log.anthropic.filter((r) => r.kind === "comment").every((r) => r.body.speed === undefined));
  check("feed shows newest note first", await page.evaluate(() => {
    const ids = [...document.querySelectorAll(".card")].map((c) => Number(c.dataset.id));
    return ids.every((id, i) => i === 0 || id < ids[i - 1]);
  }));

  // Ledger: 15+ lines → one Haiku ledger update
  check("notes ledger built", await waitFor(page, () => window.__roomCopilot.session.ledger.includes("COMMITMENTS"), null, 15000));

  // Connection pass (accelerated to 0.3 min)
  check("connection pass produced a cross-conversation note", await waitFor(page, () => window.__roomCopilot.session.notes.some((n) => n.trigger === "connection"), null, 30000));

  // Ask with a typed question
  await page.fill("#askInput", "What's the biggest risk right now?");
  await page.press("#askInput", "Enter");
  check("Ask answers a typed question", await waitFor(page, () => window.__roomCopilot.session.notes.some((n) => n.trigger === "ask" && n.text.startsWith("Biggest risk")), null, 15000));
  const askReq = mock.log.anthropic.find((r) => r.kind === "ask");
  check("Ask sends the user's question", JSON.stringify(askReq?.body.messages).includes("What's the biggest risk right now?"));

  // Pin & dismiss
  await page.locator(".card").last().locator('button[title="Pin to top"]').click();
  check("pin moves a card to the top", await page.locator(".card").first().evaluate((c) => c.classList.contains("pinned")));
  const before = await page.locator(".card").count();
  await page.locator(".card").nth(1).locator('button[title="Dismiss"]').click();
  check("dismiss hides a card", (await page.locator(".card").count()) === before - 1);

  check("cost meter shows a running estimate", /^\$\d+\.\d\d$/.test(await page.textContent("#costText")));
  await page.screenshot({ path: path.join(shots, "desktop-feed.png") });

  // Stop
  await page.click("#btnStart");
  check("Stop returns to idle and closes Deepgram cleanly",
    await waitFor(page, () => document.querySelector("#stateText").textContent === "Idle", null, 5000) &&
    await new Promise((r) => setTimeout(() => r(mock.log.deepgram.controlMessages.some((m) => m.includes("CloseStream"))), 1000)));

  // Prompt caching layout with a long transcript (inject 60 lines, inspect the request blocks)
  const blocks = await page.evaluate(() => {
    const rc = window.__roomCopilot;
    for (let i = 0; i < 60; i++) rc.session.lines.push({ id: 10000 + i, speaker: i % 3, text: "line " + i, start: 100 + i, end: 100.5 + i, cues: [], tone: "" });
    return null;
  }).then(async () => {
    await page.fill("#askInput", "summary?"); await page.press("#askInput", "Enter");
    await waitFor(page, () => window.__roomCopilot.session.notes.filter((n) => n.trigger === "ask").length >= 2, null, 10000);
    const last = mock.log.anthropic.filter((r) => r.kind === "ask").pop();
    return last.body.messages[0].content;
  });
  const cached = blocks.filter((b) => b.cache_control);
  check("long transcripts split into cacheable chunks with one breakpoint on the last full chunk",
    blocks.length >= 4 && cached.length === 1 && blocks.indexOf(cached[0]) === blocks.length - 3, `blocks=${blocks.length} cachedAt=${blocks.indexOf(cached[0])}`);

  // Export
  await page.click("#btnSettings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#btnExport")]);
  const exported = readFileSync(await download.path(), "utf8");
  check("export contains notes, ledger and transcript", /## AI notes/.test(exported) && /## Notes ledger/.test(exported) && /Priya: QA hasn't|Sam: QA hasn't/.test(exported));
  await page.screenshot({ path: path.join(shots, "desktop-settings.png") });

  // Session restore after reload
  const notesBefore = await page.evaluate(() => window.__roomCopilot.session.notes.length);
  await page.waitForTimeout(2500); // throttled save
  await page.reload();
  const notesAfter = await page.evaluate(() => window.__roomCopilot.session.notes.length);
  check("session (transcript + notes) restored after reload", notesAfter === notesBefore && (await page.evaluate(() => window.__roomCopilot.session.lines.length)) > 60);

  check("no uncaught page errors (desktop)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/* =====================================================================
 * Scenario 2: phone (Pixel 7) – demo mode and layout
 * ===================================================================== */
console.log("\nScenario 2: Android phone (Pixel 7 emulation), demo mode");
{
  const ctx = await browser.newContext({ ...devices["Pixel 7"] });
  await ctx.addInitScript(([url, key]) => {
    window.DEMO_STEP_MS = 400; // play the scripted meeting fast
    if (!localStorage.getItem("roomCopilot.settings.v1")) {
      localStorage.setItem("roomCopilot.settings.v1", JSON.stringify({ anthropicKey: key, anthropicBaseURL: url, frequency: 5 }));
    }
  }, [`${base}/anthropic`, TEST_KEYS.anthropic]);
  const page = await ctx.newPage();
  const errors = []; watchErrors(page, errors);
  await page.goto(base);
  await page.screenshot({ path: path.join(shots, "phone-empty.png") });

  await page.evaluate(() => { window.__roomCopilot.S.frequency = 5; window.__roomCopilot.startDemo(); });
  check("demo plays the scripted meeting", await waitFor(page, () => window.__roomCopilot.session.lines.length >= 18, null, 20000));
  check("demo produces notes on the phone", await waitFor(page, () => document.querySelectorAll(".card").length >= 1, null, 20000));
  await page.waitForTimeout(1500);

  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check("no horizontal scrolling at phone width", fits);
  const headerFits = await page.evaluate(() => {
    const r = document.querySelector("#btnSettings").getBoundingClientRect();
    return r.right <= window.innerWidth;
  });
  check("header buttons fit on screen", headerFits);
  await page.screenshot({ path: path.join(shots, "phone-feed.png") });
  await page.click("#btnSettings");
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, "phone-settings.png") });
  await page.click("#settingsDrawer [data-close]");
  await page.click("#btnTranscript");
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, "phone-transcript.png") });
  check("no uncaught page errors (phone)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/* =====================================================================
 * Scenario 3: bad keys give clear messages
 * ===================================================================== */
console.log("\nScenario 3: wrong API keys");
{
  const ctx = await browser.newContext();
  await ctx.grantPermissions(["microphone"], { origin: base });
  await ctx.addInitScript(([b]) => {
    if (!localStorage.getItem("roomCopilot.settings.v1")) localStorage.setItem("roomCopilot.settings.v1", JSON.stringify({
      anthropicKey: "sk-ant-WRONG", deepgramKey: "dg-WRONG", anthropicBaseURL: `${b}/anthropic`, deepgramURL: `${b.replace("http", "ws")}/deepgram`,
    }));
  }, [base]);
  const page = await ctx.newPage();
  await page.goto(base);

  await page.click("#btnStart");
  check("wrong Deepgram key → clear message, back to idle",
    await waitFor(page, () => /Deepgram refused/.test(document.querySelector("#toasts").innerText) && document.querySelector("#stateText").textContent === "Idle", null, 10000));

  await page.evaluate(() => window.__roomCopilot.session.lines.push({ id: 1, speaker: 0, text: "hello", start: 0, end: 1, cues: [], tone: "" }));
  await page.click("#btnAsk");
  check("wrong Anthropic key → clear message", await waitFor(page, () => /rejected the API key/.test(document.querySelector("#toasts").innerText), null, 10000));
  await ctx.close();
}

/* =====================================================================
 * Scenario 4: opened straight from disk (file://), as when double-clicking the file
 * ===================================================================== */
console.log("\nScenario 4: opened as a local file (file://)");
{
  const ctx = await browser.newContext();
  await ctx.addInitScript(([b, k]) => {
    if (!localStorage.getItem("roomCopilot.settings.v1")) localStorage.setItem("roomCopilot.settings.v1", JSON.stringify({
      anthropicKey: k.anthropic, deepgramKey: k.deepgram, frequency: 5,
      anthropicBaseURL: `${b}/anthropic`, deepgramURL: `${b.replace("http", "ws")}/deepgram`,
    }));
  }, [base, TEST_KEYS]);
  const page = await ctx.newPage();
  const errors = []; watchErrors(page, errors);
  await page.goto("file://" + path.join(root, "room-copilot.html"));
  await page.click("#btnStart");
  check("file://: microphone + AudioWorklet + Deepgram produce transcript lines", await waitFor(page, () => window.__roomCopilot.session.lines.length >= 3, null, 30000));
  check("file://: Claude notes appear", await waitFor(page, () => document.querySelectorAll(".card").length >= 1, null, 20000));
  await page.reload();
  check("file://: keys persist across reload", (await page.inputValue("#anthropicKey")) === TEST_KEYS.anthropic);
  check("no uncaught page errors (file://)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/* =====================================================================
 * Scenario 5: saved instruction sets
 * ===================================================================== */
console.log("\nScenario 5: saved instruction sets");
{
  const ctx = await browser.newContext({ ...devices["Pixel 7"], acceptDownloads: true });
  await ctx.addInitScript(([b, k]) => {
    if (!localStorage.getItem("roomCopilot.settings.v1")) localStorage.setItem("roomCopilot.settings.v1", JSON.stringify({
      anthropicKey: k.anthropic, deepgramKey: k.deepgram, anthropicBaseURL: `${b}/anthropic`,
    }));
  }, [base, TEST_KEYS]);
  const page = await ctx.newPage();
  const errors = []; watchErrors(page, errors);
  const dialogs = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); d.accept(); });
  await page.goto(base);
  await page.click("#btnSettings");
  const rc = (fn) => page.evaluate(fn);

  // Built-in "Sunday sermon" set is offered on first run
  check("built-in 'Sunday sermon' and 'Tuesday men's group' sets are offered on first run",
    JSON.stringify(await rc(() => Object.keys(window.__roomCopilot.sets))) === '["Sunday sermon","Tuesday men\'s group"]' &&
    (await page.locator('#setSelect option[value="Sunday sermon"]').count()) === 1);
  check("built-in set has no active selection until chosen", (await page.inputValue("#setSelect")) === "");

  // Build and save set 1
  await page.fill("#instructions", "Board meeting: focus on financial risk and runway.");
  await page.locator('[data-preset="devil"]').click();
  await page.locator("#frequency").evaluate((e) => { e.value = "2"; e.dispatchEvent(new Event("input")); });
  await page.fill("#setName", "Board meeting");
  await page.click("#btnSaveSet");
  check("save a set", (await rc(() => Object.keys(window.__roomCopilot.sets))).includes("Board meeting") && (await page.inputValue("#setSelect")) === "Board meeting");
  check("status says the set is in use", /Using “Board meeting”\./.test(await page.textContent("#setStatus")));
  await page.screenshot({ path: path.join(shots, "phone-saved-sets.png") });

  await page.fill("#instructions", "Board meeting: focus on financial risk and runway. Also hiring.");
  check("editing shows 'unsaved changes'", /unsaved changes/.test(await page.textContent("#setStatus")));
  await page.fill("#instructions", "Board meeting: focus on financial risk and runway.");
  check("reverting the edit clears 'unsaved changes'", !/unsaved/.test(await page.textContent("#setStatus")));

  // Save set 2 with different content
  await page.fill("#instructions", "Coach me on listening and asking open questions.");
  await page.locator('[data-preset="devil"]').click();
  await page.locator('[data-preset="coach"]').click();
  await page.locator("#frequency").evaluate((e) => { e.value = "4"; e.dispatchEvent(new Event("input")); });
  await page.fill("#setName", "1:1 coaching");
  await page.press("#setName", "Enter");
  check("save a second set (Enter key)", (await rc(() => Object.keys(window.__roomCopilot.sets).length)) === 4);

  // Load set 1 and verify every field + the UI
  await page.selectOption("#setSelect", "Board meeting");
  const loaded = await rc(() => ({ S: window.__roomCopilot.S, chipsOn: [...document.querySelectorAll('#presetChips .chip[aria-pressed="true"]')].map((c) => c.dataset.preset),
    text: document.querySelector("#instructions").value, freqLabel: document.querySelector("#frequencyLabel").textContent }));
  check("loading restores instructions, presets and frequency (state + screen)",
    loaded.S.instructions.startsWith("Board meeting") && loaded.text.startsWith("Board meeting") && loaded.S.presets.includes("devil") && !loaded.S.presets.includes("coach") &&
    loaded.chipsOn.includes("devil") && !loaded.chipsOn.includes("coach") && loaded.S.frequency === 2 && /sparing/.test(loaded.freqLabel), JSON.stringify(loaded.chipsOn));
  check("no confirmation needed when nothing is unsaved", dialogs.length === 0, dialogs.join(" | "));

  // The loaded set drives what Claude is told
  await rc(() => window.__roomCopilot.session.lines.push({ id: 1, speaker: 0, text: "Our runway is nine months.", start: 0, end: 2, cues: [], tone: "" }));
  const before = mock.log.anthropic.length;
  await page.click("#settingsDrawer [data-close]");
  await page.click("#btnAsk");
  await waitFor(page, (n) => document.querySelectorAll(".card").length >= 1, null, 10000);
  const sent = mock.log.anthropic.slice(before).find((r) => r.kind === "ask");
  check("loaded set is what Claude receives", /financial risk and runway/.test(sent?.body.system || "") && /Devil's advocate/.test(sent?.body.system || "") && !/Coach me/.test(sent?.body.system || ""));

  // Persistence
  await page.reload();
  await page.click("#btnSettings");
  check("sets and the active set survive a reload", (await rc(() => Object.keys(window.__roomCopilot.sets).length)) === 4 && (await page.inputValue("#setSelect")) === "Board meeting");

  // Unsaved changes → confirm before switching
  await page.fill("#instructions", "temporary edit");
  await page.selectOption("#setSelect", "1:1 coaching");
  check("switching with unsaved changes asks first", dialogs.some((d) => /Discard your unsaved changes/.test(d)));
  check("…and then loads the other set", (await page.inputValue("#instructions")).startsWith("Coach me"));

  // Export (no keys inside)
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#btnExportSets")]);
  const exportPath = await dl.path();
  const exported = readFileSync(exportPath, "utf8");
  const parsed = JSON.parse(exported);
  check("export file contains all four sets", parsed.type === "instruction-sets" && Object.keys(parsed.sets).length === 4);
  check("export file contains no API keys", !exported.includes(TEST_KEYS.anthropic) && !exported.includes(TEST_KEYS.deepgram) && !/Key"/.test(exported));

  // Delete, then import back
  await page.selectOption("#setSelect", "Board meeting");
  await page.click("#btnDeleteSet");
  check("delete removes the set", JSON.stringify(await rc(() => Object.keys(window.__roomCopilot.sets).sort())) === '["1:1 coaching","Sunday sermon","Tuesday men\'s group"]');
  await page.setInputFiles("#importSetsFile", exportPath);
  check("import restores sets (merge by name)", await waitFor(page, () => Object.keys(window.__roomCopilot.sets).length === 4, null, 5000) &&
    /Imported 4 sets \(3 replaced\)/.test(await page.textContent("#toasts")));

  // Bad file is rejected cleanly
  await page.setInputFiles("#importSetsFile", { name: "junk.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') });
  check("a wrong file is rejected with a message", await waitFor(page, () => /couldn't be imported/.test(document.querySelector("#toasts").innerText), null, 5000));

  // New session clears the conversation but not the sets
  await page.click("#btnNewSession");
  check("New session keeps saved sets", (await rc(() => Object.keys(window.__roomCopilot.sets).length)) === 4 && (await rc(() => window.__roomCopilot.session.lines.length)) === 0);

  // Sunday sermon: loading it sets up a sermon-shaped prompt (settings drawer is still open here)
  await page.selectOption("#setSelect", "Sunday sermon");
  const sermon = await rc(() => ({ S: window.__roomCopilot.S, chipsOn: [...document.querySelectorAll('#presetChips .chip[aria-pressed="true"]')].map((c) => c.dataset.preset).sort() }));
  check("'Sunday sermon' loads sermon presets, sparing frequency, tone off",
    JSON.stringify(sermon.chipsOn) === '["connections","sermon"]' && sermon.S.frequency === 2 && sermon.S.connectionMinutes === 8 &&
    !sermon.S.toneHints && !sermon.S.toneAudio && /worship sermon/.test(sermon.S.instructions) && /pew/.test(sermon.S.background), JSON.stringify(sermon.chipsOn));
  await rc(() => window.__roomCopilot.session.lines.push({ id: 1, speaker: 0, text: "Turn with me to Romans chapter eight, verse twenty-eight.", start: 0, end: 3, cues: [], tone: "" }));
  const beforeSermon = mock.log.anthropic.length;
  await page.click("#settingsDrawer [data-close]");
  await page.click("#btnAsk");
  await waitFor(page, (n) => document.querySelectorAll(".card").length >= 1, null, 10000);
  const sermonReq = mock.log.anthropic.slice(beforeSermon).find((r) => r.kind === "ask");
  check("Claude receives the sermon instructions", /Sermon notes:/.test(sermonReq?.body.system || "") && /worship sermon/.test(sermonReq?.body.system || "") &&
    !/Devil's advocate|Coach me/.test(sermonReq?.body.system || ""));

  // A deleted built-in set stays deleted after a reload
  await page.click("#btnSettings");
  await page.click("#btnDeleteSet");
  await page.reload();
  await page.click("#btnSettings");
  check("a deleted built-in set doesn't come back", !(await rc(() => Object.keys(window.__roomCopilot.sets))).includes("Sunday sermon"));

  check("no uncaught page errors (sets)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/* =====================================================================
 * Scenario 6: fast mode switch + timing readout
 * ===================================================================== */
console.log("\nScenario 6: fast mode and timing");
{
  const ctx = await browser.newContext();
  await ctx.addInitScript(([b, k]) => {
    window.DEMO_STEP_MS = 400;
    if (!localStorage.getItem("roomCopilot.settings.v1")) localStorage.setItem("roomCopilot.settings.v1", JSON.stringify({
      anthropicKey: k.anthropic, anthropicBaseURL: `${b}/anthropic`, frequency: 5,
    }));
  }, [base, TEST_KEYS]);
  const page = await ctx.newPage();
  const errors = []; watchErrors(page, errors);
  await page.goto(base);
  await page.click("#btnSettings");
  await page.check("#fastMode");
  await page.click("#settingsDrawer [data-close]");
  await page.reload();
  check("fast mode switch persists", await page.isChecked("#fastMode"));

  const before = mock.log.anthropic.length;
  await page.evaluate(() => window.__roomCopilot.startDemo());
  check("demo notes appear with fast mode on", await waitFor(page, () => window.__roomCopilot.session.notes.some((n) => n.trigger === "gate"), null, 20000));
  await waitFor(page, () => window.__roomCopilot.rt.mode === "idle", null, 20000);
  const reqs = mock.log.anthropic.slice(before);
  check("note requests send speed: \"fast\"", reqs.filter((r) => r.kind === "comment").length >= 1 && reqs.filter((r) => r.kind === "comment").every((r) => r.body.speed === "fast"));
  check("the Haiku check never sends speed", reqs.filter((r) => r.kind === "gate").every((r) => r.body.speed === undefined));
  const notes = await page.evaluate(() => window.__roomCopilot.session.notes.filter((n) => n.trigger === "gate"));
  check("demo notes have a plausible ⏱ (0–20 s) flagged fast", notes.length >= 1 && notes.every((n) => n.timing.total >= 0 && n.timing.total < 20 && n.timing.fast), JSON.stringify(notes.map((n) => n.timing)));
  check("card shows ⚡ for fast notes", /⚡/.test(await page.locator(".card .timing").first().textContent()));
  const usageKeys = await page.evaluate(() => Object.keys(window.__roomCopilot.session.usage.models));
  check("fast-mode tokens tracked separately for pricing", usageKeys.includes("claude-opus-5-5 (fast)"), JSON.stringify(usageKeys));

  // Fast mode rejected → falls back to standard speed, note still appears
  mock.control.rejectFast = true;
  const n0 = await page.evaluate(() => window.__roomCopilot.session.notes.length);
  const before2 = mock.log.anthropic.length;
  await page.click("#btnAsk");
  check("when fast mode is refused, the note still arrives at normal speed",
    await waitFor(page, (n) => window.__roomCopilot.session.notes.length > n, n0, 10000));
  const r2 = mock.log.anthropic.slice(before2);
  check("…by retrying once without speed", r2.some((r) => r.kind === "rejected-fast") && r2.some((r) => r.kind === "ask" && r.body.speed === undefined));
  check("…and says so once", /Fast mode isn't available/.test(await page.textContent("#toasts")));
  const askNote = await page.evaluate(() => window.__roomCopilot.session.notes.at(-1));
  check("Ask answer has a ⏱ (tap → answer)", askNote.timing && /^Ask → answer appeared/.test(askNote.timing.breakdown) && !askNote.timing.fast);
  mock.control.rejectFast = false;

  await page.click("#btnSettings");
  check("Session panel shows average note delay", /avg \d+\.\ds · median/.test(await page.textContent("#usageBox")));
  await page.screenshot({ path: path.join(shots, "desktop-speed-settings.png") });
  await page.click("#settingsDrawer [data-close]");
  await page.locator(".card .timing").first().click();
  check("tapping ⏱ shows the breakdown (for phones)", await waitFor(page, () => /→/.test(document.querySelector("#toasts").innerText), null, 3000));
  await page.screenshot({ path: path.join(shots, "desktop-timing.png") });
  check("no uncaught page errors (fast mode)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

/* =====================================================================
 * Scenario 7: Bible verses + the "Tuesday men's group" set
 * ===================================================================== */
console.log("\nScenario 7: Bible verses and the men's group set");
{
  const ctx = await browser.newContext({ ...devices["Pixel 7"] });
  await ctx.addInitScript(([b, k]) => {
    if (!localStorage.getItem("roomCopilot.settings.v1")) localStorage.setItem("roomCopilot.settings.v1", JSON.stringify({
      anthropicKey: k.anthropic, deepgramKey: k.deepgram, anthropicBaseURL: `${b}/anthropic`, bibleBaseURL: `${b}/bible`, esvBaseURL: `${b}/esv`,
    }));
  }, [base, TEST_KEYS]);
  const page = await ctx.newPage();
  const errors = []; watchErrors(page, errors);
  await page.goto(base);
  const rc = (fn, arg) => page.evaluate(fn, arg);
  let t = 0;
  const say = (text) => rc(([text, s]) => window.__roomCopilot.addLine({ speaker: 0, text, start: s, end: s + 2 }), [text, (t += 5)]);
  const verseCards = () => rc(() => window.__roomCopilot.session.notes.filter((n) => n.kind === "verse").map((n) => n.text));

  const parsed = await rc(() => ["Turn to John 3:16.", "Romans chapter eight, verse twenty-eight", "First Corinthians 13:4 through 7", "Jude 24",
    "Psalm 23 is my favorite", "Mark 10 people came", "John three sixteen", "Psalm one hundred nineteen verse one hundred five"]
    .map((x) => window.__roomCopilot.findScriptureRefs(x).map((r) => r.display).join("|")));
  check("parser: spoken references found; chapter-only and names ignored", JSON.stringify(parsed) ===
    JSON.stringify(["John 3:16", "Romans 8:28", "1 Corinthians 13:4-7", "Jude 1:24", "", "", "John 3:16", "Psalms 119:105"]), JSON.stringify(parsed));

  await page.click("#btnSettings");
  check("built-in 'Tuesday men's group' set is offered", (await rc(() => Object.keys(window.__roomCopilot.sets))).includes("Tuesday men's group"));
  check("verse lookup is off by default", (await rc(() => window.__roomCopilot.S.verseLookup)) === false);
  await page.selectOption("#setSelect", "Tuesday men's group");
  const st = await rc(() => ({ S: window.__roomCopilot.S, chips: [...document.querySelectorAll('#presetChips .chip[aria-pressed="true"]')].map((c) => c.dataset.preset).sort(),
    look: document.querySelector("#verseLookup").checked, opts: document.querySelectorAll("#bibleVersion option").length, hint: document.querySelector("#bibleVersionHint").textContent }));
  check("men's group set: answers + commentary + connections, verses on, active, 60 words",
    JSON.stringify(st.chips) === '["answers","commentary","connections"]' && st.S.verseLookup && st.look && st.S.frequency === 4 && st.S.maxWords === 60 && st.S.bibleVersion === "BSB", JSON.stringify(st.chips));
  check("Bible version picker lists 10 versions with a source hint", st.opts === 10 && /bible-api\.com/.test(st.hint), st.hint);
  await page.screenshot({ path: path.join(shots, "phone-bible-settings.png") });
  await page.click("#settingsDrawer [data-close]");

  // BSB from bible-api.com, reference split across two lines
  await say("Let's open to Romans chapter eight,");
  await say("verse twenty-eight, please.");
  check("reference split over two lines → verse card (BSB)", await waitFor(page, () => window.__roomCopilot.session.notes.some((n) => n.kind === "verse"), null, 5000) &&
    mock.log.bible.some((r) => r.ref === "Romans 8:28" && r.translation === "bsb"), JSON.stringify(mock.log.bible));
  const first = (await verseCards())[0] || "";
  check("verse card text: reference, version, cleaned text", /^Romans 8:28 \(BSB\)\nMock bsb text of Romans 8:28 with a line break\.$/.test(first), first);
  await page.screenshot({ path: path.join(shots, "phone-verse-card.png") });

  const nBible = mock.log.bible.length;
  await say("Like Romans 8:28 says, all things work together.");
  await say("Psalm 23 is a good one too.");
  await say("And Genesis 1:99, whatever that is.");
  await new Promise((r) => setTimeout(r, 800));
  check("repeat within 10 min isn't fetched again; chapter-only isn't fetched", mock.log.bible.length === nBible + 1 && mock.log.bible.at(-1).ref === "Genesis 1:99");
  check("a reference that doesn't exist is ignored quietly", (await verseCards()).length === 1 && !/Couldn't look up/.test(await page.textContent("#toasts")));

  // ESV with a key
  await page.click("#btnSettings");
  await page.selectOption("#bibleVersion", "ESV");
  check("ESV without a key: hint says it needs one", /Needs a free ESV API key/.test(await page.textContent("#bibleVersionHint")));
  await page.fill("#esvKey", TEST_KEYS.esv);
  await page.click("#settingsDrawer [data-close]");
  await say("John 3:16 is the classic.");
  check("ESV verses come from api.esv.org with the user's key", await waitFor(page, () => window.__roomCopilot.session.notes.filter((n) => n.kind === "verse").length === 2, null, 5000) &&
    mock.log.esv.at(-1)?.q === "John 3:16" && mock.log.esv.at(-1)?.auth === `Token ${TEST_KEYS.esv}` && mock.log.esv.at(-1)?.params["include-short-copyright"] === "true");
  check("ESV card", /^John 3:16 \(ESV\)\nMock ESV text of John 3:16\. \(ESV\)$/.test((await verseCards())[1] || ""), (await verseCards())[1]);

  // NIV: no free API → Claude from memory, clearly marked
  await page.click("#btnSettings");
  await page.selectOption("#bibleVersion", "NIV");
  await page.click("#settingsDrawer [data-close]");
  const nA = mock.log.anthropic.length;
  await say("Ephesians two, eight through nine.");
  check("NIV verses are written by Claude and marked 'check the wording'", await waitFor(page, () => window.__roomCopilot.session.notes.filter((n) => n.kind === "verse").length === 3, null, 8000) &&
    mock.log.anthropic.slice(nA).some((r) => r.kind === "verse" && /New International Version/.test(r.body.system) && JSON.stringify(r.body.messages).includes("Ephesians 2:8-9")) &&
    /^Ephesians 2:8-9 \(NIV\)\n8 For it is by grace[^]*Check the wording\.\)$/.test((await verseCards())[2] || ""), (await verseCards())[2]);

  // What Claude is told
  const nB = mock.log.anthropic.length;
  await page.click("#btnAsk");
  await waitFor(page, (n) => window.__roomCopilot.session.notes.filter((x) => x.kind === "ask").length >= 1, null, 10000);
  const sys = mock.log.anthropic.slice(nB).find((r) => r.kind === "ask")?.body.system || "";
  check("Claude gets the men's group presets, the Bible version and the verse-card rule",
    /Answer questions heard:/.test(sys) && /Bible commentary:/.test(sys) && /men's Bible study/.test(sys) && /New International Version \(NIV\)/.test(sys) && /verse card/.test(sys));
  const userMsg = JSON.stringify(mock.log.anthropic.slice(nB).find((r) => r.kind === "ask")?.body.messages || "");
  check("Claude sees the verse cards among earlier notes (so it won't repeat them)", /\(verse\) Romans 8:28 \(BSB\)/.test(userMsg));
  check("verse cards are styled as their own kind", (await page.locator(".card .kind", { hasText: "verse" }).count()) === 3);
  check("no uncaught page errors (Bible)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

await browser.close();
await mock.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) { console.log("FAILED:\n" + failed.map((f) => `  - ${f.name}: ${f.detail}`).join("\n")); process.exit(1); }
