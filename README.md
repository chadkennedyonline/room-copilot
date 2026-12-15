# Room Copilot

Live AI commentary for in-person conversations. Put a laptop or phone on the table and press **Start**. The page transcribes the room, and Claude streams short notes to your screen: follow-up questions, links to earlier points, contradictions, commitments, and tone. Nobody else sees them.

The app is **one file, `room-copilot.html`**. It needs no install and no server.

---

## Quick start (laptop)

1. **Get API keys:**
   - **Anthropic**: <https://platform.claude.com> → API keys. Set a monthly spend limit.
   - **Deepgram**: <https://console.deepgram.com>. New accounts get free credit.
   - *(Optional)* **Gemini**: <https://aistudio.google.com>. Only needed for audio tone analysis.
2. Open `room-copilot.html` in **Chrome** or **Edge** (double-clicking the file works).
3. Settings (⚙) opens on first run. Paste the keys, pick what you want from the AI, and add any instructions.
4. **Try the demo first:** ⚙ → *Advanced* → **Run demo conversation**. It plays a scripted meeting through the real Claude pipeline and needs only the Anthropic key. This checks the Claude side on its own.
5. Press **● Start** and allow the microphone.

## Using it on an Android phone

It works in **Chrome for Android**, but opening the file from your Downloads folder is unreliable: microphone access and saved settings may not work from there. Instead, put it at an HTTPS address:

- **Netlify Drop** (easiest): go to <https://app.netlify.com/drop>, drag in a folder containing only `room-copilot.html` renamed to `index.html`, and open the URL it gives you.
- **GitHub Pages**: put `index.html` in a repository and enable Pages.

Then in Chrome, use ⋮ → **Add to Home screen**, so it opens like an app.

The page has no keys in it. Each device enters its own keys, which stay in that browser only.

On the phone:

- **Keep the page open and in front.** Android stops the microphone if you switch apps or the screen locks. The page keeps the screen awake while listening.
- **Microphone:** the phone's own mic is fine for 2–3 people. For a bigger table, a USB-C conference speakerphone (Jabra Speak, Anker PowerConf) makes a big difference.

## Do my keys and settings survive closing the page?

**Yes.** Keys, instructions and settings are saved in the browser's storage for that page's address. The current conversation (transcript, notes and ledger) is saved too, so an accidental reload doesn't lose a meeting. **New session** (⚙ → Session) clears it.

They are lost if you clear Chrome's site data, or if you open the page from a different address. A different file path or a different website counts as a different address.

The keys are **not encrypted**: anyone using your browser could read them. Use spending limits, and don't send someone a copy of the page with your keys saved in it.

---

## Screen layout

| Area | What it does |
|---|---|
| **Feed** (main screen) | AI notes, newest first, colour-coded by type (question, connection, challenge, gap, commitment, tone, fact, insight). ☆ pins a note to the top, ✕ dismisses it, ⧉ copies it. The AI is told which notes you pinned ("more like this") and dismissed ("less like this"). |
| **Ask bar** (bottom) | Type a question ("what's still undecided?") or tap **Ask** with the box empty to get the AI's best note right now. On a laptop, the **A** key does the same. |
| **☰ Transcript** | Live transcript with speaker names, tone cues, and the AI's running **notes ledger**. |
| **⚙ Settings** | Presets, your instructions, how often it speaks, background, speaker names, tone options, keys, cost so far, export. |
| **⏱ on each note** | Seconds from the sentence that prompted it to the note appearing. Tap it for the breakdown. ⚡ = written in fast mode. |
| **Header** | Status, conversation clock, **estimated spend so far**, and "✎ thinking…" while Claude is working. |

### Settings that shape the commentary

