# Speed benchmark

**One of nine targets met.** Changing values used 356 tool tokens across ten tasks, compared with 3,719 for DialKit 2.2.1 and 2.3.0. That clears the 10× target for change tokens. The other eight measurements fall short. These are scripted, offline agent workflows. End-to-end model latency and billed tokens remain unmeasured.

## Reproduce the results

After `npm ci`, run `npm run benchmark:speed`. It builds the package and runs all 30 tasks against Dialstudio and both published releases. The benchmark needs no model, credentials, network or browser. To inspect requests, responses, individual process timings and verified panels, run `npm run --silent benchmark:speed -- --json`. After a build, `node scripts/benchmark-speed.mjs --runs 1 --json` reproduces the quick check in `npm test`.

## Results on 2026-12-13

Node v24.21.0 on darwin arm64 (Apple M2 Pro) · three runs per task · `o200k_base`

Each triple gives **calls / tokens / milliseconds**. Each ratio divides the upstream total by the Dialstudio total. Above 1× favors Dialstudio. [Issue #31](https://github.com/Zby9999/DialStudio/issues/31) sets the target at 10× for each metric against 2.2.1.

| Category | Version | Dialstudio | Upstream | Ratios | Below 10× |
| --- | --- | ---: | ---: | ---: | --- |
| add | 2.2.1 | 40 / 5655 / 1446.548 | 20 / 4218 / 554.070 | 0.5× / 0.7459× / 0.383× | calls, tokens, ms |
| add | 2.3.0 | 40 / 5655 / 1446.548 | 20 / 4218 / 547.558 | 0.5× / 0.7459× / 0.3785× | calls, tokens, ms |
| change | 2.2.1 | 11 / 356 / 347.645 | 20 / 3719 / 552.425 | 1.818× / 10.45× / 1.589× | calls, ms |
| change | 2.3.0 | 11 / 356 / 347.645 | 20 / 3719 / 551.685 | 1.818× / 10.45× / 1.587× | calls, ms |
| organize | 2.2.1 | 10 / 351 / 313.422 | 16 / 3028 / 443.280 | 1.6× / 8.627× / 1.414× | calls, tokens, ms |
| organize | 2.3.0 | 10 / 351 / 313.422 | 16 / 3028 / 440.555 | 1.6× / 8.627× / 1.406× | calls, tokens, ms |

## Where the gaps come from

- **Calls.** With one read and one multi-edit upstream, a one-command change can reach at most 2×. One of the ten changes also needs a Chinese label lookup. Four of the ten organization tasks need only an exact replacement upstream. Adds take four Dialstudio calls because the Skill requires a preflight list and the component needs a binding after `add`. Upstream puts both edits in the same request.
- **Tokens.** Adds include a Subject listing, a command response and a component read. The short `list 圆角` reply keeps changes under 10% of upstream's token count. Organizing takes 351 tokens, 48 above the largest whole-token budget that would reach 10×. The short upstream renames and collapse need no file reads. File size, label length and how much source the agent already knows affect these results.
- **Time.** Starting Node for each command limits gains on small inputs. Deferring the source parser and server code until needed reduced the measured totals for adding from 1,963 to 1,447 ms, changing from 702 to 348 ms and organizing from 645 to 313 ms on this machine. A second full run gave 1,459, 349 and 316 ms respectively. All 90 traces, call counts, token counts and upstream panel results agreed across the two final runs.

## Persistence and separate checks

All ten changes persisted to disk with **zero additional agent calls**. Defaults and source stayed unchanged. Explicit [Save](../GLOSSARY.md) is a different operation. `dialstudio save hero` took one call and changed the source default from 56 to 64 while keeping the current value at 64.

The runner also checks that a locked pair updates the left value when the right one changes, an archived Subject stays archived after a change, and an out-of-range request leaves the project untouched. These checks and explicit Save lack matched offline workflows across both releases and contribute no ratios.

## How the comparison works

1. Each [task](../scripts/lib/speed-tasks.mjs) starts with a fresh copy of a synthetic [Skill fixture](../eval/skill/fixtures). Both workflows know the target file and requested edit. One task identifies the control by Subject and Chinese label alone. It changes CTA's 圆角 and leaves Card's 圆角 alone. All pages stay offline, including the plain JavaScript scene.
2. Dialstudio runs the built CLI. Adds use `list` and `add`, then read the component and bind the new control. Changes use `set`. Organizing uses one command per request. The checker reopens the files, checks source declarations, defaults and unrelated Subjects and preserves hints and archive state.
3. The [upstream adapter](../scripts/lib/speed-upstream.mjs) translates Sections to nested groups, Chinese labels to keys and component reads to nested paths. Both releases start with the same effective values in source and empty browser state. Editing a value upstream changes a default. Only the value on a fresh load is comparable. The benchmark excludes prior browser overrides, reset behavior and picker interaction. The color cases include a CSS variable reference.
4. Upstream reads the target file when it needs an existing value, group members or an insertion point. It issues one edit covering the declaration and all affected reads. Four exact organization edits skip the read. The verifier compares source and runs the before and after declarations through each pinned release's `dialkit/store` in a separate JavaScript realm. It checks values, types, ranges, grouping, order and collapsed state. The lockfile pins both artifacts and their integrity hashes.
5. Every CLI call, [file read or multi-edit](../scripts/lib/speed-file-tool.mjs) starts a fresh Node process. Tokens sum the separate `js-tiktoken` counts for the compact JSON request and raw text response of every call. Time runs from the start of each recipe through its last response, including process startup and local recipe logic. Setup, builds, tokenization, verification, rendering, transport and model inference are outside the timer. Both releases use identical edit recipes. Their elapsed differences reflect timing variation and cannot establish which store is faster.
6. Traces must agree across the three runs of each task. Each category sums calls, tokens and per-task median milliseconds. A wrong outcome fails the command. Performance gaps appear in the report.

## Per-task measurements

Each cell gives calls / tokens / milliseconds.

| Task | Fixture | Dialstudio | DialKit 2.2.1 | DialKit 2.3.0 |
| --- | --- | ---: | ---: | ---: |
| add / title-spacing | landing | 4 / 482 / 146.913 | 2 / 335 / 55.121 | 2 / 335 / 54.910 |
| add / title-text | landing | 4 / 469 / 146.389 | 2 / 335 / 55.062 | 2 / 335 / 56.210 |
| add / card-padding | landing | 4 / 595 / 147.074 | 2 / 428 / 55.362 | 2 / 428 / 52.280 |
| add / card-opacity | landing | 4 / 603 / 144.868 | 2 / 431 / 57.548 | 2 / 431 / 56.269 |
| add / cta-ink | landing | 4 / 352 / 149.524 | 2 / 259 / 54.858 | 2 / 259 / 56.951 |
| add / cta-disable | landing | 4 / 330 / 146.383 | 2 / 236 / 56.475 | 2 / 236 / 55.683 |
| add / glow-opacity | landing | 4 / 520 / 144.045 | 2 / 399 / 56.068 | 2 / 399 / 54.767 |
| add / panel-margin | dense | 4 / 1080 / 141.735 | 2 / 724 / 53.763 | 2 / 724 / 53.842 |
| add / particle-color | scene | 4 / 625 / 140.385 | 2 / 533 / 55.331 | 2 / 533 / 54.065 |
| add / camera-rotation | scene | 4 / 599 / 139.232 | 2 / 538 / 54.482 | 2 / 538 / 52.580 |
| change / card-width | landing | 1 / 24 / 32.093 | 2 / 373 / 55.580 | 2 / 373 / 53.473 |
| change / cta-radius | landing | 2 / 102 / 62.510 | 2 / 192 / 54.428 | 2 / 192 / 57.100 |
| change / card-tint | landing | 1 / 36 / 30.910 | 2 / 382 / 53.203 | 2 / 382 / 54.582 |
| change / cta-token | landing | 1 / 32 / 31.276 | 2 / 186 / 54.543 | 2 / 186 / 54.884 |
| change / hero-subtitle | landing | 1 / 35 / 30.806 | 2 / 294 / 54.916 | 2 / 294 / 53.066 |
| change / hide-avatar | messy | 1 / 24 / 31.221 | 2 / 388 / 55.434 | 2 / 388 / 53.938 |
| change / banner-height | messy | 1 / 24 / 31.085 | 2 / 276 / 54.168 | 2 / 276 / 56.102 |
| change / shadow-spread | dense | 1 / 27 / 31.216 | 2 / 668 / 54.599 | 2 / 668 / 54.232 |
| change / particle-count | scene | 1 / 24 / 33.627 | 2 / 478 / 58.915 | 2 / 478 / 55.726 |
| change / camera-zoom | scene | 1 / 28 / 32.902 | 2 / 482 / 56.638 | 2 / 482 / 58.583 |
| organize / rename-section | messy | 1 / 33 / 31.537 | 1 / 28 / 27.589 | 1 / 28 / 27.805 |
| organize / shorten-label | messy | 1 / 31 / 30.907 | 1 / 33 / 26.177 | 1 / 33 / 26.942 |
| organize / particle-radius | scene | 1 / 27 / 31.200 | 1 / 27 / 27.065 | 1 / 27 / 27.475 |
| organize / collapse-appearance | dense | 1 / 28 / 31.571 | 1 / 38 / 26.733 | 1 / 38 / 26.665 |
| organize / motion-first | landing | 1 / 32 / 33.566 | 2 / 419 / 61.369 | 2 / 419 / 60.502 |
| organize / width-first | messy | 1 / 33 / 30.264 | 2 / 314 / 54.769 | 2 / 314 / 53.423 |
| organize / group-padding | messy | 1 / 31 / 31.319 | 2 / 460 / 54.368 | 2 / 460 / 53.412 |
| organize / merge-layout | messy | 1 / 46 / 31.057 | 2 / 341 / 56.369 | 2 / 341 / 54.205 |
| organize / split-colors | messy | 1 / 39 / 31.195 | 2 / 504 / 54.891 | 2 / 504 / 56.438 |
| organize / split-shadow | dense | 1 / 51 / 30.807 | 2 / 864 / 53.951 | 2 / 864 / 53.689 |
