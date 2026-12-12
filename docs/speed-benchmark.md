# Speed benchmark

**Two of nine targets met when the upstream tool reads whole components.** The upstream-to-Dialstudio token ratios were 13.28× for changing values and 11.74× for organizing with brief replies. With declaration-only reads they fell to 5.582× and 7.221×, leaving 0 of nine targets met. Adding a control took longer than editing its declaration and binding together upstream. [Issue #31](https://github.com/Zby9999/DialStudio/issues/31) sets a 10× target for each metric against DialKit 2.2.1.

**One coordinated request ran 12.05× faster with `batch`** than with the same 13 commands issued separately. That comparison uses Dialstudio on both sides. It is a separate workload. None of the three individual task categories achieved a 10× time improvement.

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
| add | 2.2.1 | 30 / 1960 / 1205.252 | 20 / 4218 / 554.981 | 0.6667× / 2.152× / 0.4605× | calls, tokens, ms |
| add | 2.3.0 | 30 / 1960 / 1205.252 | 20 / 4218 / 555.541 | 0.6667× / 2.152× / 0.4609× | calls, tokens, ms |
| change | 2.2.1 | 10 / 280 / 324.872 | 20 / 3719 / 560.087 | 2× / 13.28× / 1.724× | calls, ms |
| change | 2.3.0 | 10 / 280 / 324.872 | 20 / 3719 / 563.976 | 2× / 13.28× / 1.736× | calls, ms |
| organize | 2.2.1 | 10 / 258 / 329.231 | 16 / 3028 / 448.438 | 1.6× / 11.74× / 1.362× | calls, ms |
| organize | 2.3.0 | 10 / 258 / 329.231 | 16 / 3028 / 448.307 | 1.6× / 11.74× / 1.362× | calls, ms |

### Where the seven gaps come from

- **Calls across all three categories.** Ten independent requests need at least ten calls. The upstream recipes take 20, 20 and 16 calls, so the ceilings are 2× for adding and changing and 1.6× for organizing. A scoped label such as `cta:圆角` lets a change reach its ceiling in one call, even when Card also has a 圆角 control. An add needs three calls for the Skill's layout check, the declaration and the binding. The upstream recipe reads the declaration once and updates both sites in a combined edit.
- **Tokens when adding.** Ten preflight listings account for 850 tokens, ten `add` calls for 747 and the binding edits for 363. The compact listing retains control types, labels, grouping, hints and capacity warnings. Even the requests alone total 872 tokens against a 421-token budget. File sizes, label lengths and how much source the agent knows affect the ratios.
- **Time across all three categories.** To reach 10× the whole request would need to average at most 5.55, 5.60 and 4.48 ms respectively. A single file-tool process already takes about 27 ms here. File-only commands defer source parsing and host setup, and qualified requests load only the named Subjects when possible. Across the ten adds the listing, declaration and binding processes took about 311, 604 and 290 ms. The declaration step also parses the source and checks the new control.

The organizing score uses `--brief` only when success or a full error suffices. The same commands with ordinary replies produced the same files and cost **10 / 343 / 331.273** (8.828× on tokens). Short replies account for part of the gain. Use the normal output when the agent needs a description of the edit.

### What changes when upstream reads less?

We reran every individual request with a file tool that can return only the target DialKit declaration. Each read names the Subject and file. The tool extracts the declaration from the generated fixture, including the whole configuration object. The agent still knows the intended binding site. The four exact edits still skip reading. The test compares the actual edit calls and verified panels between both variants.

| Category | Version | Dialstudio | Upstream, declaration only | Ratios | Below 10× |
| --- | --- | ---: | ---: | ---: | --- |
| add | 2.2.1 | 30 / 1960 / 1205.252 | 20 / 2069 / 556.238 | 0.6667× / 1.056× / 0.4615× | calls, tokens, ms |
| add | 2.3.0 | 30 / 1960 / 1205.252 | 20 / 2069 / 557.055 | 0.6667× / 1.056× / 0.4622× | calls, tokens, ms |
| change | 2.2.1 | 10 / 280 / 324.872 | 20 / 1563 / 562.412 | 2× / 5.582× / 1.731× | calls, tokens, ms |
| change | 2.3.0 | 10 / 280 / 324.872 | 20 / 1563 / 562.144 | 2× / 5.582× / 1.73× | calls, tokens, ms |
| organize | 2.2.1 | 10 / 258 / 329.231 | 16 / 1863 / 446.343 | 1.6× / 7.221× / 1.356× | calls, tokens, ms |
| organize | 2.3.0 | 10 / 258 / 329.231 | 16 / 1863 / 446.677 | 1.6× / 7.221× / 1.357× | calls, tokens, ms |

The narrower read reduces upstream tokens to 1.056× the Dialstudio cost for adding, 5.582× for changes and 7.221× for organizing. The original two token wins depend on read scope. The call ceilings and process startup costs remain.

## Separate requests with more than one edit

### Tidy Card and Banner together

One request organizes the two Subjects into named Sections, orders controls, collapses a Section, shortens a label, sets a hint and changes two values. The [13 steps](../scripts/lib/speed-tasks.mjs) already combine compatible moves and changes. Both versions issue the same steps and return the same full text. The checker compares both final projects with independently specified Sections, metadata and values.

| Dialstudio workflow | Calls / tokens / median ms | p95 ms |
| --- | ---: | ---: |
| Separate commands | 13 / 449 / 421.108 | 426.12 |
| One batch | 1 / 371 / 34.939 | 39.55 |

The ratio of medians was **12.05×**. The paired speedup exceeded 10× in 21 of 21 repetitions, with a minimum of 10.49×. The workflows alternate order. Each p95 is the nearest-rank 95th percentile. Batching saves process starts and repeated file publication. A rejected step leaves every file alone. Only the final values reach the page and they form one undo step. Keep commands separate when intermediate states matter.

### Change six components on one page

This additional request changes Hero, Background, CTA, Card, Banner and Panel together. Dialstudio uses one multi-target `set`. A file tool that edits one component at a time takes six reads and six edits. A file tool that supports multiple files can do it with one grouped read and one grouped edit.

| Workflow | Calls / tokens / median ms | p95 ms | Time ratio | Repetitions above 10× |
| --- | ---: | ---: | ---: | ---: |
| dialstudio | 1 / 97 / 34.449 | 36.24 | — | — |
| 2.2.1 | 12 / 2125 / 335.907 | 359.02 | 9.751× | 8 / 21 |
| 2.3.0 | 12 / 2125 / 337.373 | 351.00 | 9.793× | 6 / 21 |
| 2.2.1 grouped | 2 / 2464 / 56.569 | 59.66 | 1.642× | 0 / 21 |
| 2.3.0 grouped | 2 / 2464 / 56.964 | 59.58 | 1.654× | 0 / 21 |

The speedup with separate file calls varies between runs. Giving the upstream tool grouped operations removes most of that time difference. Neither supplemental request counts toward the 30-task score.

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
| add / title-spacing | landing | 3 / 185 / 121.285 | 2 / 335 / 54.273 | 2 / 335 / 54.593 |
| add / title-text | landing | 3 / 179 / 122.009 | 2 / 335 / 54.675 | 2 / 335 / 55.404 |
| add / card-padding | landing | 3 / 213 / 121.351 | 2 / 428 / 55.079 | 2 / 428 / 55.506 |
| add / card-opacity | landing | 3 / 219 / 121.327 | 2 / 431 / 55.153 | 2 / 431 / 55.684 |
| add / cta-ink | landing | 3 / 179 / 121.291 | 2 / 259 / 55.598 | 2 / 259 / 54.397 |
| add / cta-disable | landing | 3 / 169 / 122.135 | 2 / 236 / 56.646 | 2 / 236 / 55.825 |
| add / glow-opacity | landing | 3 / 209 / 123.493 | 2 / 399 / 56.407 | 2 / 399 / 56.654 |
| add / panel-margin | dense | 3 / 313 / 119.925 | 2 / 724 / 55.092 | 2 / 724 / 55.585 |
| add / particle-color | scene | 3 / 151 / 115.936 | 2 / 533 / 55.753 | 2 / 533 / 55.771 |
| add / camera-rotation | scene | 3 / 143 / 116.499 | 2 / 538 / 56.305 | 2 / 538 / 56.121 |
| change / card-width | landing | 1 / 24 / 32.763 | 2 / 373 / 55.852 | 2 / 373 / 56.293 |
| change / cta-radius | landing | 1 / 26 / 32.713 | 2 / 192 / 55.286 | 2 / 192 / 57.180 |
| change / card-tint | landing | 1 / 36 / 32.419 | 2 / 382 / 55.466 | 2 / 382 / 56.463 |
| change / cta-token | landing | 1 / 32 / 32.404 | 2 / 186 / 56.011 | 2 / 186 / 56.087 |
| change / hero-subtitle | landing | 1 / 35 / 33.029 | 2 / 294 / 56.296 | 2 / 294 / 56.358 |
| change / hide-avatar | messy | 1 / 24 / 31.777 | 2 / 388 / 55.234 | 2 / 388 / 56.264 |
| change / banner-height | messy | 1 / 24 / 32.244 | 2 / 276 / 55.725 | 2 / 276 / 56.655 |
| change / shadow-spread | dense | 1 / 27 / 32.712 | 2 / 668 / 56.179 | 2 / 668 / 55.648 |
| change / particle-count | scene | 1 / 24 / 32.382 | 2 / 478 / 56.646 | 2 / 478 / 57.248 |
| change / camera-zoom | scene | 1 / 28 / 32.429 | 2 / 482 / 57.393 | 2 / 482 / 55.780 |
| organize / rename-section | messy | 1 / 27 / 33.640 | 1 / 28 / 28.010 | 1 / 28 / 27.569 |
| organize / shorten-label | messy | 1 / 22 / 33.338 | 1 / 33 / 28.210 | 1 / 33 / 27.702 |
| organize / particle-radius | scene | 1 / 22 / 32.626 | 1 / 27 / 28.009 | 1 / 27 / 27.533 |
| organize / collapse-appearance | dense | 1 / 24 / 32.079 | 1 / 38 / 27.313 | 1 / 38 / 27.011 |
| organize / motion-first | landing | 1 / 26 / 32.146 | 2 / 419 / 56.472 | 2 / 419 / 56.912 |
| organize / width-first | messy | 1 / 24 / 32.661 | 2 / 314 / 56.453 | 2 / 314 / 55.992 |
| organize / group-padding | messy | 1 / 24 / 32.851 | 2 / 460 / 55.603 | 2 / 460 / 56.553 |
| organize / merge-layout | messy | 1 / 31 / 33.396 | 2 / 341 / 55.937 | 2 / 341 / 56.657 |
| organize / split-colors | messy | 1 / 26 / 32.837 | 2 / 504 / 56.686 | 2 / 504 / 56.017 |
| organize / split-shadow | dense | 1 / 32 / 33.657 | 2 / 864 / 55.744 | 2 / 864 / 56.360 |
