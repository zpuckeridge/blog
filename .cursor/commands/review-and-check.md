---
name: review-and-check
description: Alias for /rc. Follow the rc skill. There is no separate workflow.
disable-model-invocation: true
---

# /review-and-check

This command is an alias for **rc**. Read and follow the rc skill end to end:

1. `skills/rc/SKILL.md` in this repository
2. `~/.cursor/skills/rc/SKILL.md` or `.cursor/skills/rc/SKILL.md` after install

**Default behaviour: always fix all issues, then commit and push. The user never needs to ask for this.**

Use `$ARGUMENTS` for options (`no commit`, `no push`, `only:<stream>`, `full`) and extra instructions (diff scope, skip areas).

Do not keep a second procedure in this file. If the rc skill file cannot be read, stop and say it is missing.
