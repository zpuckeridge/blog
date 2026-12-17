---
name: rc
description: >-
  Kick off Bugbot and security review (Grok 4.7 High Fast), UI Smells (when UI changed) and project checks together, fix as findings arrive (mechanical fixes in the parent; up to 8 disjoint-file Composer 2.5 Fast subagents), reuse a cached baseline, then one verification pass (skipped when the tree is unchanged, otherwise scoped to the fix diff), pre-commit safety, then commit and push. Always fix, commit and push; the user never needs to ask. /review-and-check is an alias for this.
disable-model-invocation: true
---

# rc (review + check)

**Default behaviour: always fix all issues, then commit and push. The user never needs to ask for this.**

Read and follow the **rc** skill end to end. That file is the only copy of the workflow:

1. `skills/rc/SKILL.md` in this repository
2. `~/.cursor/skills/rc/SKILL.md` or `.cursor/skills/rc/SKILL.md` after `bunx skills add zpuckeridge/ai`

Use `$ARGUMENTS` for options (`no commit`, `no push`, `only:<stream>`, `full`) and extra instructions (diff scope, skip areas).

If the skill file cannot be read, stop and say it is missing. Do not reconstruct the workflow from memory.
