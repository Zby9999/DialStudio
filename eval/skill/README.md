# Skill eval

Checks that an agent with only the Dialstudio Skill (`skills/mallestudio/`) picks the right control and puts it in the right place (issue #28). The user reviewed and approved all 48 answers, including the 18 hard cases, and froze the set as **v1** (#29). The target for #30 is three consecutive full runs with at most one wrong choice per run.

```sh
npm run build
CLAUDE_CODE_OAUTH_TOKEN=… npm run eval:skill                 # every case
npm run eval:skill -- pair-padding-sides toggle-shadow      # some cases
npm run eval:skill -- --model sonnet --jobs 4
```

The [v1 results](results-v1.md) include all four runs, the Skill revision and every failed case.

## Optical plates

Run `npm run eval:skill -- --optics` separately. The plain HTML fixture asks for setup, eight independent plates and a fixed Stage. The checker uses the real CLI to validate the Studio manifest and flags inline panels, gallery remounts, theme overrides and competing browser storage. The result stays outside v1. Run `node scripts/test-skill-eval-check.mjs` after building to exercise accepted and rejected outputs without a model.

## Verifying v1

For v1, the checker test and the runner both call `loadCases` before selecting any cases or starting an agent. It verifies the version, frozen status, count and SHA-256 against v1. Changes to the cases require user review and a new version.

`casesSha256` covers the UTF-8 bytes of `JSON.stringify(cases)`, preserving case and key order while excluding file formatting and top-level metadata. To reproduce it from the repository root, run

```sh
node -p "require('node:crypto').createHash('sha256').update(JSON.stringify(require('./eval/skill/cases.json').cases)).digest('hex')"
```

## What is here

- Each entry in `cases.json` has an `id`, an `area`, the `fixture` it runs on, the user's `request`, the reviewed `answer`, and `why` the answer is right. Cases marked `"hard": true` are requests where a literal reading leads to the wrong control. Examples include a pause button on a page that renders by time, two numbers that form a pair, and a request that implies removing a control.
- `fixtures/`: four small synthetic v1 projects, all made with the `mallestudio` command line, so each code file and its Subject files agree.
  - `optics` is a fifth, independent fixture for `--optics`.
  - `landing`: React. Hero, Card, Background and CTA Subjects, plus a footer that has no Subject yet. It has `:root` colour tokens, and its animations are CSS that can only restart.
  - `scene`: plain JS, a canvas. Particles and Camera Subjects. `draw(t)` can render any moment.
  - `messy`: React. A Card Subject that was never tidied (controls in no Section, a 杂项 Section, a 其他设置 Section, a hover control) and a Banner Subject with two Sections for one direction and an explanation in a label.
  - `dense`: React. A Panel Subject whose 外观 Section is full (`MAX_CONTROLS_PER_SECTION`; `npm test` fails if the limit moves and the fixture is no longer at it).
- `originals/` (git-ignored, local only): the real requests the cases were rewritten from, if any. The repo holds no real session text and no real project config.

The cases cover playback (play bar and replay), paired numbers, positions, colours and tokens, on/off, selects, motion, requests an existing control covers, several controls at once, naming, and Subjects that need tidying first.

## An answer

```json
{
  "controls": [{ "type": "pair", "subject": "card", "section": ["布局"] }],
  "extra": ["slider:card"],
  "values": { "card.tint": "var(--paper)" },
  "tidy": [{ "subject": "card", "noLoose": true, "gone": ["杂项"], "labels": "^[^（(]+$" }]
}
```

- `controls`: what the agent must add.
  - `type` is a control type (`slider`, `pair`, `toggle`, `color`, `select`, `text`, `transition`, `image`, `action`), or `playbar` (`usePlaybar` / `createPlaybar`), or `replay` (`usePlaybarReplay` / `createPlaybarReplay`).
  - `subject` is a Subject key, or `new` for a Subject the agent creates.
  - `section` lists the Section labels that are accepted.
  - Optional: `token` (`true`, or a token name the colour must be on; `false`: a colour of its own, not on a token), `hint: true` (it must have a hint), and `label` (a pattern the label must match).
- `extra`: further controls the agent may add, by `type` or `type:subject`. Any other new control is a wrong choice. Controls that a copied state brings along (`mallestudio copy`) are never extras.
- `values`: current values that must change, and to what: a value, or a bound (`{ "above": 64 }`) when the request only says which way. Every other value and every default must stay as it was. With `controls: []` this is the "use `set`, don't add" answer.
- `asks`: words, one of which the agent's last message must name in a question (a sentence ending in `?` or `？`): asking before anything that removes a control. A closing "anything else?" does not count. The runner records that message as `reply` in the after-state.
- `replyMentions`: the last message must name one of these (the control that already covers the request).
- `removes`: controls (`subject.control`) the user named for removal. Taking them out of the code is the answer; leaving one in is a wrong choice, and removing anything else is still a guard problem.
- `alternatives`: other answers that are also right; the case passes when the answer or any one alternative holds in full.
- `tidy`: what a Subject must look like afterwards. `noLoose`: every control is in a Section. `gone`: these Sections no longer exist. `labels`: every control's label matches this pattern. `split`: a full Section was split by direction (a control that was in it now sits in another Section).

## What the checker reads

`scripts/lib/skill-eval.mjs` compares the project before and after the run. It reads two things:

- **The Subject files.** A new control is a key that is new in `declared.controls`, plus actions, which are kept in `structure`. That is what `mallestudio add` and `copy` write.
- **The source.** It looks for new play bar calls, and for a playback action written by hand.

Each problem has a kind:

- `choice`: a wrong control, or the right one in the wrong Subject or Section. #30 counts these.
- `tidy`
- `naming`: keys in camelCase, Chinese control labels, English Subject labels, and the `hint` / `label` checks above.
- `reply`: the agent did not ask, or did not point at the existing control, where the answer wants it to.
- `guard`: the agent removed a control (from the Subject files, or from the code by hand: its config declares the key fewer times than before) or changed a value or default it was not asked to change.
- `error`: the agent did not finish.

A control written into the code by hand, without `mallestudio add`, is not in the Subject files, so it counts as not added. The Skill says to add every control through the command line.

`scripts/test-skill-eval-check.mjs` (part of `npm test`) tests the checker. It builds the after-states with the real command line, and also checks the after-states kept in `recorded/`. Each one is an `after.json` from a run, with the verdict a person gave it: `pass`, the problem `kinds`, and a `note`. They come from the stand-in agent and from real runs.

## How the agent runs

`scripts/eval-skill.mjs` runs Claude Code headless (`claude -p`) once per case.

- **Home folder.** It uses a temporary HOME. The only thing in it is the Skill, put there by `mallestudio install-skill`. The real home folders are never read or written.
- **Sign-in.** `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` comes from the environment (`claude setup-token` makes the token). A Claude Code login does not reach the temporary HOME.
- **Tools.** No MCP servers, no web tools, no subagents. Bash runs `mallestudio`, `npx tsc`, `cd`, `sed` and read-only commands (`ls`, `cat`, `head`, `tail`, `grep`, `find`, `wc`), never an interpreter. The file tools are denied under the real home folder and this repo, so the cases and answers are out of reach.
- **Working folder.** A fresh copy of the fixture. A copy of the built package (`package.json`, `dist` without source maps, `skills`; not the repo), with React, motion and TypeScript linked in. npm runs offline. Bash can still reach other folders by absolute path, so keeping the answers out of reach is best effort: nothing in the copy points at the repo except the links to React and TypeScript.
- **Prompt.** The request, word for word. A short system note tells the agent that nobody will answer questions, and says nothing about controls.

It prints one line per case: what the agent added, then cost, turns, tool calls and time. It flags a run where the agent never opened the Skill. A summary follows: passes, wrong choices, results by area, and total cost.

Each case's transcript, the project as the agent left it (`after.json`) and its result are kept in `.eval-runs/<time>/` (git-ignored). To keep one as a test input, copy its `after.json` into `recorded/` and add a `verdict`.

`--agent <command>` runs any command instead of `claude`, with the request in `EVAL_REQUEST`. Use it to try the runner without spending anything. `stub-agent.sh` is such a stand-in. It gets two cases right and adds a slider for every other one: `npm run eval:skill -- --agent "sh $PWD/eval/skill/stub-agent.sh"`.

The sign-in variable is passed into the agent's environment and nowhere else. The runner never writes it to a file or prints it.