- **Presets** (tap any combination): Follow-up questions, Connections & contradictions, Commitments & open items, Devil's advocate, Gaps & blind spots, Tone & dynamics, Fact check, Coach me, Answer questions heard, Bible commentary, Sermon notes.
- **Your instructions & constraints:** free text. It takes priority over the presets.
- **How often should it speak:** five levels, from "only when important" (at most one automatic note every 3 minutes) to "chatty" (every 8 seconds at most). This changes both how picky the AI is and a minimum gap between notes. Ask ignores the gap.
- **Max words per note** (default 40).
- **Connection pass:** every N minutes (default 4), a separate check looks across the *whole* conversation for links. Set it to 0 to turn it off.
- **Background:** agenda, goals, who's who. Sent with every note.
- **Speaker names:** Deepgram labels voices Speaker 1, 2, 3… Once you know who's who, enter `1=Alex, 2=Priya`.

Changes apply to the next note, so you can steer the AI mid-conversation.

### Speed: ⏱ timing readout and fast mode

- **⏱ on every note** shows how long you waited for it. Tap or hover the ⏱ for a breakdown by stage. The number means:
  - **Automatic notes:** seconds from the end of the sentence that prompted the note until the note started appearing. The breakdown splits this into:
    - transcription,
    - time waiting in the queue,
    - the Haiku "should I comment?" check,
    - Opus starting to write.
  - **Ask:** from your tap to the answer appearing.
  - **Connection pass:** from the request to the note appearing.

  Readouts over 8 s are shown in amber. ⚙ → Session shows the average, median and maximum delay for the session. Exported notes include each ⏱ too.
- **Fast mode** (⚙ → Speed) makes Opus write notes up to ~2.5× faster at 2× the price for those notes, roughly +$1–3 per hour. ⚡ marks notes written in fast mode.
  - It applies only to the note-writing model, and only to models that support it: Opus 5.5, and Fable/Mythos 5.2. The Haiku check is already fast.
  - Fast mode has its own, smaller rate limit. If it's busy or unavailable, the page retries that note at normal speed and tells you once.
  - The cost meter prices fast-mode notes at the higher rate.

Expect roughly 3–7 s from the end of a sentence to a note at normal speed. Use the ⏱ readouts from a real meeting to decide whether fast mode is worth it for you.

### Saved instruction sets

Save a setup once and reuse it for similar conversations, e.g. "Board meeting", "1:1 coaching", "Sales call". It's at the top of ⚙.

- **Save:** set things up the way you want, type a name under *Save current settings as*, and press **Save**. A set includes:
  - presets,
  - your instructions,
  - frequency,
  - max words,
  - connection pass interval,
  - background,
  - speaker names,
  - tone options.

  It **never includes API keys**, models or endpoints.
- **Load:** pick the set from the dropdown. Everything fills in and applies from the next note, even mid-conversation.
- **Update:** after loading a set, the status line shows *"with unsaved changes"* once you edit anything. Press **Save** to update the set. Saving under a different existing name asks before replacing that set.
- **Switching sets** while the current one has unsaved changes asks before discarding them.
- **Delete** removes the loaded set. Your current settings stay as they are.
- **Export / Import:** downloads all sets as a small `.json` file, or loads one. Use this to move your sets from the laptop to the phone, or as a backup. Importing merges by name, and sets with the same name are replaced.

Saved sets live in the browser like your keys do: they survive reloads and **New session**, but are per device and per address. That's why Export/Import exists.

**Built-in set: "Sunday sermon".** The dropdown includes this set the first time the page opens. It turns on *Sermon notes* (main points in order, every Scripture reference, illustrations, application) and *Connections*. It speaks sparingly, runs the connection pass every 8 minutes, and turns tone analysis off. Its instructions tell Claude the sermon is a one-way talk: no coaching, no lines to say aloud, no arguing with the preacher, and now and then a discussion question for a men's group. You can edit it like any other set. If you delete it, it doesn't come back.

**Built-in set: "Tuesday men's group".** This set is for a small-group Bible study. It turns on *Answer questions heard* (when someone in the room asks a question, Claude answers it so you can pass it on), *Bible commentary* (background, Hebrew and Greek word meanings, cross-references, where interpretations differ) and *Connections*. It also turns on **Show verses**. It speaks fairly often, allows 60-word notes, and turns tone analysis off. Its instructions keep anything personal the men share out of the notes. It doesn't change your Bible version.

