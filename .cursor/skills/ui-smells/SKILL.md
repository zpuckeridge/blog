---
name: ui-smells
description: >-
  Use when designing, building or reviewing any UI, page, component or
  interface copy, to avoid LLM UI smells: unmotivated decoration, monospace
  eyebrows, context leakage, fake telemetry, purple gradients, card
  inception, emoji decoration and performative marketing copy. The repo's
  own design system always wins.
---

# ui-smells

> _"The worst thing you can have in cinema is an unmotivated camera move. If you're panning across a scene, you better be following something moving through it, and that thing must have importance to the story. Otherwise, it's just 'Look at me, I'm a director' bullshit. A dolly-zoom that doesn't convey vertigo is just a director showing off a trick."_

LLM-built interfaces are full of unmotivated camera moves: parallax for its own sake, glowing purple orbs, glass blur, pulsing dots and metadata eyebrows. This skill is how to avoid them.

## Rule zero: the repo's design system wins

Before anything else, look for the project's own design language: `DESIGN.md`, a tokens or theme file (`tailwind.config.*`, `globals.css` variables, `tokens.json`), a brand doc, or an existing component library. If one exists, follow it, and treat it as overriding every smell below. A deliberate brand is not a smell. Examples: Haddon's olive, cream, gold and Geist look, and Listwell's Vercel `DESIGN.md` and Geist look.

The smells, especially Smell 4 and Smell 8 and anything about palette or type, only apply where no design system exists, or where new work drifts from it.

## The motivated move

Visual flourish and layout exist to **orient the user, communicate state and reduce friction**. For every animation, gradient, border, badge and label, ask: _does this show a state change, set hierarchy, or point at the next action?_ If not, cut it.

## Why it happens (briefly)

Unconstrained models drift to the statistical average of generic Tailwind and Dribbble pages, and tend to favour things that look high-effort at a glance. They also leak their own prompt and implementation context into user-facing copy. That last one is the most actionable: watch for it in every string.

## The smells

### 1. Monospace eyebrows and tactical furniture

Tiny uppercase, tracked, monospace labels above every heading: `01 // CONFIGURATION MODULE`, `// SYSTEM STATUS: OPTIMAL`.
**Fix:** delete them. If the heading says what the section is, it needs no eyebrow. Monospace is for real code, terminal output, IDs and serial numbers.

### 2. Context leakage in copy

The UI explains its stack, its architecture, the brief or the prompt:

- _"Built with Hugo. Written from Neovim."_
- _"All files processed locally in your browser for privacy."_ (on an internal utility)
- _"One campus. One app."_ (the executive client brief, leaked)
- _"Real services, no mocks."_ (in code or test descriptions)
- _"Your upload is in the queue."_ / _"Not processed yet."_ (the server's state, not the person's)
- `[Save 3 contacts as known people]` (a database field, `relation: known`, turned into a label)

**Why:** the model can't separate the instructions it was given from what the user needs to read.
**Fix:** audit every string through the user's eyes. If the person using the tool doesn't care about the build tool or an architectural constraint, delete it.
**Exception:** say it when it is the selling point and the user cares. _"Files never leave your device"_ is right on a privacy tool, wrong on an internal utility.

### 3. Pulsing badges and fake telemetry

Pulsing neon green or blue radar dots beside labels with no reason to pulse. An `ACTIVE` badge on a student ID profile that's always active while logged in. A `VERIFIED` pill next to an internal system logo. `LIVE`, `SYNCED` or `SYSTEM READY` badges on static pages.
**Why:** the training data is packed with SaaS landing pages showing simulated dashboards.
**Fix:** badges are for exceptional state changes: `DISCONNECTED`, `ERROR`, `SYNCING (3 items left)`. If a state is normal and perpetual, show no badge. Never animate a badge unless it represents an in-flight background process. A steady (not pulsing) status dot is fine on genuinely live data.

### 4. Purple and aurora monoculture

An unprovoked `#6366f1` / `#8b5cf6` indigo or violet primary button, 135° diagonal gradients, and giant blurry gradient aurora blobs in the background.
**Why:** it's the most over-represented colour scheme in template libraries.
**Fix:** ground the palette with high-contrast neutrals and a single deliberate brand accent. Never use a gradient where a flat, confident solid colour works better.

### 5. Fingernail cards and card inception

Cards with a curved notch or a coloured pill tab sticking out of the top edge. Cards nested inside cards inside a `repeat(auto-fit, minmax(280px, 1fr))` grid.
**Why:** models struggle with whitespace and hierarchy, so they wrap everything in `border border-slate-200 rounded-xl p-4 shadow-sm`.
**Fix:** separate content with spacing, divider rules or typographic hierarchy. Make the primary workspace large and asymmetric, and keep secondary details compact. Use a card only for a discrete, movable or clickable object.

### 6. Emoji and icon over-decoration

