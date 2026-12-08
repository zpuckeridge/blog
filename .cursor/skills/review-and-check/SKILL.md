---
name: review-and-check
description: >-
  Alias for /rc. Read and follow the rc skill. There is no separate
  review-and-check workflow. Always fix all issues, then commit and push.
disable-model-invocation: true
---

# /review-and-check

This name is an alias for **rc**. The workflow lives only in the rc skill. Read that file and follow it end to end:

1. `skills/rc/SKILL.md` in this repository
2. `~/.cursor/skills/rc/SKILL.md` or `.cursor/skills/rc/SKILL.md` after install

**Default behaviour: always fix all issues, then commit and push. The user never needs to ask for this.**

Do not keep a second procedure in this file. If the rc skill file cannot be read, stop and say it is missing.