### Bible verses

With ⚙ → Bible → **Show verses** on, a verse card appears whenever someone cites a book, chapter and verse. Each card shows the reference, the version, and the text. Examples:

- "John 3:16"
- "Romans chapter eight, verse twenty-eight"
- "First Corinthians 13:4 through 7"
- "Jude 24"

A reference split across two lines is still found. Chapter-only references ("Psalm 23") are skipped, and so is a repeat of the same passage within 10 minutes. Ranges stop at 20 verses.

Pick the **Bible version** under ⚙ → Bible:

| Versions | Where the text comes from |
|---|---|
| BSB, KJV, WEB, ASV | bible-api.com: free, no key, no Claude cost. Limit 15 lookups per 30 seconds. |
| ESV | api.esv.org, with your own free key (⚙ → API keys → ESV API key; create one at api.esv.org). Free for non-commercial use. |
| NIV, NKJV, NLT, CSB, NASB | No free service offers these, so Claude writes the passage from memory. The card says so; check the wording. Each lookup is one small Claude request. Without an ESV key, ESV works this way too. |

Claude is also told your version, so it uses it when it quotes Scripture in its own notes. It sees the verse cards and won't repeat them.

---

## How it works

```
 microphone ──► AudioWorklet (16 kHz PCM) ──► Deepgram (streaming WebSocket)
                     │ ring buffer (3 min)              │ words + speaker labels
                     ▼                                   ▼
             loudness / clips ─────────► transcript lines + tone cues ──► optional Gemini tone tags
                                                         │
                       after every line                  ▼
   ┌─────────── GATE: Claude Haiku 5.5 — "is a note worthwhile now?" (JSON) ───────────┐
   │ yes                                                                                │ no → wait
   ▼                                                                                    
 COMMENT: Claude Opus 5.5, streamed onto a card (may still reply PASS → nothing shown)
 LEDGER:  Haiku keeps a running summary (topics, claims, decisions, commitments, tensions)
 CONNECTION PASS: Opus every N min looks across the whole conversation for links
```

- **Streaming:** transcription arrives within a fraction of a second. A note starts appearing about 1–3 seconds after the sentence that triggered it, word by word.
- **Tying ideas together:** each note request includes the **entire transcript**, the **ledger** and the AI's **earlier notes**. An hour of talk is only about 15k tokens. The connection pass is dedicated to finding links across the conversation.
- **Cost control:**
  - The transcript is sent in fixed 25-line chunks, with a prompt-cache breakpoint on the last full chunk. Earlier chunks are then re-read from Claude's cache at a fraction of the normal price.
  - The cheap gate filters out most moments, so Opus only runs when a note is likely.
  - A refusal fallback is enabled (`fallbacks: "default"`): if a safety filter declines a request, the API reruns it on a fallback model instead of failing.

### Tone

- **Free cues**, measured locally from the audio, shown in pink in the transcript and passed to Claude as hints:
  - long silence before speaking,
  - cutting in,
  - faster or slower than that speaker's norm,
  - louder or quieter than usual,
  - filler words ("um", "uh").
- **Audio tone analysis** (optional, ⚙ → Tone): each sentence of 1.2 s or longer is sent to a Gemini audio model, which returns a short description and a sarcasm likelihood, e.g. `tone: dry, flat; sarcasm likely (0.7)`.
  - Default model: `gemini-2.5-flash`. **Check that this model name is still current** and change it under ⚙ → Advanced if not.
  - If Gemini rejects the key or model, the feature turns itself off and tells you.

Claude is told to treat all tone signals as hints and to say how confident it is. Sarcasm detection is unreliable even from audio.

### Estimated cost per hour

| Comment rate | Estimate |
|---|---|
| Sparing | ~$1–2 / hour |
| Balanced | ~$2–4 / hour |
| Chatty | ~$3–6 / hour |

Fast mode adds roughly $1–3 per hour. Gemini tone analysis adds roughly $0.50–2 per hour. That figure is unverified.

