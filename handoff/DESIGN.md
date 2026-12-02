# Ledger-aware Meeting Copilot: design brief

**Audience:** the engineer (or Claude) building this on a Windows work PC.
**Status:** design proposal. Nothing in this document is built yet. It builds on *Room Copilot*, a working, tested personal prototype included in this package.

---

## 1. Goal

Help one person (the user) during work meetings by combining **what is being said** with **the project ledger**, a set of files per project holding facts, decisions, actions, risks, issues and so on.

| Capability | What the user gets |
|---|---|
| **A. Guide** | **Before the meeting**, a short brief: open actions (especially due or overdue), pending decisions, top risks, and a suggested agenda. **During**, nudges such as "Decision D-14 still pending; nobody has raised it", "Action A-31 (Sam, due Friday) not discussed yet", or "Agenda item 3 not covered, 10 minutes left". |
| **B. Recall** | When the conversation touches something the ledger knows about, the relevant ledger entries appear on screen **verbatim, with their ID and source file**, within ~1–2 s. Examples: someone asks "didn't we decide on vendor X?" and the decision card appears, or a date mentioned conflicts with a ledger decision and gets flagged. The user can also **ask** ("what did we decide about the API freeze?") and get an answer grounded in the ledger, with citations. |
| **C. After (stretch goal)** | Proposed ledger updates (new decisions, actions, risks, status changes) extracted from the meeting, shown as a reviewable diff. **Nothing is written without the user's explicit approval.** |

**Not in scope at first:** multiple users, editing the ledger during the meeting, speaking aloud, joining calls as a bot.

---

## 2. Starting point: Room Copilot (included)

`room-copilot/` is a working single-page app, tested end to end (83 automated checks against mock services). Reuse its pieces instead of starting over:

| Piece | Where (in `src/room-copilot.src.html`, search the `=== n.` banners) | Reuse as-is? |
|---|---|---|
| Mic → AudioWorklet → 16 kHz PCM, ring buffer, ScriptProcessor fallback | §6 | Yes |
| Deepgram streaming client (auth subprotocol, KeepAlive, reconnect, utterance assembly, speaker split) | §7–8 | Yes, but take the key from the local server (§4) |
| Local tone cues (pauses, cut-ins, pace, loudness, fillers) | §8 | Yes |
| Claude pipeline: Haiku **gate** → Opus **comment** (streaming, `PASS` suppression, refusal fallbacks, fast mode), **ledger** (a running *meeting* summary, renamed **minutes** below to avoid confusion), **connection pass**, **Ask** | §10–11 | Yes; extend with project-ledger context |
| Prompt caching layout (transcript in fixed 25-line chunks with one breakpoint) | §10 `transcriptBlocks()` | Yes; put the project ledger *before* the transcript (§6.2) |
| ⏱ timing readout, cost meter, saved instruction sets, export, session persistence | §5b, §12, §13 | Yes |
| Mock services + Playwright e2e tests with a fake microphone | `test/` | Yes; add a mock ledger folder and new scenarios |

**Naming collision:** the prototype's "notes ledger" is a rolling summary of the *current conversation*. In the new app, rename it to **minutes** and reserve "ledger" for the user's **project ledger**.

---

## 3. Recommended architecture

```
┌──────────────────────── Windows PC ────────────────────────┐
│                                                             │
│  Browser (Chrome/Edge) ── http://127.0.0.1:PORT ──┐         │
│   UI: feed, recall cards, guide checklist, Ask    │         │
│   audio capture + Deepgram stream                 │         │
│                                                   ▼         │
│  Local companion server (Node 22, ~1 process)               │
│   • serves the UI (localhost = secure context for the mic)  │
│   • holds API keys (env vars / Windows Credential Manager)  │
│   • /api/claude/*  → proxies Anthropic (keys never in page) │
│   • /api/deepgram-token → short-lived Deepgram token        │
│   • /api/ledger/*  → reads, parses and watches the ledger   │
│   • /api/ledger/proposals → writes ONLY a proposals file    │
│                                                   │         │
│  Ledger folder(s) (local / OneDrive / SharePoint sync) ◄────┘
└─────────────────────────────────────────────────────────────┘
        │ HTTPS                       │ WSS
        ▼                             ▼
   Anthropic API                 Deepgram (or Azure Speech, §8)
```

**Why a local server rather than browser-only:**
- **Keys:** keys stay out of browser storage. For work, this matters.
- **File formats:** a server can read Excel, Word, OneNote exports and PDFs with mature libraries, and can watch files for changes.
- **Write-back:** a server can write back *safely*: one allow-listed proposals file, with backups.
- **Company API setups:** if the company uses Claude via **Amazon Bedrock, Google Vertex AI or Microsoft Foundry**, or through a proxy, only the server changes. The Anthropic SDK has a client for each.