Emoji prefixes on every heading, nav link and bullet: `🚀 Fast Performance`, `✨ Smart Workflows`, `💡 Pro Tip`.
**Why:** emoji are zero-dependency shorthand for icons.
**Fix:** no emoji in UI controls, headings or navigation. Where an icon is needed, use one consistent single-weight set (Lucide, Phosphor, Heroicons) and make sure it adds clarity, not just colour. Emoji that carry meaning are fine: flags in a country picker, reactions, user content.

### 7. Performative marketing copy

Every screen reads like an insecure startup landing page:

- Verbs: _Elevate, Supercharge, Unleash, Streamline, Empower, Unlock, Transform._
- Empty formulas: _"It's not just a dashboard — it's your command center."_
- A login screen with seven slogans: _"YOUR LANGUAGE SPACE — Thoughtful practice. Your pace. Your progress. Sign in to pick up where you left off."_
- A hint beside a button that repeats the button: `[Add a reference]` _"Add a reference to something whose value you know, then type its value."_
- A disabled button labelled with an instruction: `[Select items to import]`

**Why:** when the model doesn't know what a screen does, it fills the gap with polished-sounding optimism.
**Fix:** literal, plain copy.

- Bad: _"Supercharge your team's velocity with next-generation issue tracking."_ Good: _"Assign bugs, track progress, and ship updates."_
- Bad: _"Welcome back, Alex! ✨ Ready to unleash today's potential?"_ Good: _"Projects"_ or _"Open Tasks"_.
- Bad: `[Add a reference]` plus a sentence explaining it. Good: `[Add a known value]` and no sentence.
- A disabled button keeps its action label (`[Import]`); explain why it's disabled only if that isn't obvious.

### 8. The second-order "tasteful AI" trap

Overcorrecting into the indie-hacker look: oatmeal or cream paper backgrounds (`#FBF9F5`), editorial serifs (Fraunces, Playfair, Cormorant) with JetBrains Mono, terracotta, clay or sage accents, `//` on headings.
**Fix:** match the design to the medium and the domain. An inventory tracker should not look like an apothecary catalogue. This is only a smell when it's a default reached for without reason; an established brand that uses these choices is not.

## Do this instead

- **One accent colour**, chosen on purpose, on a neutral base.
- **A clear type scale** (a few sizes and weights, used consistently) to set hierarchy.
- **Spacing and dividers** to group content, not a border on everything.
- **Real states:** empty, loading, error and success for every view that fetches or changes data. Empty states say what to do next.
- **Visible focus states** on every interactive element, and full keyboard reach.
- **Accessible contrast:** WCAG AA at minimum (4.5:1 body text, 3:1 large text and UI controls).
- **Motion only for meaning:** transitions that show where something came from or went. Respect `prefers-reduced-motion`.

## Procedure

When building:

1. **Read the design system first** (rule zero). Note the tokens, type scale, components and voice you must use.
2. **Build the screen** with those, reaching for the "Do this instead" defaults where the system is silent.
3. **Audit** every visible string and every decoration against the checklist below. Read the copy aloud as the user would.
4. **Fix each red flag** before calling the work done. Don't report "done" with known smells left in.

When reviewing a PR, screen or screenshot:

- List each finding as: **location** (file and line, or screen and element), **smell** (number and name), **why** it is unmotivated here, and the **concrete fix** (the replacement copy or the change).
- Group by severity: _must fix_ (leakage, fake states, accessibility, design-system drift) then _should fix_ (decoration and copy).
- Skip anything the repo's design system deliberately calls for, and say so if it looks like a smell but isn't.
- If nothing is wrong, say so in one line.

## Checklist

| Check             | Pass condition                                                              | Red flag                                                                                                |
| :---------------- | :-------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| **Design system** | Uses the repo's tokens, type and components.                                | New colours, fonts or one-off components that bypass the system.                                        |
| **Motivation**    | Every animation, gradient and border communicates state or hierarchy.       | "It looked too plain without it."                                                                       |
| **Eyebrows**      | Monospace and numbering only for real code, terminal output or IDs.         | `01 // OVERVIEW - ACTIVE` above an H2.                                                                  |
| **Telemetry**     | Badges only for exceptional states; animation only for in-flight processes. | Pulsing green dots on static things; `VERIFIED` on internal apps; `ACTIVE` on an always-active profile. |
| **Leakage**       | Copy is about the user's task, not the stack or the prompt.                 | "Processed client-side in browser" where nobody asked; "Built with React".                              |
| **Copy voice**    | Plain, functional nouns and verbs.                                          | Elevate, unleash, supercharge, seamless, intuitive, empower.                                            |
| **Containers**    | Whitespace and type contrast structure the layout.                          | A dozen identical rounded bordered cards; cards in cards.                                               |
| **Iconography**   | One consistent icon set, each icon with a job.                              | Emoji on headers, buttons and nav.                                                                      |
| **States**        | Empty, loading, error and focus states exist and are designed.              | Blank screens, spinners forever, invisible focus.                                                       |
| **Contrast**      | WCAG AA or better.                                                          | Grey-on-grey text, low-contrast placeholder labels.                                                     |

## Summary rule

> **If a design choice only exists to announce that the creator knew how to make it, delete it.**
>
> Build tools that get out of the way. Make every pixel motivated.
