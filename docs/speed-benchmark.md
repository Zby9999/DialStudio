# Speed benchmark

After `npm ci`, run `npm run benchmark:speed`. It builds the CLI and prints the tables below. Use `npm run --silent benchmark:speed -- --json` for the actual tool requests, replies, individual timings and upstream panels. After a build, `node scripts/benchmark-speed.mjs --runs 1 --json` gives the quick run used by `npm test`. The benchmark needs no network, browser, credentials or model.

## Results on 2026-12-13

Offline tool execution · 3 runs · Node v24.21.0 on darwin arm64 (Apple M2 Pro) · o200k_base

**Two of nine targets reached against 2.2.1.** The tool token ratios reached 10.45× for changes and 13.4× for organization. Each cell gives calls / tokens / ms. Ratios are upstream divided by Dialstudio.

| Category | Version | Dialstudio | Upstream | Ratios | Below 10× |
| --- | --- | ---: | ---: | ---: | --- |
| add | 2.2.1 | 40 / 5655 / 1790.419 | 20 / 4218 / 2.045 | 0.5× / 0.7459× / 0.001142× | calls, tokens, ms |
| add | 2.3.0 | 40 / 5655 / 1790.419 | 20 / 4218 / 1.656 | 0.5× / 0.7459× / 0.0009249× | calls, tokens, ms |
| change | 2.2.1 | 11 / 356 / 874.185 | 20 / 3719 / 1.987 | 1.818× / 10.45× / 0.002273× | calls, ms |
| change | 2.3.0 | 11 / 356 / 874.185 | 20 / 3719 / 1.721 | 1.818× / 10.45× / 0.001969× | calls, ms |
| organize | 2.2.1 | 10 / 351 / 733.790 | 20 / 4704 / 2.284 | 2× / 13.4× / 0.003112× | calls, ms |
| organize | 2.3.0 | 10 / 351 / 733.790 | 20 / 4704 / 1.684 | 2× / 13.4× / 0.002295× | calls, ms |

## Gaps

- **Calls.** With a read and one multi-edit upstream, a one-command change can reach at most 2×. The ambiguous label needs another lookup. Adds take four calls, including the Skill's preflight and the edit to use the control. The upstream declaration and use fit in the same edit.
- **Tokens.** Adds pay for both the Subject listing and a source read. After the CLI inserts the declaration, the component still needs a binding. For changes, using the short text reply for `list 圆角` cut the lookup response from 250 tokens in JSON to 64. The ten change workflows fell from 543 to 356 tokens. Results depend on file size and how much context the agent already has.
- **Time.** The CLI starts Node for each command. A separate 11-run startup check here gave medians of 26 ms for `node -e ''` and 67 ms for `node dist/writer/cli.js --help`. Upstream's small, local, in-process file edits typically take under 1 ms. The timing ratios describe that cost difference only. They cannot establish an end-to-end agent speedup.

## Persistence and separate checks

All ten changes persisted immediately on disk with **zero additional agent calls**. Defaults and source stayed unchanged. Explicit `dialstudio save hero` took one call and changed the default from 56 to 64 while keeping the current value at 64.

The runner also checks that a locked pair updates the left value when the right one changes, an archived Subject stays archived after a change, and an out-of-range request fails without touching the project. These checks and explicit Save have no matched offline workflow across both releases and contribute no ratios.

## What the numbers mean