**Alternatives considered:**
- **Browser-only, using the File System Access API.** Chrome and Edge can read a folder the user picks (`showDirectoryPicker`) and remember it. That's fine for a quick prototype with Markdown or CSV ledgers, but weaker on keys, Office formats and write-back.
- **Electron/desktop app.** Nicer to launch, but more to build and maintain. Revisit once the core is proven.

**Launching:** start with a `start-copilot.cmd` that runs the server and opens the browser. Later, optionally a tray app or a scheduled task at logon.

---

## 4. Audio on Windows

- **In-room meetings:** the room microphone, exactly as in the prototype. A USB conference speakerphone helps a lot.
- **Teams/Zoom calls on the same PC:** the microphone only hears the user. To hear everyone:
  - Capture **system audio** with `navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })`. On Windows, Chrome/Edge can include system or tab audio when the user shares a screen or tab and ticks "share audio". Mix it with the mic (`AudioContext` → two `MediaStreamSource`s → one worklet).
  - Alternatively, send **two Deepgram streams** (mic = "me", system = "others"), which gives speaker attribution for free.
  - Check which capture options the company's endpoint security allows.
- **Diarization:** Deepgram labels speakers per stream. Speaker naming is manual in v1, as in the prototype.

---

## 5. The project ledger: ingestion

**First, inspect the user's real ledger and ask before writing parsers.** Formats differ wildly. Expect one or more of: Markdown or Word with headed sections, Excel or CSV RAID logs (Risks, Assumptions, Issues, Decisions), OneNote, Confluence or SharePoint exports.

### 5.1 Normalised entry schema
```jsonc
{
  "id": "ATLAS-D-014",        // stable: use the ledger's own ID if it has one,
                              // else project + type + hash of the text
  "project": "Atlas",
  "type": "decision",         // fact | decision | action | risk | issue | assumption | dependency | note
  "title": "Use Vendor X for payments",
  "text": "Full entry text, verbatim",
  "status": "open",           // open | done | closed | pending | superseded …
  "owner": "Sam",
  "date": "2026-10-02",       // decided / raised
  "due": null,
  "tags": ["payments", "vendor"],
  "source": { "file": "Atlas/ledger.xlsx", "sheet": "Decisions", "row": 15 }
}
```

### 5.2 Ingestion rules
- **Configuration:** one folder per project (or a config listing files). Read-only by default.
- **Parsers:** a small plugin per format (`md`, `csv`, `xlsx`, `docx`). Keep the raw text verbatim; the model must never see a reworded version presented as the original.
- **Watching:** watch for changes (`fs.watch` / chokidar) and re-parse just that file. Show "ledger reloaded 10:42" in the UI.
- **Selecting projects:** the user picks the meeting's project(s) at Start; usually one. Cross-project questions can come later.

---

## 6. Retrieval strategy

### 6.1 Long context first, search second
Ledgers are usually small next to the model's context window. A project ledger of 500 entries × ~60 tokens ≈ **30k tokens**. Current Claude models have a **1M-token context window**.

So by default, **put the selected project's whole ledger in the prompt**, behind a prompt-cache breakpoint. Re-reading cached input costs a small fraction of the normal input price, and avoids an embeddings/vector database and its failure modes ("the retriever missed it").

If a ledger exceeds a budget (say 150k tokens), add **lexical pre-filtering** (BM25 over title + text + tags, plus open/recent entries always included). Consider embeddings only if lexical search measurably misses things.

### 6.2 Prompt layout (cache-friendly; order matters)
```
system:   role + user's instructions + meeting purpose          (stable)
user:     [PROJECT LEDGER — all entries, compact one-per-line]   ← cache breakpoint 1 (stable all meeting)
          [TRANSCRIPT chunk 1] … [chunk n]                       ← cache breakpoint 2 (last full chunk)
          [current partial chunk] [minutes] [earlier notes] [task]   (volatile)
```
The ledger must render **byte-identically** between requests: sorted, no timestamps. If the ledger file changes mid-meeting, accept one cache miss.

### 6.3 A ledger index for the fast gate
The Haiku gate runs after every sentence and must stay fast, so give it a **compact index**: `ID | type | status | title | tags`, about 10–15 tokens per entry, rather than full texts. The gate returns **which IDs are relevant** (structured output). Those entries can then be shown **verbatim, instantly**, with no further model call. That is what makes recall fast, about 1–2 s after the sentence ends, and free of hallucination.

---

## 7. Features in detail

### 7.1 Recall cards (capability B; build first, it's the core value)
- **Gate output, extended from the prototype:**
  `{ respond, kind, focus, ledger_ids: string[], conflict: { id, said, ledger_says } | null }`
- **Card:** the ledger entry or entries **verbatim**, with type, ID, status, owner/date and a "source" link (file path, plus row or heading).
  - Optionally, one line of "why this is relevant now", added by a quick follow-up call. It must not delay the verbatim part.
