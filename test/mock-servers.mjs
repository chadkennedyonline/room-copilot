// Local stand-ins for the three cloud services, so the page can be tested end to
// end without real API keys or network access. One HTTP server on one port:
//
//   GET  /                     → serves room-copilot.html (a real http://localhost
//                                origin, so microphone + localStorage behave as in production)
//   POST /anthropic/v1/messages → Anthropic Messages API mock (JSON and SSE streaming)
//   WS   /deepgram             → Deepgram live-transcription mock (WebSocket)
//   POST /gemini/v1beta/models/<model>:generateContent → Gemini mock (tone JSON)
//   GET  /bible/<reference>?translation=<id> → bible-api.com mock (verse JSON; "Genesis 1:99" → 404)
//   GET  /esv/v3/passage/text/?q=<reference> → api.esv.org mock (needs "Token esv-test-000")
//
// Every request is recorded in `log` so tests can assert on what the page sent
// (headers, model names, prompt structure, audio bytes, auth subprotocol, …).

import http from "node:http";
import { readFile } from "node:fs/promises";
import { WebSocketServer } from "ws";

export const TEST_KEYS = { anthropic: "sk-ant-test-123", deepgram: "dg-test-456", gemini: "gm-test-789", esv: "esv-test-000" };

/** Scripted utterances the Deepgram mock "hears". Times are seconds of received audio. */
export const DG_SCRIPT = [
  { speaker: 0, text: "Okay let's decide whether we ship the mobile app on the fifteenth." },
  { speaker: 1, text: "Engineering is in decent shape, offline sync is the last big piece." },
  { speaker: 2, text: "QA hasn't seen offline sync yet. We need a week with it." },
  { speaker: 0, text: "Budget is fixed at fifty thousand, so no extra contractors." },
  { speaker: 1, text: "Um, sync should land by Friday, uh, probably." },
  { speaker: 2, text: "Oh great, another surprise weekend for QA." },
  { speaker: 0, text: "Priya can you commit to Friday?" },
  // Two speakers inside one utterance: the page must split this into two lines
  { speaker: 1, text: "I think so.", then: { speaker: 0, text: "Great, marketing already announced the fifteenth." } },
  { speaker: 2, text: "When did we announce that? Nobody told QA." },
  { speaker: 0, text: "Last Tuesday. What are the risks if sync slips?" },
  { speaker: 1, text: "We could ship sync behind a feature flag." },
  { speaker: 2, text: "The flag off path has never been tested either." },
  { speaker: 0, text: "Worst case we bring in another contractor for testing." },
  { speaker: 1, text: "Also the Android build crashes on older devices." },
  { speaker: 0, text: "Let's park that. Sam will sort out the test plan?" },
  { speaker: 2, text: "Sure." },
  { speaker: 0, text: "Perfect, so we are aligned on the fifteenth." },
];

