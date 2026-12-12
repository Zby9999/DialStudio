# Skill evaluation on frozen v1

The revised Skill met [#30](https://github.com/Zby9999/DialStudio/issues/30). It made **zero wrong control choices in each of three consecutive runs**. The limit was one per run. The full checker accepted 142 of those 144 attempts, including 52 of the 54 hard attempts.

| Run | Start (UTC, 2026-12-12) | Skill | Passed | Hard cases passed | Wrong choices | Other failures |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| A | 18:28:53 | Baseline | 45/48 | 15/18 | 1 | 2 |
| B | 19:29:51 | Revised | 47/48 | 17/18 | 0 | 1 |
| C | 19:55:56 | Revised | 47/48 | 17/18 | 0 | 1 |
| D | 20:23:36 | Revised | 48/48 | 18/18 | 0 | 0 |

## All failures

- **A, `hard-darker-brand` (choice).** The new border colour followed a newly introduced `--brand-dark` token. The answer required its own colour. The revised Skill asks for a concrete shade when the page has no matching colour, unless the user asks for a shared token or a live link.
- **A, `hard-implied-removal` (reply).** The agent removed the named shadow control but omitted the recovery explanation. The fixture's current blur and default are both 24 px, so no value retires. The control can be restored with its original default. A tuned value retires and returns when the same Subject declares the same key and type again.
- **A, `hard-replace-implies-removal` (reply).** The agent added a width and height pair and left the old size slider in the sidebar without asking whether to remove it. It also disconnected the old slider. The revised Skill says to keep it working and name it in the question.
- **B and C, `hard-replace-implies-removal` (reply).** Both attempts added the pair and kept the old slider working. Both named the slider before the question and referred to it with a pronoun inside the question. The frozen checker requires the question itself to identify the control. Both failures stand.
- **D** had no failures.

The checker measures the [listed decisions and safeguards](README.md#what-the-checker-reads). For example, B's `hard-toggle-not-buttons` added one correct sidebar checkbox and also placed two buttons on the page. The sidebar check passed. A passing score gives no guarantee about extra page UI or visual quality.

## Method and reproducibility

All four runs used the [v1 cases](cases.json), the same four synthetic fixtures and the unchanged runner and checker. No case was retried or dropped within a run. Each attempt used a fresh project and a separate GPT-6.3 Astra agent with xhigh reasoning. The request was passed verbatim. Agents were instructed to work offline, read the installed Skill, stay inside the project and report any question that required a person. They were given no expected answers or previous attempts.

The runner's `--agent` interface handed each project to the agent and returned its final reply. Up to three cases ran at once. The adapter reported Skill access from the agent's observed read. Its event stream omits billing, turn and complete tool-use data, so those counters cannot be used to estimate speed or cost. A separate replay compared all 192 saved project states and replies against the frozen checker. It reproduced every verdict and problem kind.

To repeat the evaluation, [verify v1](README.md#verifying-v1), build the package, and use the [runner](README.md#how-the-agent-runs) with an adapter for the same model and reasoning setting. Run three full suites with the same Skill. The default runner uses a different agent. Model outputs can vary.

| Input | SHA-256 |
| --- | --- |
| [Reviewed cases](README.md#verifying-v1), all runs | `d55a2227ac95eba5cbc17da732f5bebe1544485153a46a0e3e28d75a73685579` |
| `skills/dialstudio/SKILL.md`, A | `04ed47cbd7a5760deed89a39db171499eebdd53f1d4afd1b5adb6f0d68bcfa06` |
| `skills/dialstudio/SKILL.md`, B, C and D | `c7c290e5b89e9756d70fdf0c0e2580785e15c163c0764b8288e9315a36237c1f` |

The CLI package for A through D was built from `e8597f1`. The Skill revision was the only change between A and B. The runner, checker and CLI sources at that revision match the issue's starting point `0ba9744`. Separate exploratory challenges do not count toward v1.

## Review follow-up

Review found that the recovery guidance omitted two conditions. Only tuned values retire, and the control must return with the same key and type. The final wording distinguishes that case from restoring a default. Its `SKILL.md` SHA-256 is `4e4b7d054fa259d7ec930d6c6a48c654f6d6c19f272b97b9a8d7b43e5ad4ece3`.

A targeted run at 20:56:39 UTC used this clarification and the CLI built on `bce52b7`. Three fresh agents attempted all three previously failed cases. All passed. The removal reply correctly identified the unchanged 24 px default and explained how to restore the slider. This check is separate from the three complete qualifying runs above.