These include Deepgram at about $0.40–0.60 per hour. The header shows a live estimate for the current session, and ⚙ → Session breaks it down by model. The prices used for the estimate are in the `PRICES` table in the source; check current pricing.

---

## Privacy

Audio goes to **Deepgram**. Transcript text goes to **Anthropic**. If tone analysis is on, short audio clips go to **Google (Gemini)**. Nothing goes anywhere else, and there is no server of ours in between. **Tell the people in the room that you're transcribing.** In many places that's legally required.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Deepgram refused the connection" | Check the Deepgram key. Under ⚙ → Advanced, check the model (`nova-3`) and language (`en`). |
| "Anthropic rejected the API key" | Re-paste the key. Check the Console account has credit. |
| "Model not found" | Check the model names under ⚙ → Advanced. |
| Microphone permission denied | Click the lock/tune icon in the address bar → allow the microphone → reload. |
| Notes are too frequent or too rare | Move the frequency slider, and/or add instructions like "only flag risks". |
| Speaker labels swap | Common when people talk over each other. A good conference mic helps most. |
| Nothing at all on the phone | Open it from an `https://` address, not a downloaded file, and keep the screen on. |

---

## For developers

```
room-copilot/
├── room-copilot.html            ← THE APP (generated; this is the file you use)
├── src/room-copilot.src.html    ← editable source, heavily commented (code map at the top)
├── build/build.mjs              ← bundles @anthropic-ai/sdk and inlines it into the page
├── test/mock-servers.mjs        ← local fakes of Deepgram (WebSocket), Anthropic (JSON + SSE), Gemini
├── test/e2e.mjs                 ← end-to-end tests in headless Chromium with a fake microphone
└── test/screenshots/            ← written by the tests
```

```bash
npm install
npm run build            # src → room-copilot.html
npm i -D playwright && npx playwright install chromium   # first time only, for tests
npm test                 # 83 checks; needs ffmpeg for the fake-mic audio file
```

**What the tests cover (all passing).** The tests run the real page in Chromium with a fake microphone, against local mock services that follow each API's message formats:

- keys and settings persisting across reloads,
- microphone → 16 kHz PCM → Deepgram (auth, parameters, audio volume),
- splitting an utterance with two speakers into two lines,
- tone cues and Gemini WAV clips,
- the gate (Haiku, structured output),
- streamed Opus notes with the fallback beta, and `PASS` replies never showing as cards,
- Ask with a typed question, the ledger, and the connection pass,
- the prompt-cache layout, pin and dismiss,
- stop sending Deepgram's `CloseStream`, export, and session restore,
- Android phone layout (Pixel 7) with no sideways scrolling,
- clear errors for wrong keys,
- running from a `file://` path,
- the ⏱ timing readout (breakdown, ⚡ marker, session average, tap to show on phones),
- fast mode: `speed: "fast"` sent only on note requests, priced separately, and falling back to normal speed when refused,
- saved instruction sets: save, edit status, load (screen and what Claude receives), confirm before discarding edits, reload, export without keys, delete, import/merge, rejecting a bad file, surviving New session, the built-in "Sunday sermon" set (offered once, loads correctly, stays deleted).
- Bible verses: spoken-reference parsing (number words, "First", split lines, one-chapter books, chapter-only and names ignored), bible-api.com and ESV lookups with the right key and options, NIV written by Claude and marked, repeat and not-found handling, and the "Tuesday men's group" set and what Claude is told.

**Not yet tested:** the real Deepgram, Anthropic and Gemini services. That needs real keys; see the first-run checklist below.

### First-run checklist with real keys

1. Run the demo (⚙ → Advanced). Notes should appear within a few seconds, and ☰ → *Notes ledger* fills in after ~15 lines. This confirms the Anthropic key and models.
2. Press Start and talk for a minute. Lines should appear in ☰ with speaker labels. This confirms Deepgram.
3. Turn on audio tone analysis with a Gemini key, say something sarcastically, and look for a `tone:` tag on that line.
4. Check ⚙ → Session: the cost figures should roughly match your Anthropic and Deepgram dashboards.
