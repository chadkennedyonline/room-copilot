# Sample ledger (fictional)

Two made-up projects in two common formats, for building and testing ingestion
and retrieval before touching real project data. Nothing here is real.

- `Atlas/ledger.md`: Markdown with sections per entry type and explicit IDs.
- `Borealis/raid-log.csv`: a RAID-style spreadsheet export (one row per entry; mixed types, some blank cells).
- `mock-meeting-atlas.json`: a scripted Atlas meeting (speaker + text) with the ledger IDs each line *should* surface, and one deliberate conflict. Feed it to the mock Deepgram server, or straight into `addLine()` in demo mode, and score recall against `expect`.

Replace this with the real ledger's formats at milestone M0.
