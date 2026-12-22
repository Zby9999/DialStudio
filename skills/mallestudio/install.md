# Set up MalleStudio

1. **Run `npx mallestudio init` in the project root.** For a local archive use `npx --package <tgz> mallestudio init --package <tgz>` with the absolute archive path. For a nested project, pass its directory after `init`.

   Init wires the Vite plugin, wraps the Next.js config or adds the vendored browser build to plain HTML. It creates `dialstudio/works/default/`, copies the Skill to `.agents/skills/mallestudio/` and `.claude/skills/mallestudio/`, and updates a marked pointer in the target’s `AGENTS.md`. Open that directory as the workspace. Use `--no-skill` to leave agent files alone. Run `mallestudio install-skill --project` to refresh just those files.

2. **Check for exit code 0.** Init starts a temporary server, checks the Workbench and stops it. Use `--no-start` to skip this check. On `error: init stopped at <step>`, fix the cause and rerun. Completed steps stay in place. A repeat should report `already set up: nothing changed`.

   | Step | Usual cause | Fix |
   | --- | --- | --- |
   | `detect` | Wrong directory or upstream DialKit | Check the root or use `mallestudio migrate` for DialKit |
   | `install` | Package manager failed | Check its output and the archive path |
   | `wire` | Unsupported config shape | Apply the edit printed by init |
   | `skill` | Conflicting Skill or instructions | Preserve existing files and inspect the conflict. Use `--no-skill` for manual setup |
   | `workbench` | Dev server failed | Install missing dependencies or fix the reported startup error |

3. **Start the command on the `done:` line from the target directory.** Keep it running and give the user the printed **Workbench** URL ending in `/__dialstudio`, including any Vite base path. The bare `/` opens only the page. Check the sidebar in the host and content inside `iframe[data-dialstudio-stage]`. Browser references inside it have a frame prefix. Leave frame detection to the library. An empty sidebar is expected before [adding a Subject](SKILL.md#adding-a-control).

4. **Run `mallestudio doctor --url <printed-workbench-url>`.** Include the base path. Without a URL, the report warns that connectivity is unchecked, including after `init --no-start`. Resolve errors and repeat. Global Skill warnings are optional when the project copies are current.

If a page needs to hide its own navigation inside the Stage or a preview, use `DialKit.isInWorkbench()` in plain HTML or import `isInWorkbench` from `mallestudio` or `mallestudio/vanilla`. It returns false on standalone pages, on the server and in production. Register Subjects in either context.

## Studio and Stage

For eight independent optical plates, declare eight Works. Here are two entries for a shared renderer that reads the `plate` query parameter. Put the manifest in `dialstudio/studio.json` and use same-origin URLs including any base path.

```json
{
  "works": [
    { "id": "prism", "title": "Prism", "url": "/?plate=prism", "aspect": "3:4" },
    { "id": "cobalt", "title": "Cobalt", "url": "/?plate=cobalt", "aspect": "3:4" }
  ]
}
```

Compare in Multiview. Open `/__dialstudio?work=prism` and use `mallestudio list --work prism`. Keep the same `--work` on edits. Each Work has independent files in `dialstudio/works/<id>/`. Use [Variants](SKILL.md#guide-a-variants-session) to explore styles of Prism.

Declare the page’s fixed width-to-height ratio in the page itself. In React call `useStageAspect("3:4")` from `mallestudio` inside the component. With the plain browser build use the global below. A bundled vanilla page imports `setStageAspect` from `mallestudio/vanilla`.

```js
const aspect = DialKit.setStageAspect("3:4");
// When the page no longer needs this ratio, call aspect.destroy().
```
