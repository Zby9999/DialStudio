# Dialstudio

A personal hard fork of DialKit 2.3.0. Read `GLOSSARY.md` for the vocabulary and `docs/adr/` for the decisions that shape it before changing anything.

## Language

- GitHub issues (including specs and tickets) are written in Chinese.
- Everything else is written in English: pull request titles and descriptions, commit messages, branch names, code comments, CLI messages, and repository docs (`README.md`, `docs/`, `GLOSSARY.md`, ADRs).
- Labels shown in the sidebar are product data, not prose: controls, Sections and options default to Chinese; Subject labels are English (see `GLOSSARY.md`).

## The user's tuned values

The `values` in `showcase/dialstudio/works/**` are values the user tuned in the workbench. Agents never write, swap, restore, `git checkout`, `git restore` or `git stash` those files, to run tests or for any other reason. Tests only read them and take the values as last committed (`scripts/lib/committed-subject.mjs`). Change a Subject's structure only through the `mallestudio` CLI. Making tuned values the defaults (`npm run appearance:save`) needs the user's consent.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues on `Zby9999/DialStudio` (this fork, not upstream `joshpuckett/dialkit`). See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, unchanged. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

Run `npm run test:ui:gates` for the built workbench browser gates. They fail closed on missing metrics, browser errors or any shift above `CLS = 0`.
