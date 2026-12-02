# Handoff package: ledger-aware meeting copilot

Starting kit for building a Windows meeting copilot that combines live conversation with a project ledger. It builds on the Room Copilot prototype in this repository.

| File | What it is |
|---|---|
| `HANDOFF_PROMPT.md` | **Paste this into your work Claude** (Claude Code on the Windows PC), started from the unzipped `room-copilot/` folder. |
| `DESIGN.md` | The design brief: goals, architecture, ledger schema, retrieval, features, prompts' shape, services and models, latency and cost, security, pitfalls, milestones with acceptance criteria, testing, open questions. |
| `sample-ledger/` | Fictional ledger data (Markdown and RAID CSV) plus a scripted test meeting with the expected ledger IDs per line. |
| `../` (repo root) | The working prototype: app, source, build script, mocks, end-to-end tests, README. |

**Steps:**
1. Unzip on the work PC, or clone the repo.
2. Install Node 22 and Git if they aren't there.
3. Open Claude Code in the `room-copilot` folder.
4. Paste `HANDOFF_PROMPT.md`.

Before using real work data, confirm your company's AI and data policy allows sending meeting audio and ledger content to the chosen services (DESIGN.md §10).
