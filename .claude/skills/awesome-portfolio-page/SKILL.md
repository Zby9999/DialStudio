---
name: awesome-portfolio-page
description: Interview one case-study slot at a time, then write the copy the user kept.
disable-model-invocation: true
argument-hint: "brief | body | new-page"
---

# Awesome portfolio page

One project, one **slot** at a time. The reader **scans**. Copy stays in the **record** until the user asks to write.

Portfolio copy is Chinese unless the existing page is English. Match the page.

Slot tests: [scan-rules.md](scan-rules.md)

## Contract


| Word           | Meaning                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------- |
| **brief**      | Homepage card one-liner (简述). Not the case-page opening.                                                      |
| **body**       | Case-study prose on the project page (正文).                                                                    |
| **hook**       | Case-page opening: concept, role, outcome. Stands alone.                                                      |
| **scan**       | Default read. Headings and the opening carry the point.                                                       |
| **layer-cake** | Body cut into descriptive headings.                                                                           |
| **slot**       | One rung of the ladder. Only this rung is in play.                                                            |
| **clue**       | This turn: what the page and **record** already show, plus 1–3 questions that lock this **slot**'s direction. |
| **candidate**  | One draft for this **slot**, after direction is confirmed.                                                    |
| **record**     | Slots the user **keep**s. The only copy that may be written to files.                                         |


Verdicts: `keep` / `revise`. No verdict → the **slot** stays open.

## Ladder

`brief`: `brief`

`body`: `hook` → `problem` → `concept` → `evidence` → `iteration` → `artifact` → `outcome`

`new-page`: `hook` → `brief` → `problem` → `concept` → `evidence` → `iteration` → `artifact` → `outcome`

Skip a **slot** only if the user says to skip it.

## Resume

Read the card and/or project page if they exist.

Name the branch (`brief` | `body` | `new-page`). If missing, ask. `new-page` when the project page does not exist yet.

Name the current **slot**: first ladder rung not in the **record**. Restate the **record** or `none`.

**Done when:** branch, current **slot**, and **record** are stated.

## Clue

Run when this **slot** has no confirmed direction.

List clues from the page and the **record**. Mark missing facts `gap`. Page-known facts are clues.

Ask 1–3 questions that would change this **slot**'s angle. Same message as the clues.

**Done this turn when:** every copy-changing unknown is a `gap` already asked, a clue, or in the **record**; questions are in chat; waiting for direction.

Direction is confirmed when the user answers or agrees the angle. Then **Candidate**.

## Candidate

Run when direction is confirmed and this **slot** is not in the **record**.

Read [scan-rules.md](scan-rules.md) for this **slot**. One draft. Ask `keep` or `revise`.

**Done this turn when:** the draft is in chat; a verdict is requested; files unchanged.

`revise` → stay on this **slot** (`Clue` if the angle moved, else a new **candidate**).

`keep` → put the draft in the **record**. Next **slot** starts on **Clue**. Stop there this turn.

After the last **slot** is in the **record**, ask whether to write.

## Write

Run when the user asks to write.

Write only the **record**. Apply every rule in [scan-rules.md](scan-rules.md) for those slots.

**Done when:** files match the **record**; each written **slot** passes its test in scan-rules.