# Speed benchmark

**Two of nine targets met on the 30 individual tasks.** Dialstudio used 13.28× fewer tool tokens when changing values and 11.74× fewer when organizing with brief replies. Adding a control took longer than editing its declaration and binding together upstream. [Issue #31](https://github.com/Zby9999/DialStudio/issues/31) sets a 10× target for each metric against DialKit 2.2.1.

**One coordinated request ran 12.22× faster with `batch`** than with the same 13 commands issued separately. That comparison uses Dialstudio on both sides. It is a separate workload. None of the three individual task categories achieved a 10× time improvement.

## Reproduce

After `npm ci`, run `npm run benchmark:speed` for three repetitions of every task, both published releases and the additional checks. The benchmark runs offline with no model, browser or credentials. Run the following for the recorded sample count, including the exact requests and responses, each elapsed time, timings for individual processes in the median run and the verified upstream panels.

```sh
npm run --silent benchmark:speed -- --json --runs 21 > speed-report.json
```

The [test suite](../scripts/test-benchmark-speed.mjs) runs one repetition. A wrong result or inconsistent tool trace fails the benchmark. Timing fluctuations do not fail the tests.

## Individual requests on 2026-12-13

Node v24.21.0 on darwin arm64 (Apple M2 Pro) · 21 runs per task · `o200k_base`

Each triple gives **calls / tool tokens / milliseconds**. Each ratio divides the upstream total by the Dialstudio total. Above 1× favors Dialstudio. A category sums ten independent requests and the median time of each one.

| Category | Version | Dialstudio | Upstream | Ratios | Below 10× |
| --- | --- | ---: | ---: | ---: | --- |
| add | 2.2.1 | 30 / 1960 / 1154.712 | 20 / 4218 / 541.486 | 0.6667× / 2.152× / 0.4689× | calls, tokens, ms |
| add | 2.3.0 | 30 / 1960 / 1154.712 | 20 / 4218 / 538.192 | 0.6667× / 2.152× / 0.4661× | calls, tokens, ms |
| change | 2.2.1 | 10 / 280 / 301.884 | 20 / 3719 / 549.630 | 2× / 13.28× / 1.821× | calls, ms |
| change | 2.3.0 | 10 / 280 / 301.884 | 20 / 3719 / 549.478 | 2× / 13.28× / 1.82× | calls, ms |
| organize | 2.2.1 | 10 / 258 / 308.766 | 16 / 3028 / 442.237 | 1.6× / 11.74× / 1.432× | calls, ms |
| organize | 2.3.0 | 10 / 258 / 308.766 | 16 / 3028 / 441.503 | 1.6× / 11.74× / 1.43× | calls, ms |

### Where the seven gaps come from

- **Calls across all three categories.** Ten independent requests need at least ten calls. The upstream recipes take 20, 20 and 16 calls, so the ceilings are 2× for adding and changing and 1.6× for organizing. A scoped label such as `cta:圆角` lets a change reach its ceiling in one call, even when Card also has a 圆角 control. An add needs three calls for the Skill's layout check, the declaration and the binding. The upstream recipe reads the declaration once and updates both sites in a combined edit.
- **Tokens when adding.** Ten preflight listings account for 850 tokens, ten `add` calls for 747 and the binding edits for 363. The compact listing retains control types, labels, grouping, hints and capacity warnings. Even the requests alone total 872 tokens against a 421-token budget. File sizes, label lengths and how much source the agent knows affect the ratios.
- **Time across all three categories.** To reach 10× the whole request would need to average at most 5.41, 5.50 and 4.42 ms respectively. A single file-tool process already takes about 27 ms here. File-only commands defer source parsing and host setup, and qualified requests load only the named Subjects when possible. Across the ten adds the listing, declaration and binding processes took about 293, 582 and 279 ms. The declaration step also parses the source and checks the new control.

The organizing score uses `--brief` only when success or a full error suffices. The same commands with ordinary replies produced the same files and cost **10 / 343 / 306.779** (8.828× on tokens). Short replies account for part of the gain. Use the normal output when the agent needs a description of the edit.

## Separate requests with more than one edit

### Tidy Card and Banner together

One request organizes the two Subjects into named Sections, orders controls, collapses a Section, shortens a label, sets a hint and changes two values. The [13 steps](../scripts/lib/speed-tasks.mjs) already combine compatible moves and changes. Both versions issue the same steps and return the same full text. The checker compares both final projects with independently specified Sections, metadata and values.

| Dialstudio workflow | Calls / tokens / median ms | p95 ms |
| --- | ---: | ---: |
| Separate commands | 13 / 449 / 402.641 | 411.72 |
| One batch | 1 / 371 / 32.941 | 34.70 |

The ratio of medians was **12.22×**. The paired speedup exceeded 10× in 21 of 21 repetitions, with a minimum of 11.38×. The workflows alternate order. Each p95 is the nearest-rank 95th percentile. Batching saves process starts and repeated file publication. A rejected step leaves every file alone. Only the final values reach the page and they form one undo step. Keep commands separate when intermediate states matter.

### Change six components on one page

This additional request changes Hero, Background, CTA, Card, Banner and Panel together. Dialstudio uses one multi-target `set`. A file tool that edits one component at a time takes six reads and six edits. A file tool that supports multiple files can do it with one grouped read and one grouped edit.

| Workflow | Calls / tokens / median ms | p95 ms | Time ratio | Repetitions above 10× |
| --- | ---: | ---: | ---: | ---: |
| dialstudio | 1 / 97 / 32.851 | 36.06 | — | — |
| 2.2.1 | 12 / 2125 / 332.351 | 343.93 | 10.12× | 12 / 21 |
| 2.3.0 | 12 / 2125 / 335.156 | 346.36 | 10.2× | 14 / 21 |
| 2.2.1 grouped | 2 / 2464 / 55.721 | 57.25 | 1.696× | 0 / 21 |
| 2.3.0 grouped | 2 / 2464 / 56.687 | 58.59 | 1.726× | 0 / 21 |

The speedup near 10× depends on separate file calls and varies between runs. Giving the upstream tool grouped operations removes most of that time difference. Neither supplemental request counts toward the 30-task score.

## Persistence and other checks

All ten value changes persisted with **zero extra agent calls**. Reopening the files showed unchanged defaults and source. When the user chooses **Save changes** in the sidebar, the [browser test](../scripts/test-save-browser.mjs) verifies the source and defaults update with zero agent commands. Asking an agent to perform [Save](../GLOSSARY.md) explicitly took one `dialstudio save hero` call. The source default became 64 and the current value stayed at 64.

Separate probes cover a locked pair, an archived Subject that remains archived after a change, and a rejected out-of-range edit that leaves the project untouched. The [undo browser test](../scripts/test-undo-browser.mjs) checks one multi-Subject batch, redo, rapid independent commands and a file edit during a drag. These checks have no matched offline baseline and contribute no ratios.

## Method and limits

1. Each [task](../scripts/lib/speed-tasks.mjs) starts on fresh copies of the same synthetic [Skill fixtures](../eval/skill/fixtures). Both recipes know the target component and intended edit, including the binding site when adding a control. All pages stay offline, including the plain JavaScript scene.
2. Dialstudio runs the built CLI. Adds use `list --brief`, `add` and a binding edit. Changes use `set`. Organizing uses one command per request. The checker builds the expected state from the input and compares source, defaults, declarations, current values, structure and untouched Subjects, including hints and archive state.
3. The [adapter](../scripts/lib/speed-upstream.mjs) translates Sections to nested groups, Chinese labels to keys and component reads to nested paths. Both releases start with the same effective values in source and empty browser state. Upstream edits to values also change reset defaults. The comparison covers the fresh-load result. It excludes browser overrides, reset behavior and live resolution of CSS color variables.
4. Upstream reads the file when the edit needs the current value, members of a group or an insertion point. Four exact organizing edits skip the read. A single edit updates the declaration and all affected reads. The checker compares the translated source and runs the before and after declarations through each published `dialkit/store` in its own JavaScript realm. It verifies values, types, ranges, grouping, order and collapsed state. The lockfile pins both releases.
5. Each CLI invocation, [file read or multi-edit](../scripts/lib/speed-file-tool.mjs) starts a fresh Node process. The order rotates between repetitions. Time runs from the start of each recipe through its last response, including local recipe logic and process startup. Project preparation, builds, tokenization, outcome verification and store execution are outside the timer. Both upstream releases use the same editing recipes. Their timing differences reflect run-to-run variation.
6. Tokens sum the separate `js-tiktoken` counts of the compact JSON requests and raw text responses, including success messages. The figures characterize scripted tool workflows. They exclude model inference, billing overhead, transport, rendering and any extra exploration by a real agent.

## Per-task measurements

Each cell gives calls / tool tokens / median milliseconds.

| Task | Fixture | Dialstudio | DialKit 2.2.1 | DialKit 2.3.0 |
| --- | --- | ---: | ---: | ---: |
| add / title-spacing | landing | 3 / 185 / 111.882 | 2 / 335 / 52.094 | 2 / 335 / 52.364 |
| add / title-text | landing | 3 / 179 / 112.039 | 2 / 335 / 51.274 | 2 / 335 / 51.518 |
| add / card-padding | landing | 3 / 213 / 115.051 | 2 / 428 / 53.017 | 2 / 428 / 53.276 |
| add / card-opacity | landing | 3 / 219 / 120.171 | 2 / 431 / 55.353 | 2 / 431 / 54.361 |
| add / cta-ink | landing | 3 / 179 / 118.194 | 2 / 259 / 53.609 | 2 / 259 / 55.172 |
| add / cta-disable | landing | 3 / 169 / 118.141 | 2 / 236 / 54.610 | 2 / 236 / 54.929 |
| add / glow-opacity | landing | 3 / 209 / 118.957 | 2 / 399 / 55.834 | 2 / 399 / 54.505 |
| add / panel-margin | dense | 3 / 313 / 116.185 | 2 / 724 / 54.701 | 2 / 724 / 53.182 |
| add / particle-color | scene | 3 / 151 / 113.148 | 2 / 533 / 57.021 | 2 / 533 / 55.002 |
| add / camera-rotation | scene | 3 / 143 / 110.945 | 2 / 538 / 53.971 | 2 / 538 / 53.883 |
| change / card-width | landing | 1 / 24 / 30.325 | 2 / 373 / 54.773 | 2 / 373 / 54.085 |
| change / cta-radius | landing | 1 / 26 / 29.987 | 2 / 192 / 55.065 | 2 / 192 / 55.298 |
| change / card-tint | landing | 1 / 36 / 29.947 | 2 / 382 / 54.833 | 2 / 382 / 55.482 |
| change / cta-token | landing | 1 / 32 / 30.091 | 2 / 186 / 55.471 | 2 / 186 / 54.779 |
| change / hero-subtitle | landing | 1 / 35 / 30.513 | 2 / 294 / 54.830 | 2 / 294 / 55.490 |
| change / hide-avatar | messy | 1 / 24 / 30.361 | 2 / 388 / 55.270 | 2 / 388 / 53.680 |
| change / banner-height | messy | 1 / 24 / 30.421 | 2 / 276 / 55.430 | 2 / 276 / 55.413 |
| change / shadow-spread | dense | 1 / 27 / 30.542 | 2 / 668 / 54.851 | 2 / 668 / 55.083 |
| change / particle-count | scene | 1 / 24 / 29.880 | 2 / 478 / 54.851 | 2 / 478 / 54.366 |
| change / camera-zoom | scene | 1 / 28 / 29.816 | 2 / 482 / 54.256 | 2 / 482 / 55.804 |
| organize / rename-section | messy | 1 / 27 / 30.608 | 1 / 28 / 27.342 | 1 / 28 / 26.970 |
| organize / shorten-label | messy | 1 / 22 / 29.705 | 1 / 33 / 27.840 | 1 / 33 / 27.345 |
| organize / particle-radius | scene | 1 / 22 / 30.934 | 1 / 27 / 27.994 | 1 / 27 / 27.744 |
| organize / collapse-appearance | dense | 1 / 24 / 31.599 | 1 / 38 / 27.609 | 1 / 38 / 27.615 |
| organize / motion-first | landing | 1 / 26 / 30.273 | 2 / 419 / 55.909 | 2 / 419 / 54.856 |
| organize / width-first | messy | 1 / 24 / 31.011 | 2 / 314 / 54.617 | 2 / 314 / 55.218 |
| organize / group-padding | messy | 1 / 24 / 31.033 | 2 / 460 / 55.188 | 2 / 460 / 55.656 |
| organize / merge-layout | messy | 1 / 31 / 31.167 | 2 / 341 / 55.153 | 2 / 341 / 56.083 |
| organize / split-colors | messy | 1 / 26 / 30.759 | 2 / 504 / 55.836 | 2 / 504 / 54.153 |
| organize / split-shadow | dense | 1 / 32 / 31.678 | 2 / 864 / 54.749 | 2 / 864 / 55.862 |
