# Handoff prompt

Paste everything below the line into Claude Code on your work PC. Start it from the folder where you unzipped this package, so `room-copilot/` is the current directory.

---

I want to build a **ledger-aware meeting copilot** that runs on my Windows PC. It listens to my meetings and uses my project ledger (files of facts, decisions, actions, risks and issues per project) to:
- **(a) guide me through meetings:** a pre-meeting brief, and a live checklist with nudges about open actions, pending decisions and risks that haven't come up;
- **(b) quickly bring me relevant facts, decisions, actions and references from the ledger** as the conversation touches them, verbatim with IDs and sources, flag when something said contradicts the ledger, and answer my questions with citations.

This folder is a handoff package from a personal prototype I built with Claude:

- `room-copilot/`: a working, tested single-page app ("Room Copilot"). It does live transcription (Deepgram), a Haiku "should I comment?" gate, streamed Opus notes, a running summary, Ask, tone cues, saved instruction sets, a per-note ⏱ timing readout, fast mode, plus mock services and Playwright end-to-end tests (83 checks). The source is `src/room-copilot.src.html`, with a code map at the top. `npm run build` inlines the Anthropic SDK into `room-copilot.html`. `README.md` explains features and tests.
- `handoff/DESIGN.md`: **the design brief for what you're building. Read it fully first.** It covers the architecture (a local Node server on 127.0.0.1 holding keys and reading the ledger, plus the browser UI reused from the prototype), ledger schema, retrieval strategy (whole ledger in a cached prompt, plus a compact index for the fast gate), recall cards, guide, Ask with citations, post-meeting proposals, security, pitfalls already hit, milestones M0–M6 with acceptance criteria, and testing.
- `handoff/sample-ledger/`: a **fictional** ledger in two formats (Markdown, RAID CSV), plus a scripted test meeting with the ledger IDs each line should surface and one deliberate conflict.

**How I want you to work:**
1. Read `handoff/DESIGN.md`, then skim `room-copilot/README.md` and the code map in `room-copilot/src/room-copilot.src.html`. Don't rewrite working parts of the prototype; reuse and extend them.
2. **Start with milestone M0 and stop for me.**
   - Ask me the open questions in DESIGN.md §14.
   - Ask me to point you at my real ledger folder. **Treat it as read-only**: never modify, move or delete anything there.
   - Inspect the formats and propose the mapping to the entry schema, with a few real entries parsed as examples.
   - Also check with me which Claude access and speech-to-text service are approved here (direct Anthropic API, or Bedrock/Vertex/Foundry; Deepgram or Azure Speech), and adapt the design if needed.
3. Then build milestone by milestone (M1 → M4; M5–M6 only if I ask). Each milestone must meet its acceptance criteria in DESIGN.md, with tests passing against mocks. Show me a short demo or summary and wait for my OK before the next one.
4. **Security is not optional:**
   - API keys live only on the local server (environment variables or Windows Credential Manager), never in the page or browser storage.
   - The server binds to 127.0.0.1 with a per-launch token.
   - Ledger paths are allow-listed.
   - Write-back only goes to a separate proposals file, after my explicit approval.
   - Ledger text and transcripts are treated as data, never as instructions.
5. **Use current Claude API conventions**, which differ from many older examples:
   - Models: `claude-opus-5-5` for notes and answers, `claude-haiku-5-5` for the per-sentence gate.
   - Thinking and depth: `output_config.effort` instead of thinking budgets.
   - JSON: structured outputs (`output_config.format`) instead of forced tool choice.
   - Refusals: server-side `fallbacks: "default"` with beta `server-side-fallback-2026-07-01` on Opus.
   - Optional `speed: "fast"`.
   - The SDK authenticates with `Authorization: Bearer`.

   If you have a Claude API skill or docs available, check against them.
6. Keep the prototype's habits: thorough comments, a code map, a README, a ⏱ latency readout, a cost estimate, and end-to-end tests with mocks (no real keys in tests). Run the real-model retrieval check (DESIGN.md §13) only with my OK, since it costs money.

Windows specifics: create a `start-copilot.cmd` that launches the server and opens the browser. Note any corporate restrictions you hit (proxy, blocked hosts, PowerShell execution policy, endpoint security around microphone or screen-audio capture) and tell me rather than working around them.

When you're ready, begin with step 1 and come back to me with the M0 questions.
