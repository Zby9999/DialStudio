# Speed benchmark

**Two of nine targets met when the upstream tool reads whole components.** The upstream-to-Dialstudio token ratios were 13.28× for changing values and 11.74× for organizing with brief replies. With declaration-only reads they fell to 5.582× and 7.221×, leaving 0 of nine targets met. Adding a control took longer than editing its declaration and binding together upstream. [Issue #31](https://github.com/Zby9999/DialStudio/issues/31) sets a 10× target for each metric against DialKit 2.2.1.

**One coordinated request ran 12.04× faster with `batch`** than with the same 13 commands issued separately. That comparison uses Dialstudio on both sides. It is a separate workload. None of the three individual task categories achieved a 10× time improvement.

## Reproduce

After `npm ci`, run `npm run benchmark:speed` for three repetitions of every task, both published releases and the additional checks. The benchmark runs offline with no model, browser or credentials. Run the following for the recorded sample count, including the exact requests and responses, each elapsed time, timings for individual processes in the median run and the verified upstream panels.

```sh
npm run --silent benchmark:speed -- --json --runs 21 > speed-report.json
```

The [test suite](../scripts/test-benchmark-speed.mjs) runs one repetition. A wrong result or inconsistent tool trace fails the benchmark. Timing fluctuations do not fail the tests.

## Individual requests on 2026-12-13

The recorded run predates the `mallestudio` package rename. New traces count one more token for the CLI name in each tool request.

Node v24.21.0 on darwin arm64 (Apple M2 Pro) · 21 runs per task · `o200k_base`

Each triple gives **calls / tool tokens / milliseconds**. Each ratio divides the upstream total by the Dialstudio total. Above 1× favors Dialstudio. A category sums ten independent requests and the median time of each one.

| Category | Version | Dialstudio | Upstream | Ratios | Below 10× |
| --- | --- | ---: | ---: | ---: | --- |
| add | 2.2.1 | 30 / 1960 / 1184.387 | 20 / 4218 / 538.607 | 0.6667× / 2.152× / 0.4548× | calls, tokens, ms |
| add | 2.3.0 | 30 / 1960 / 1184.387 | 20 / 4218 / 539.313 | 0.6667× / 2.152× / 0.4554× | calls, tokens, ms |
| change | 2.2.1 | 10 / 280 / 316.006 | 20 / 3719 / 539.820 | 2× / 13.28× / 1.708× | calls, ms |
| change | 2.3.0 | 10 / 280 / 316.006 | 20 / 3719 / 538.701 | 2× / 13.28× / 1.705× | calls, ms |
| organize | 2.2.1 | 10 / 258 / 317.796 | 16 / 3028 / 432.011 | 1.6× / 11.74× / 1.359× | calls, ms |
| organize | 2.3.0 | 10 / 258 / 317.796 | 16 / 3028 / 432.484 | 1.6× / 11.74× / 1.361× | calls, ms |

### Where the seven gaps come from

- **Calls across all three categories.** Ten independent requests need at least ten calls. The upstream recipes take 20, 20 and 16 calls, so the ceilings are 2× for adding and changing and 1.6× for organizing. A scoped label such as `cta:圆角` lets a change reach its ceiling in one call, even when Card also has a 圆角 control. An add needs three calls for the Skill's layout check, the declaration and the binding. The upstream recipe reads the declaration once and updates both sites in a combined edit.
- **Tokens when adding.** Ten preflight listings account for 850 tokens, ten `add` calls for 747 and the binding edits for 363. The compact listing retains control types, labels, grouping, hints and capacity warnings. Even the requests alone total 872 tokens against a 421-token budget. File sizes, label lengths and how much source the agent knows affect the ratios.
- **Time across all three categories.** To reach 10× the whole request would need to average at most 5.39, 5.40 and 4.32 ms respectively. A single file-tool process already takes about 27 ms here. File-only commands defer source parsing and host setup, and qualified requests load only the named Subjects when possible. Across the ten adds the listing, declaration and binding processes took about 310, 600 and 274 ms. The declaration step also parses the source and checks the new control.

The organizing score uses `--brief` only when success or a full error suffices. The same commands with ordinary replies produced the same files and cost **10 / 343 / 319.908** (8.828× on tokens). Short replies account for part of the gain. Use the normal output when the agent needs a description of the edit.

### What changes when upstream reads less?

We reran every individual request with a file tool that can return only the target DialKit declaration. Each read names the Subject and file. The tool extracts the declaration from the generated fixture, including the whole configuration object. The agent still knows the intended binding site. The four exact edits still skip reading. The test compares the actual edit calls and verified panels between both variants.

| Category | Version | Dialstudio | Upstream, declaration only | Ratios | Below 10× |
| --- | --- | ---: | ---: | ---: | --- |
| add | 2.2.1 | 30 / 1960 / 1184.387 | 20 / 2069 / 539.007 | 0.6667× / 1.056× / 0.4551× | calls, tokens, ms |
| add | 2.3.0 | 30 / 1960 / 1184.387 | 20 / 2069 / 540.748 | 0.6667× / 1.056× / 0.4566× | calls, tokens, ms |
| change | 2.2.1 | 10 / 280 / 316.006 | 20 / 1563 / 542.045 | 2× / 5.582× / 1.715× | calls, tokens, ms |
| change | 2.3.0 | 10 / 280 / 316.006 | 20 / 1563 / 539.412 | 2× / 5.582× / 1.707× | calls, tokens, ms |
| organize | 2.2.1 | 10 / 258 / 317.796 | 16 / 1863 / 431.630 | 1.6× / 7.221× / 1.358× | calls, tokens, ms |
| organize | 2.3.0 | 10 / 258 / 317.796 | 16 / 1863 / 430.887 | 1.6× / 7.221× / 1.356× | calls, tokens, ms |

The narrower read reduces upstream tokens to 1.056× the Dialstudio cost for adding, 5.582× for changes and 7.221× for organizing. The original two token wins depend on read scope. The call ceilings and process startup costs remain.

## Separate requests with more than one edit

### Tidy Card and Banner together

One request organizes the two Subjects into named Sections, orders controls, collapses a Section, shortens a label, sets a hint and changes two values. The [13 steps](../scripts/lib/speed-tasks.mjs) already combine compatible moves and changes. Both versions issue the same steps and return the same full text. The checker compares both final projects with independently specified Sections, metadata and values.

| Dialstudio workflow | Calls / tokens / median ms | p95 ms |
| --- | ---: | ---: |
| Separate commands | 13 / 449 / 417.263 | 423.12 |
| One batch | 1 / 371 / 34.665 | 36.77 |

The ratio of medians was **12.04×**. The paired speedup exceeded 10× in 21 of 21 repetitions, with a minimum of 11.1×. The workflows alternate order. Each p95 is the nearest-rank 95th percentile. Batching saves process starts and repeated file publication. A rejected step leaves every file alone. Only the final values reach the page and they form one undo step. Keep commands separate when intermediate states matter.

A separate cross-check rotated three Dialstudio workflows across 21 runs. The CLI built before this change took 856.35 ms for the same separate commands. The current CLI took 412.82 ms separately and 33.95 ms in one batch. The batch was 25.22× faster than the earlier CLI and 12.16× faster than the current CLI running the commands separately. The smallest paired gain against the earlier CLI was 24.32×. Each run compared the complete replies and final project snapshots. This extra check used the build at `7662a01`, whose source and build configuration match pre-change main `d4a0e34`. It requires that second build and stays outside the single-checkout benchmark.

### Change six components on one page

This additional request changes Hero, Background, CTA, Card, Banner and Panel together. Dialstudio uses one multi-target `set`. A file tool that edits one component at a time takes six reads and six edits. A file tool that supports multiple files can do it with one grouped read and one grouped edit.

| Workflow | Calls / tokens / median ms | p95 ms | Time ratio | Repetitions above 10× |
| --- | ---: | ---: | ---: | ---: |
| Dialstudio | 1 / 97 / 34.182 | 36.05 | — | — |
| 2.2.1 | 12 / 2125 / 325.331 | 330.69 | 9.518× | 2 / 21 |
| 2.3.0 | 12 / 2125 / 325.393 | 332.83 | 9.519× | 2 / 21 |
| 2.2.1 grouped | 2 / 2464 / 54.419 | 57.34 | 1.592× | 0 / 21 |
| 2.3.0 grouped | 2 / 2464 / 56.103 | 60.03 | 1.641× | 0 / 21 |

The speedup with separate file calls varies between runs. Giving the upstream tool grouped operations removes most of that time difference. Neither supplemental request counts toward the 30-task score.

## Persistence and other checks

All ten value changes persisted with **zero extra agent calls**. Reopening the files showed unchanged defaults and source. When the user chooses **Save changes** in the sidebar, the [browser test](../scripts/test-save-browser.mjs) verifies the source and defaults update with zero agent commands. Asking an agent to perform [Save](../GLOSSARY.md) explicitly took one `mallestudio save hero` call. The source default became 64 and the current value stayed at 64.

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
| add / title-spacing | landing | 3 / 185 / 120.185 | 2 / 335 / 54.577 | 2 / 335 / 53.675 |
| add / title-text | landing | 3 / 179 / 121.192 | 2 / 335 / 53.630 | 2 / 335 / 54.344 |
| add / card-padding | landing | 3 / 213 / 120.023 | 2 / 428 / 53.552 | 2 / 428 / 53.402 |
| add / card-opacity | landing | 3 / 219 / 120.915 | 2 / 431 / 54.022 | 2 / 431 / 54.363 |
| add / cta-ink | landing | 3 / 179 / 120.092 | 2 / 259 / 53.577 | 2 / 259 / 54.148 |
| add / cta-disable | landing | 3 / 169 / 119.955 | 2 / 236 / 54.462 | 2 / 236 / 54.129 |
| add / glow-opacity | landing | 3 / 209 / 120.047 | 2 / 399 / 53.903 | 2 / 399 / 52.916 |
| add / panel-margin | dense | 3 / 313 / 115.179 | 2 / 724 / 53.626 | 2 / 724 / 54.265 |
| add / particle-color | scene | 3 / 151 / 113.058 | 2 / 533 / 53.786 | 2 / 533 / 54.237 |
| add / camera-rotation | scene | 3 / 143 / 113.741 | 2 / 538 / 53.471 | 2 / 538 / 53.834 |
| change / card-width | landing | 1 / 24 / 32.797 | 2 / 373 / 53.568 | 2 / 373 / 54.669 |
| change / cta-radius | landing | 1 / 26 / 31.185 | 2 / 192 / 54.274 | 2 / 192 / 54.121 |
| change / card-tint | landing | 1 / 36 / 31.405 | 2 / 382 / 54.003 | 2 / 382 / 53.443 |
| change / cta-token | landing | 1 / 32 / 31.435 | 2 / 186 / 53.276 | 2 / 186 / 54.285 |
| change / hero-subtitle | landing | 1 / 35 / 31.392 | 2 / 294 / 53.873 | 2 / 294 / 53.422 |
| change / hide-avatar | messy | 1 / 24 / 31.671 | 2 / 388 / 54.150 | 2 / 388 / 53.874 |
| change / banner-height | messy | 1 / 24 / 31.208 | 2 / 276 / 54.482 | 2 / 276 / 53.223 |
| change / shadow-spread | dense | 1 / 27 / 31.669 | 2 / 668 / 53.980 | 2 / 668 / 54.170 |
| change / particle-count | scene | 1 / 24 / 31.433 | 2 / 478 / 54.100 | 2 / 478 / 53.709 |
| change / camera-zoom | scene | 1 / 28 / 31.811 | 2 / 482 / 54.113 | 2 / 482 / 53.787 |
| organize / rename-section | messy | 1 / 27 / 31.443 | 1 / 28 / 26.624 | 1 / 28 / 26.649 |
| organize / shorten-label | messy | 1 / 22 / 31.524 | 1 / 33 / 26.759 | 1 / 33 / 26.667 |
| organize / particle-radius | scene | 1 / 22 / 31.812 | 1 / 27 / 26.342 | 1 / 27 / 26.936 |
| organize / collapse-appearance | dense | 1 / 24 / 31.253 | 1 / 38 / 27.408 | 1 / 38 / 26.938 |
| organize / motion-first | landing | 1 / 26 / 31.430 | 2 / 419 / 53.818 | 2 / 419 / 53.763 |
| organize / width-first | messy | 1 / 24 / 31.466 | 2 / 314 / 53.923 | 2 / 314 / 53.834 |
| organize / group-padding | messy | 1 / 24 / 32.064 | 2 / 460 / 54.113 | 2 / 460 / 54.153 |
| organize / merge-layout | messy | 1 / 31 / 32.163 | 2 / 341 / 55.148 | 2 / 341 / 54.757 |
| organize / split-colors | messy | 1 / 26 / 32.240 | 2 / 504 / 53.751 | 2 / 504 / 54.375 |
| organize / split-shadow | dense | 1 / 32 / 32.401 | 2 / 864 / 54.126 | 2 / 864 / 54.412 |
