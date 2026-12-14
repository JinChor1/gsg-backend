---
name: record-decision
description: Record an architecture/tooling/package decision in docs/DECISIONS.md as a numbered ADR entry. Use whenever a library is added or removed, a convention changes, or a non-obvious trade-off is made.
---

# Record a decision

Append to `docs/DECISIONS.md` (next number, newest at the bottom):

```md
## ADR-NNN: <short title>

- **Date:** YYYY-MM-DD
- **Status:** Accepted | Superseded by ADR-XXX
- **Context:** what problem/constraint forced a choice (mention performance/UX impact)
- **Decision:** what we chose
- **Alternatives:** what else was considered and why not
- **Consequences:** costs, performance impact, follow-ups
```

If it changes setup steps, update `docs/SETUP.md`; if it affects the run instructions or assumptions, update `README.md`.