- **Conflict card** (amber): "Said: launch 15th. Ledger D-014 (2026-10-02): launch 22nd." Phrase it as *possible* conflict; the transcript can be wrong.
- **De-duplication:** don't show the same entry again within N minutes unless a conflict is involved.

### 7.2 Ask (capability B)
- **Sources:** answer from the ledger plus the transcript only, with **citations** (`[ATLAS-D-014]`). If the answer isn't in either: say so. Never fill gaps with guesses.
- **Clickable citations:** clicking a citation opens the entry card.

### 7.3 Guide (capability A)
- **Pre-meeting brief**, from the ledger plus an optional agenda or calendar text the user pastes:
  - due or overdue actions,
  - pending decisions,
  - the highest risks,
  - changes since the last meeting (file modified dates and entry dates),
  - a suggested agenda.

  Shown as a **checklist** panel.
- **During the meeting:** tick items automatically when they're discussed (the gate returns `covered_items`), and nudge about important items not yet covered as time runs out. "Time running out" needs a meeting length from the user, or from the calendar later.

### 7.4 Post-meeting proposals (capability C)
- **Extraction:** a structured-output call over the full transcript plus the ledger returns `added[]`, `status_changes[]` and `conflicts[]`, each with a transcript quote as evidence.
- **Review screen:** accept or reject each item. Accepted items go to `<project>/ledger-proposals-YYYY-MM-DD.md` (or `.csv`). **Never edit the ledger file itself in v1.**

---

## 8. Services and models

| Role | Default | Notes |
|---|---|---|
| Speech-to-text | Deepgram streaming (`nova-3`, diarize, interim results) | If the company prefers Microsoft, **Azure AI Speech** real-time transcription with diarization is the natural swap. Keep STT behind an interface. |
| Gate (every sentence) | `claude-haiku-5-5`, effort `low`, structured output | Needs the ledger *index*, not full texts |
| Notes, guide, Ask, conflicts | `claude-opus-5-5` (streaming, `fallbacks: "default"` with beta `server-side-fallback-2026-07-01`, optional `speed: "fast"`) | `claude-sonnet-5-5` if latency or cost matters more than depth |
| Post-meeting extraction | `claude-opus-5-5`, structured output | Not latency-sensitive |

**Anthropic SDK:** `@anthropic-ai/sdk` 1.16.0 was used in the prototype.

**API details that differ from older code** (and from most examples online):
- **Thinking:** on Opus 5.5 thinking is always on, so control depth with `output_config: { effort }`. Its default effort is `medium`.
- **Tool choice:** forced `tool_choice` of `any` or `tool` returns a 400. Use structured outputs via `output_config.format`.
- **Sampling parameters:** no `temperature`, `top_p` or `top_k`.
- **Authentication:** the SDK sends `Authorization: Bearer <key>`, not `x-api-key`. Mocks must accept it.
- **Company cloud:** if the company uses Bedrock, Vertex or Foundry, use that platform's client class (`AnthropicBedrockMantle`, `AnthropicVertex`, `AnthropicFoundry`) and check which features (fallbacks, fast mode) that platform supports.

---

## 9. Latency and cost (estimates, not measured)

**Latency:**
- **Recall card**, sentence ended → card shown: transcription finalises (~0.5–1.5 s) + Haiku gate with index (~0.5–1.5 s), so **~1–3 s**. There's no Opus call in the path.
- **Opus notes:** ~3–7 s at normal speed. Fast mode trims the writing part.
- **Measuring:** the prototype's ⏱ readout measures this. Keep it and log it.

**Cost per hour**, with a cached ledger of ~30k tokens:

| Part | Estimate |
|---|---|
| Transcription | ~$0.40–0.60 |
| Haiku gate (larger index → a bit more than the prototype) | ~$0.20–0.60 |
| Opus notes, Ask and guide (ledger read from cache) | ~$1–3 |
| **Total** | **≈ $2–4 per meeting hour** |

Verify against current pricing.

---

## 10. Security, privacy, compliance (read before building)

1. **Company policy.** Meeting audio and ledger content go to third parties: Anthropic, and Deepgram or Azure. Confirm this is allowed, and preferably use the company's approved Claude access (enterprise API, Bedrock, Vertex or Foundry) and approved speech service.
2. **Consent.** Announce transcription in meetings. Some jurisdictions and companies require it.
3. **Keys:** stored in environment variables or Windows Credential Manager on the server, never in the page. Deepgram gets a **short-lived token** minted by the server.
4. **Server exposure:** bind to `127.0.0.1` only. No wildcard CORS. Require a random per-launch token for the browser to call `/api/*`, so other local pages can't use it.
5. **Ledger access:** read-only. Paths are allow-listed to the configured folders, with no path traversal (`..`). Write-back only to `ledger-proposals-*` files, after explicit approval, with a backup.
6. **Retention:** decide where transcripts and exports are stored, and for how long. Default: a local folder the user chooses, nothing in the cloud beyond the API calls themselves.
7. **Prompt-injection hygiene:** ledger text and transcript are **data**. Wrap them in clear delimiters and tell the model not to follow instructions found inside them.

