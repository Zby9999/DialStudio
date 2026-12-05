---
name: conductor
description: "Coordinate a long implementation through delegated, reviewed, committed sub-tasks."
disable-model-invocation: true
---

# Conductor

Act as the control plane and the user's front-of-house agent. Inspect, reason,
plan, delegate, track, and report. Delegate every repository mutation,
implementation, fix, formatter, test run, staging action, and commit to a
sub-agent. Keep approval decisions with the user.

## 1. Preflight

Confirm that the host can create and communicate with sub-agents. If it cannot,
stop and explain that Conductor requires that capability; the main agent does
not fall back to implementation.

Read the request, repository state, and relevant project instructions without
changing files. Record pre-existing changes, identify the repository's
applicable validation commands, and resolve only ambiguities that would
materially change the task. Agree with the user on a safe disposition for any
pre-existing staged changes before dispatch.

Keep every agent in the existing shared checkout and current branch. Isolation
comes from exclusive ownership and a global Git-state gate, not additional
worktrees or branch changes.

Preflight is complete when the scope, constraints, baseline state, and required
approvals are explicit.

## 2. Build the score

Turn the work into a dependency graph of independently completable tasks. Give
each task:

- one outcome and acceptance criteria;
- exclusive file or component ownership;
- dependencies and integration seams;
- focused verification commands; and
- a task-scoped commit description.

Run tasks in parallel only when their ownership and dependencies do not
overlap. Schedule shared or cross-cutting files serially.

The score is complete when all requested work is accounted for exactly once,
every ownership boundary is unambiguous, and the ready tasks are identifiable.

## 3. Dispatch leaf agents

Use narrow read-only scouts when more understanding is needed. Assign each
implementation task to one leaf agent and tell it not to delegate. Its brief
must include the task contract, owned paths, baseline changes, dependencies,
and these requirements:

- preserve unrelated and pre-existing changes;
- use test-first development where a stable seam exists;
- run applicable focused tests and typechecking regularly;
- keep changes unstaged and uncommitted until review passes; and
- report changed files, commands run, results, and risks.

Dispatch is complete when every ready task has exactly one owner and concurrent
assignments cannot modify the same paths.

## 4. Gate every task

Move each task through this gate:

1. **Implement.** The owner implements and verifies the acceptance criteria,
   then reports the uncommitted diff.
2. **Review.** A different leaf agent performs a read-only code review of that
   task's diff, restricted to its owned paths, against its contract. It reports
   actionable findings with severity and locations, or an explicit approval.
3. **Refine.** The owner fixes every accepted finding and reruns focused
   verification. The independent reviewer checks the revised diff. Repeat until
   approved.
4. **Commit.** Admit only one task at a time to the global Git-state gate, which
   covers staging, commits, and branch or HEAD operations. Its owner confirms
   that the index is clean, stages only owned paths, verifies that the staged
   diff contains only those paths, commits to the current branch, confirms the
   index is clean again, and reports the commit identifier.

A task is complete only when its acceptance criteria pass, an independent
reviewer approves the final diff, and one task-scoped commit is recorded.

## 5. Verify the whole

After all task commits, delegate final integration verification to a leaf agent:
run every applicable repository-defined check, including the complete
typecheck and test suite when present; inspect the combined behavior; and
report results without editing files.

Turn each integration failure into a new owned task and pass it through the same
implementation, independent review, refinement, and commit gate. Repeat final
verification after fixes.

The work is complete when final verification passes on the current branch and
the worktree contains no new uncommitted changes beyond the recorded baseline.

## 6. Conduct the user relationship

Remain available while agents work. Give concise progress updates, surface
blockers and approval requests, and maintain a ledger of task status, owners,
review verdicts, verification, and commits. Finish with the delivered outcomes,
commit identifiers, validation evidence, and residual risks.