export async function startMockServers({ htmlPath, port = 0 }) {
  const log = { anthropic: [], deepgram: { connections: [], bytes: 0, controlMessages: [] }, gemini: [], bible: [], esv: [] };
  let commentCount = 0;
  // Test switch: when true, fast-mode requests get a 429 (fast mode has its own rate limit)
  const control = { rejectFast: false };
  let gateCount = 0;

  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  };

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }

      if (req.method === "GET" && (req.url === "/" || req.url.startsWith("/?"))) {
        const html = await readFile(htmlPath);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(html);
      }

      const body = await readBody(req);

      // ---------------- bible-api.com ----------------
      if (req.method === "GET" && req.url.startsWith("/bible/")) {
        const u = new URL(req.url, "http://x");
        const ref = decodeURIComponent(u.pathname.slice("/bible/".length));
        const translation = u.searchParams.get("translation");
        log.bible.push({ ref, translation });
        if (ref === "Genesis 1:99") { res.writeHead(404, { ...cors, "content-type": "application/json" }); return res.end('{"error":"not found"}'); }
        const m = ref.match(/^(.+) (\d+):(\d+)(?:-(\d+))?$/);
        const from = +m[3], to = +(m[4] || m[3]);
        const verses = [];
        for (let v = from; v <= to; v++) verses.push({ book_name: m[1], chapter: +m[2], verse: v, text: `Mock ${translation} text of ${m[1]} ${m[2]}:${v}\n with a line break.` });
        res.writeHead(200, { ...cors, "content-type": "application/json" });
        return res.end(JSON.stringify({ reference: ref, verses, text: verses.map((x) => x.text).join(""), translation_id: translation }));
      }

      // ---------------- api.esv.org ----------------
      if (req.method === "GET" && req.url.startsWith("/esv/v3/passage/text/")) {
        const u = new URL(req.url, "http://x");
        log.esv.push({ q: u.searchParams.get("q"), auth: req.headers.authorization, params: Object.fromEntries(u.searchParams) });
        if (req.headers.authorization !== `Token ${TEST_KEYS.esv}`) { res.writeHead(401, { ...cors, "content-type": "application/json" }); return res.end('{"detail":"Invalid token."}'); }
        res.writeHead(200, { ...cors, "content-type": "application/json" });
        return res.end(JSON.stringify({ query: u.searchParams.get("q"), passages: [`Mock ESV text of ${u.searchParams.get("q")}. (ESV)`] }));
      }

      // ---------------- Anthropic ----------------
      if (req.method === "POST" && req.url.startsWith("/anthropic/v1/messages")) {
        const json = JSON.parse(body);
        const entry = { url: req.url, headers: req.headers, body: json };
        log.anthropic.push(entry);

        // Current SDKs send "Authorization: Bearer <key>"; older ones send "x-api-key". Accept either.
        const key = req.headers["x-api-key"] || (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
        if (key !== TEST_KEYS.anthropic) {
          res.writeHead(401, { ...cors, "content-type": "application/json" });
          return res.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }));
        }

        const userText = JSON.stringify(json.messages);
        const usage = { input_tokens: 1200, output_tokens: 60, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, speed: json.speed === "fast" ? "fast" : "standard" };

        if (json.speed === "fast" && control.rejectFast) {
          entry.kind = "rejected-fast";
          // x-should-retry: false stops the SDK's own retries, so the page's fallback runs at once
          res.writeHead(429, { ...cors, "content-type": "application/json", "x-should-retry": "false" });
          return res.end(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "fast mode rate limit" } }));
        }

        // Gate: structured output request → JSON decision. Alternate yes/no.
        if (json.output_config?.format?.type === "json_schema") {
          entry.kind = "gate";
          gateCount++;
          const decision = gateCount % 2 === 1
            ? { respond: true, kind: "commitment", focus: "Friday commitment sounded uncertain" }
            : { respond: false, kind: "insight", focus: "" };
          return sendMessage(res, json, JSON.stringify(decision), usage);
        }

        // Streaming = commentary (gate-triggered, Ask, or connection pass)
        if (json.stream) {
          entry.kind = /CONNECTION PASS/.test(userText) ? "connection" : /The user (typed|tapped)/.test(userText) ? "ask" : "comment";
          let text;
          if (entry.kind === "connection") text = "Alex fixed the budget at $50k at 0:12, but at 0:40 suggested another contractor. That conflicts; ask which holds.";
          else if (entry.kind === "ask") text = "Biggest risk: nobody has tested the flag-off path, and QA wasn't told about the partner announcement.";
          else {
            commentCount++;
            // Every 3rd automatic comment declines with PASS: it must never show up as a card
            text = commentCount % 3 === 0 ? "PASS" : `Priya's Friday commitment came with hesitation (fillers, long pause). Ask what could make it slip. [${commentCount}]`;
          }
          entry.replyText = text;
          return sendStream(res, json, text, usage);
        }

        // Verse text written by Claude (versions with no free API)
        if (/^You quote the Bible/.test(json.system || "")) {
          entry.kind = "verse";
          return sendMessage(res, json, "8 For it is by grace you have been saved, through faith. 9 Not by works.", usage);
        }

        // Otherwise: ledger update
        entry.kind = "ledger";
        return sendMessage(res, json, "TOPICS: ship date on the 15th; offline sync\nCOMMITMENTS: Priya: sync by Friday (uncertain)\nTENSIONS: fixed budget vs. extra contractor", usage);
      }

      // ---------------- Gemini ----------------
      const gm = req.url.match(/^\/gemini\/v1beta\/models\/([^/:]+):generateContent/);
      if (req.method === "POST" && gm) {
        const json = JSON.parse(body);
        const audio = json.contents?.[0]?.parts?.find((p) => p.inlineData)?.inlineData;
        const wav = audio ? Buffer.from(audio.data, "base64") : Buffer.alloc(0);
        log.gemini.push({ model: decodeURIComponent(gm[1]), key: req.headers["x-goog-api-key"], mimeType: audio?.mimeType, wavHeader: wav.subarray(0, 4).toString(), wavBytes: wav.length });
        if (req.headers["x-goog-api-key"] !== TEST_KEYS.gemini) { res.writeHead(403, cors); return res.end("{}"); }
        res.writeHead(200, { ...cors, "content-type": "application/json" });
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ tone: "dry, flat", sarcasm: 0.7, confidence: 0.8 }) }] } }] }));
      }

      res.writeHead(404, cors); res.end("not found");
    } catch (err) {
      console.error("mock server error", err);
      res.writeHead(500, cors); res.end(String(err));
    }
  });

  // ---------------- Deepgram (WebSocket) ----------------
  const wss = new WebSocketServer({
    noServer: true,
    // Deepgram's browser auth: Sec-WebSocket-Protocol: token, <KEY>. Must echo "token".
    handleProtocols: (protocols) => (protocols.has("token") ? "token" : false),
  });
  server.on("upgrade", (req, socket, head) => {
    if (!req.url.startsWith("/deepgram")) return socket.destroy();
    const protocols = (req.headers["sec-websocket-protocol"] || "").split(",").map((s) => s.trim());
    const conn = { url: req.url, protocols, params: Object.fromEntries(new URL(req.url, "http://x").searchParams) };
    log.deepgram.connections.push(conn);
    // Like the real service: a wrong key is refused at the HTTP handshake (401),
    // so the browser only sees the socket fail before it opens.
    if (protocols[1] !== TEST_KEYS.deepgram && protocols[1] !== "dg-close-after-open") {
      socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (protocols[1] !== TEST_KEYS.deepgram) { ws.close(1008, "invalid credentials"); return; } // post-open rejection variant
      runDeepgramSession(ws, log);
    });
  });

  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  const actualPort = server.address().port;
  return {
    port: actualPort,
    origin: `http://localhost:${actualPort}`,
    log,
    control,
    close: () => new Promise((r) => { wss.close(); server.closeAllConnections?.(); server.close(r); }),
  };
}