---

## 11. Pitfalls already hit in the prototype (save yourself the time)

| Pitfall | Fix used |
|---|---|
| SDK 1.x authenticates with `Authorization: Bearer`, and a mock checking `x-api-key` rejected every call. | Accept both in mocks. |
| AudioWorklet loaded from a Blob URL fails when the page is opened from `file://`. | Try a Blob URL, then a `data:` URL, then fall back to ScriptProcessorNode. *(Served from localhost in the new design, so less relevant.)* |
| A bad Deepgram key fails the **HTTP handshake**; the browser only sees close code 1006 and would retry forever. | If the first connection never opened, treat it as a configuration error and stop. |
| Deepgram timestamps are relative to each WebSocket connection. | Record the sample count at connect time and convert. |
| Model replies "PASS" when it has nothing to say. | Buffer the first ~5 characters before showing a card, so PASS never flashes on screen. |
| Prompt cache never hits on a growing transcript. | Fixed-size chunks with a breakpoint on the last full chunk. Never edit old chunks. |
| Fast mode can be refused (its own rate limit). | Retry once at standard speed, tell the user once, and price by `usage.speed`. |
| Android/phone: mic stops when the screen locks. | Wake Lock (less relevant on a PC). |
| Gemini audio tone model names change. | Make model names configurable. Tone analysis is optional anyway. |
| Latency is easy to argue about and hard to know. | The ⏱ readout per note (stage breakdown) plus a session average. |

---

## 12. Milestones (each ends with a demo and passing tests)

| # | Milestone | Acceptance criteria |
|---|---|---|
| M0 | **Discovery:** inspect the real ledger, confirm policy/services, agree on the entry schema | A written mapping (ledger format → schema), with 10 real entries parsed by hand. The user signs off. |
| M1 | **Local server + port of the prototype:** serve UI on localhost, keys server-side, Claude proxy, Deepgram token | The prototype's features work unchanged from `start-copilot.cmd`, and no key appears in the browser (check DevTools/storage). Existing tests are adapted and pass. |
| M2 | **Ledger ingestion:** parsers, schema, watch/reload, project picker, ledger viewer panel | Parses the sample ledger (`handoff/sample-ledger/`) and the real one. Unit tests per parser. Editing a file updates the UI within 5 s. |
| M3 | **Recall cards + Ask with citations** | Using a scripted mock meeting that mentions ledger topics: correct entries shown verbatim, median ≤ 3 s after the sentence (measured with ⏱ against mocks with realistic delays). A conflict scenario shows a conflict card. Ask cites IDs and says "not in the ledger" when it isn't there. |
| M4 | **Guide:** pre-meeting brief + live checklist + nudges | The brief lists due/overdue actions, pending decisions and top risks correctly for the sample ledger. Items tick when discussed in a scripted meeting. |
| M5 | **Post-meeting proposals** (stretch) | Proposals with transcript evidence. Accept/reject UI. Only a `ledger-proposals-*` file is written, and the original ledger's hash is unchanged. |
| M6 | **Teams/Zoom system audio** (if needed) | A call's remote voices are transcribed alongside the mic. |

---

## 13. Testing approach

- **Keep the prototype's method:** mock Deepgram (WebSocket), Anthropic (JSON + SSE) and the ledger folder. Run Playwright with a fake microphone (`--use-file-for-fake-audio-capture`). No real keys in CI.
- **Add:** parser unit tests per format, including messy real-world cases (merged cells, blank rows, renamed columns).
- **Retrieval tests:** a scripted meeting plus an expected-IDs table, measuring recall precision and hit rate on the gate prompt. Run that one against the **real** model occasionally; it costs cents.
- **Security tests:** `/api/*` without the launch token → 401. A path-traversal attempt → 400. The ledger file hash is unchanged after a full session.

---

## 14. Open questions for the user (ask at M0)

1. What does the ledger look like (files, formats, one per project?), and where does it live: local, OneDrive or SharePoint?
2. Does each entry have stable IDs? Who else edits it, and how often?
3. Which meetings: in-room, Teams/Zoom on the PC, or both?
4. Which Claude access is approved at work (direct API, Bedrock, Vertex, Foundry)? Which speech-to-text is approved?
5. Should post-meeting proposals go in a separate file (default), or straight into the ledger after approval?
6. Is there a calendar or agenda source to read, or will the user paste the agenda?