[Issue #31](https://github.com/Zby9999/DialStudio/issues/31) targets 10× on each metric against 2.2.1. These are **scripted tool workflows**. Model generation time, prompts, reasoning, conversation history and billed tokens remain unmeasured.

- Each [task](../scripts/lib/speed-tasks.mjs) starts from a fresh scratch copy of a synthetic [Skill fixture](../eval/skill/fixtures). Both workflows know the target file and the requested change. One request provides only the Subject and Chinese label. It must find CTA's 圆角 while leaving Card's 圆角 alone. The page stays offline throughout, including the plain JavaScript scene.
- Dialstudio runs the built command as a child process. Adds follow the Skill's `list` and `add` steps, then read the component and wire the value. Changes use `set`. Organizing uses one command per request. The checker reopens the files and verifies outcomes, including unrelated Subjects and defaults.
- The [upstream adapter](../scripts/lib/speed-upstream.mjs) translates Sections to nested groups, Chinese labels to keys and component reads to nested paths. It starts with the same effective values in source and empty browser state. Editing a value changes an upstream default. The comparison covers the effective value on a fresh load, excluding prior browser overrides, persistent reset targets and token pickers. Both versions accept the CSS reference itself.
- Upstream reads the target file once and applies one multi-edit, including any affected reads. Both workflows use the same in-process file tools. The verifier checks sources and runs the before and after declarations through each published `dialkit/store` in a separate JS realm to avoid their shared singleton. It checks values, types, ranges, grouping, order and collapsed state. The lockfile pins both npm artifacts and integrity hashes.
- Each CLI invocation, file read or file edit counts as one call. Tokens sum `js-tiktoken`'s `o200k_base` counts of each compact JSON request and raw text reply separately. Elapsed time runs from the start of each recipe through its last tool response, including CLI startup and local script work. It excludes builds, fixture setup, tokenization, verification, transport, rendering and hot updates. The release code validates the upstream edits outside the timer, so the two baselines share a recipe and differ in timing noise.
- Three runs per task must agree on traces. Each category totals calls, tokens and the per-task median milliseconds. Ratios divide each upstream total by the Dialstudio total. Values below 1× favor upstream. An incorrect outcome fails the command. A missed speed target is reported as a gap.

## Per-task measurements

Each cell gives calls / tokens / ms.

| Task | Fixture | Dialstudio | DialKit 2.2.1 | DialKit 2.3.0 |
| --- | --- | ---: | ---: | ---: |
| add / title-spacing | landing | 4 / 482 / 181.560 | 2 / 335 / 0.444 | 2 / 335 / 0.196 |
| add / title-text | landing | 4 / 469 / 178.561 | 2 / 335 / 0.190 | 2 / 335 / 0.148 |
| add / card-padding | landing | 4 / 595 / 206.364 | 2 / 428 / 0.162 | 2 / 428 / 0.180 |
| add / card-opacity | landing | 4 / 603 / 162.787 | 2 / 431 / 0.185 | 2 / 431 / 0.165 |
| add / cta-ink | landing | 4 / 352 / 166.438 | 2 / 259 / 0.133 | 2 / 259 / 0.150 |
| add / cta-disable | landing | 4 / 330 / 181.966 | 2 / 236 / 0.194 | 2 / 236 / 0.146 |
| add / glow-opacity | landing | 4 / 520 / 214.456 | 2 / 399 / 0.180 | 2 / 399 / 0.172 |
| add / panel-margin | dense | 4 / 1080 / 161.687 | 2 / 724 / 0.175 | 2 / 724 / 0.179 |
| add / particle-color | scene | 4 / 625 / 175.679 | 2 / 533 / 0.256 | 2 / 533 / 0.164 |
| add / camera-rotation | scene | 4 / 599 / 160.920 | 2 / 538 / 0.126 | 2 / 538 / 0.156 |
| change / card-width | landing | 1 / 24 / 75.955 | 2 / 373 / 0.175 | 2 / 373 / 0.141 |
| change / cta-radius | landing | 2 / 102 / 158.204 | 2 / 192 / 0.168 | 2 / 192 / 0.151 |
| change / card-tint | landing | 1 / 36 / 77.399 | 2 / 382 / 0.182 | 2 / 382 / 0.158 |
| change / cta-token | landing | 1 / 32 / 98.291 | 2 / 186 / 0.244 | 2 / 186 / 0.151 |
| change / hero-subtitle | landing | 1 / 35 / 72.090 | 2 / 294 / 0.199 | 2 / 294 / 0.128 |
| change / hide-avatar | messy | 1 / 24 / 81.403 | 2 / 388 / 0.237 | 2 / 388 / 0.256 |
| change / banner-height | messy | 1 / 24 / 78.315 | 2 / 276 / 0.169 | 2 / 276 / 0.174 |
| change / shadow-spread | dense | 1 / 27 / 76.405 | 2 / 668 / 0.208 | 2 / 668 / 0.193 |
| change / particle-count | scene | 1 / 24 / 84.683 | 2 / 478 / 0.203 | 2 / 478 / 0.192 |
| change / camera-zoom | scene | 1 / 28 / 71.440 | 2 / 482 / 0.201 | 2 / 482 / 0.178 |
| organize / rename-section | messy | 1 / 33 / 73.090 | 2 / 386 / 0.183 | 2 / 386 / 0.177 |
| organize / shorten-label | messy | 1 / 31 / 71.489 | 2 / 276 / 0.225 | 2 / 276 / 0.142 |
| organize / particle-radius | scene | 1 / 27 / 72.486 | 2 / 473 / 0.137 | 2 / 473 / 0.141 |
| organize / collapse-appearance | dense | 1 / 28 / 71.885 | 2 / 667 / 0.193 | 2 / 667 / 0.181 |
| organize / motion-first | landing | 1 / 32 / 71.306 | 2 / 419 / 0.228 | 2 / 419 / 0.200 |
| organize / width-first | messy | 1 / 33 / 68.828 | 2 / 314 / 0.151 | 2 / 314 / 0.133 |
| organize / group-padding | messy | 1 / 31 / 70.314 | 2 / 460 / 0.329 | 2 / 460 / 0.166 |
| organize / merge-layout | messy | 1 / 46 / 80.897 | 2 / 341 / 0.237 | 2 / 341 / 0.168 |
| organize / split-colors | messy | 1 / 39 / 74.063 | 2 / 504 / 0.324 | 2 / 504 / 0.171 |
| organize / split-shadow | dense | 1 / 51 / 79.432 | 2 / 864 / 0.278 | 2 / 864 / 0.204 |