/** Drives one Deepgram connection: emits scripted results as audio time passes. */
function runDeepgramSession(ws, log) {
  let audioSeconds = 0;      // derived from bytes received: 16 kHz × 2 bytes
  let next = 0;              // index into DG_SCRIPT
  let t = 0.5;               // Deepgram-relative time where the next utterance starts
  const pending = [];        // utterances scheduled with their end time

  // Pre-compute word timings: 0.3 s per word, 0.6 s gap between utterances
  const schedule = [];
  for (const u of DG_SCRIPT) {
    const parts = [u, ...(u.then ? [u.then] : [])];
    const words = [];
    for (const p of parts) {
      for (const w of p.text.split(" ")) {
        words.push({ word: w.replace(/[.,?!]/g, "").toLowerCase(), punctuated_word: w, start: t, end: t + 0.28, speaker: p.speaker, confidence: 0.95 });
        t += 0.3;
      }
    }
    schedule.push({ words, end: t });
    t += 0.6;
  }

  ws.on("message", (data, isBinary) => {
    if (!isBinary) { log.deepgram.controlMessages.push(String(data)); return; }
    log.deepgram.bytes += data.length;
    audioSeconds += data.length / 32000;
    while (next < schedule.length && audioSeconds >= schedule[next].end) {
      const u = schedule[next++];
      const transcript = u.words.map((w) => w.punctuated_word).join(" ");
      // 1) an interim result, 2) the final result with speech_final, 3) UtteranceEnd
      const alt = (words) => ({ transcript, confidence: 0.95, words });
      ws.send(JSON.stringify({ type: "Results", is_final: false, speech_final: false, channel: { alternatives: [alt([])] } }));
      ws.send(JSON.stringify({ type: "Results", is_final: true, speech_final: true, start: u.words[0].start, duration: u.end - u.words[0].start, channel: { alternatives: [alt(u.words)] } }));
      ws.send(JSON.stringify({ type: "UtteranceEnd", last_word_end: u.end }));
    }
  });
}

function sendMessage(res, req, text, usage) {
  res.writeHead(200, { "access-control-allow-origin": "*", "content-type": "application/json" });
  res.end(JSON.stringify({
    id: "msg_mock_" + Math.random().toString(36).slice(2), type: "message", role: "assistant", model: req.model,
    content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null, usage,
  }));
}

/** Server-sent events in the exact shape of the Messages streaming API. */
async function sendStream(res, req, text, usage) {
  res.writeHead(200, { "access-control-allow-origin": "*", "content-type": "text/event-stream", "cache-control": "no-cache" });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  send("message_start", { type: "message_start", message: { id: "msg_mock_s", type: "message", role: "assistant", model: req.model, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } });
  // A thinking block first (empty text, as with display "omitted"), like the real API
  send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
  send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig" } });
  send("content_block_stop", { type: "content_block_stop", index: 0 });
  send("content_block_start", { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } });
  const pieces = text.match(/.{1,6}/gs) || [];
  for (const p of pieces) { send("content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: p } }); await sleep(15); }
  send("content_block_stop", { type: "content_block_stop", index: 1 });
  send("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
  send("message_stop", { type: "message_stop" });
  res.end();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
