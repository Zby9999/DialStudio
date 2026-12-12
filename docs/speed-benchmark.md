# Speed benchmark

**Two of nine targets met when the upstream tool reads whole components.** The upstream-to-Dialstudio token ratios were 13.28× for changing values and 11.74× for organizing with brief replies. With declaration-only reads they fell to 5.582× and 7.221×, leaving 0 of nine targets met. Adding a control took longer than editing its declaration and binding together upstream. [Issue #31](https://github.com/Zby9999/DialStudio/issues/31) sets a 10× target for each metric against DialKit 2.2.1.

**One coordinated request ran 12.16× faster with `batch`** than with the same 13 commands issued separately. That comparison uses Dialstudio on both sides. It is a separate workload. None of the three individual task categories achieved a 10× time improvement.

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
| add | 2.2.1 | 30 / 1960 / 1192.904 | 20 / 4218 / 544.005 | 0.6667× / 2.152× / 0.456× | calls, tokens, ms |
| add | 2.3.0 | 30 / 1960 / 1192.904 | 20 / 4218 / 543.465 | 0.6667× / 2.152× / 0.4556× | calls, tokens, ms |
| change | 2.2.1 | 10 / 280 / 319.125 | 20 / 3719 / 547.064 | 2× / 13.28× / 1.714× | calls, ms |
| change | 2.3.0 | 10 / 280 / 319.125 | 20 / 3719 / 548.825 | 2× / 13.28× / 1.72× | calls, ms |
| organize | 2.2.1 | 10 / 258 / 328.171 | 16 / 3028 / 443.830 | 1.6× / 11.74× / 1.352× | calls, ms |
| organize | 2.3.0 | 10 / 258 / 328.171 | 16 / 3028 / 441.048 | 1.6× / 11.74× / 1.344× | calls, ms |

### Where the seven gaps come from

- **Calls across all three categories.** Ten independent requests need at least ten calls. The upstream recipes take 20, 20 and 16 calls, so the ceilings are 2× for adding and changing and 1.6× for organizing. A scoped label such as `cta:圆角` lets a change reach its ceiling in one call, even when Card also has a 圆角 control. An add needs three calls for the Skill's layout check, the declaration and the binding. The upstream recipe reads the declaration once and updates both sites in a combined edit.
- **Tokens when adding.** Ten preflight listings account for 850 tokens, ten `add` calls for 747 and the binding edits for 363. The compact listing retains control types, labels, grouping, hints and capacity warnings. Even the requests alone total 872 tokens against a 421-token budget. File sizes, label lengths and how much source the agent knows affect the ratios.
- **Time across all three categories.** To reach 10× the whole request would need to average at most 5.44, 5.47 and 4.44 ms respectively. A single file-tool process already takes about 27 ms here. File-only commands defer source parsing and host setup, and qualified requests load only the named Subjects when possible. Across the ten adds the listing, declaration and binding processes took about 307, 604 and 282 ms. The declaration step also parses the source and checks the new control.

The organizing score uses `--brief` only when success or a full error suffices. The same commands with ordinary replies produced the same files and cost **10 / 343 / 328.170** (8.828× on tokens). Short replies account for part of the gain. Use the normal output when the agent needs a description of the edit.

### What changes when upstream reads less?

We reran every individual request with a file tool that can return only the target DialKit declaration. Each read names the Subject and file. The tool extracts the declaration from the generated fixture, including the whole configuration object. The agent still knows the intended binding site. The four exact edits still skip reading. The test compares the actual edit calls and verified panels between both variants.

| Category | Version | Dialstudio | Upstream, declaration only | Ratios | Below 10× |
| --- | --- | ---: | ---: | ---: | --- |
| add | 2.2.1 | 30 / 1960 / 1192.904 | 20 / 2069 / 550.152 | 0.6667× / 1.056× / 0.4612× | calls, tokens, ms |
| add | 2.3.0 | 30 / 1960 / 1192.904 | 20 / 2069 / 546.729 | 0.6667× / 1.056× / 0.4583× | calls, tokens, ms |
| change | 2.2.1 | 10 / 280 / 319.125 | 20 / 1563 / 550.388 | 2× / 5.582× / 1.725× | calls, tokens, ms |
| change | 2.3.0 | 10 / 280 / 319.125 | 20 / 1563 / 550.206 | 2× / 5.582× / 1.724× | calls, tokens, ms |
| organize | 2.2.1 | 10 / 258 / 328.171 | 16 / 1863 / 445.921 | 1.6× / 7.221× / 1.359× | calls, tokens, ms |
| organize | 2.3.0 | 10 / 258 / 328.171 | 16 / 1863 / 444.370 | 1.6× / 7.221× / 1.354× | calls, tokens, ms |

The narrower read reduces upstream tokens to 1.056× the Dialstudio cost for adding, 5.582× for changes and 7.221× for organizing. The original two token wins depend on read scope. The call ceilings and process startup costs remain.

## Separate requests with more than one edit

### Tidy Card and Banner together

One request organizes the two Subjects into named Sections, orders controls, collapses a Section, shortens a label, sets a hint and changes two values. The [13 steps](../scripts/lib/speed-tasks.mjs) already combine compatible moves and changes. Both versions issue the same steps and return the same full text. The checker compares both final projects with independently specified Sections, metadata and values.

| Dialstudio workflow | Calls / tokens / median ms | p95 ms |
| --- | ---: | ---: |
| Separate commands | 13 / 449 / 423.100 | 432.19 |
| One batch | 1 / 371 / 34.795 | 35.61 |

The ratio of medians was **12.16×**. The paired speedup exceeded 10× in 21 of 21 repetitions, with a minimum of 11.18×. The workflows alternate order. Each p95 is the nearest-rank 95th percentile. Batching saves process starts and repeated file publication. A rejected step leaves every file alone. Only the final values reach the page and they form one undo step. Keep commands separate when intermediate states matter.

### Change six components on one page

This additional request changes Hero, Background, CTA, Card, Banner and Panel together. Dialstudio uses one multi-target `set`. A file tool that edits one component at a time takes six reads and six edits. A file tool that supports multiple files can do it with one grouped read and one grouped edit.

| Workflow | Calls / tokens / median ms | p95 ms | Time ratio | Repetitions above 10× |
| --- | ---: | ---: | ---: | ---: |
| dialstudio | 1 / 97 / 33.954 | 38.79 | — | — |
| 2.2.1 | 12 / 2125 / 330.352 | 335.62 | 9.729× | 2 / 21 |
| 2.3.0 | 12 / 2125 / 329.551 | 337.35 | 9.706× | 5 / 21 |
| 2.2.1 grouped | 2 / 2464 / 55.619 | 58.27 | 1.638× | 0 / 21 |
| 2.3.0 grouped | 2 / 2464 / 56.283 | 58.55 | 1.658× | 0 / 21 |

The speedup with separate file calls varies between runs. Giving the upstream tool grouped operations removes most of that time difference. Neither supplemental request counts toward the 30-task score.

## Persistence and other checks

All ten value changes persisted with **zero extra agent calls**. Reopening the files showed unchanged defaults and source. When the user chooses **Save changes** in the sidebar, the [browser test](../scripts/test-save-browser.mjs) verifies the source and defaults update with zero agent commands. Asking an agent to perform [Save](../GLOSSARY.md) explicitly took one `dialstudio save hero` call. The source default became 64 and the current value stayed at 64.

Separate probes cover a locked pair, an archived Subject that remains archived after a change, and a rejected out-of-range edit that leaves the project untouched. A [bundler-free site](../scripts/fixtures/vanilla-host) with vendored scripts and no package manifest exercises `DialKit.createDialKit` directly. The probe adds a blur slider, wires it into the page, sets it by label and moves it to a Section, keeping the tuned size and original defaults. The [browser test](../scripts/test-cli-add-browser.mjs) also adds a control while the native site is running. The [undo browser test](../scripts/test-undo-browser.mjs) checks one multi-Subject batch, redo, rapid independent commands and a file edit during a drag. These checks have no matched offline baseline and contribute no ratios.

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
| add / title-spacing | landing | 3 / 185 / 120.496 | 2 / 335 / 54.488 | 2 / 335 / 54.306 |
| add / title-text | landing | 3 / 179 / 120.301 | 2 / 335 / 53.827 | 2 / 335 / 54.031 |
| add / card-padding | landing | 3 / 213 / 120.787 | 2 / 428 / 54.472 | 2 / 428 / 54.381 |
| add / card-opacity | landing | 3 / 219 / 120.276 | 2 / 431 / 53.910 | 2 / 431 / 54.137 |
| add / cta-ink | landing | 3 / 179 / 120.625 | 2 / 259 / 54.396 | 2 / 259 / 54.465 |
| add / cta-disable | landing | 3 / 169 / 120.735 | 2 / 236 / 54.536 | 2 / 236 / 54.374 |
| add / glow-opacity | landing | 3 / 209 / 120.980 | 2 / 399 / 54.790 | 2 / 399 / 53.936 |
| add / panel-margin | dense | 3 / 313 / 118.728 | 2 / 724 / 54.428 | 2 / 724 / 55.096 |
| add / particle-color | scene | 3 / 151 / 116.178 | 2 / 533 / 55.320 | 2 / 533 / 54.590 |
| add / camera-rotation | scene | 3 / 143 / 113.798 | 2 / 538 / 53.839 | 2 / 538 / 54.148 |
| change / card-width | landing | 1 / 24 / 32.061 | 2 / 373 / 54.403 | 2 / 373 / 55.148 |
| change / cta-radius | landing | 1 / 26 / 32.137 | 2 / 192 / 54.505 | 2 / 192 / 54.665 |
| change / card-tint | landing | 1 / 36 / 32.115 | 2 / 382 / 54.328 | 2 / 382 / 54.276 |
| change / cta-token | landing | 1 / 32 / 32.043 | 2 / 186 / 54.881 | 2 / 186 / 55.621 |
| change / hero-subtitle | landing | 1 / 35 / 31.754 | 2 / 294 / 54.937 | 2 / 294 / 54.681 |
| change / hide-avatar | messy | 1 / 24 / 31.555 | 2 / 388 / 54.828 | 2 / 388 / 54.950 |
| change / banner-height | messy | 1 / 24 / 31.848 | 2 / 276 / 55.267 | 2 / 276 / 54.636 |
| change / shadow-spread | dense | 1 / 27 / 31.709 | 2 / 668 / 54.987 | 2 / 668 / 54.719 |
| change / particle-count | scene | 1 / 24 / 32.070 | 2 / 478 / 54.916 | 2 / 478 / 54.760 |
| change / camera-zoom | scene | 1 / 28 / 31.833 | 2 / 482 / 54.014 | 2 / 482 / 55.370 |
| organize / rename-section | messy | 1 / 27 / 32.509 | 1 / 28 / 27.891 | 1 / 28 / 27.247 |
| organize / shorten-label | messy | 1 / 22 / 33.370 | 1 / 33 / 27.729 | 1 / 33 / 27.480 |
| organize / particle-radius | scene | 1 / 22 / 32.616 | 1 / 27 / 27.186 | 1 / 27 / 27.250 |
| organize / collapse-appearance | dense | 1 / 24 / 32.125 | 1 / 38 / 27.299 | 1 / 38 / 26.944 |
| organize / motion-first | landing | 1 / 26 / 32.411 | 2 / 419 / 55.251 | 2 / 419 / 54.762 |
| organize / width-first | messy | 1 / 24 / 32.168 | 2 / 314 / 55.366 | 2 / 314 / 55.406 |
| organize / group-padding | messy | 1 / 24 / 33.585 | 2 / 460 / 56.191 | 2 / 460 / 55.532 |
| organize / merge-layout | messy | 1 / 31 / 33.337 | 2 / 341 / 55.182 | 2 / 341 / 54.845 |
| organize / split-colors | messy | 1 / 26 / 32.734 | 2 / 504 / 56.224 | 2 / 504 / 55.534 |
| organize / split-shadow | dense | 1 / 32 / 33.316 | 2 / 864 / 55.510 | 2 / 864 / 56.047 |
