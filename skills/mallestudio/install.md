# Installing Dialstudio in a project

For "装上 Dialstudio" (set Dialstudio up) in a project. Do these in order.

1. **Run init** from the project's root folder:

   ```sh
   npx mallestudio init
   ```

   Before the package is on npm, give the packed package the user has: `npx --package <tgz> mallestudio init --package <tgz>`, `<tgz>` being the absolute path of `mallestudio-<version>.tgz`. Done when it ends with `done:` and exit code 0.

   It detects Vite, Next.js or a site without a bundler (an `index.html`), installs the package (with `motion` for React) or, without a bundler, copies the browser build into `vendor/mallestudio/`; adds `dialkit()` to the Vite config, wraps the Next.js config in `withDialKit(…)`, or puts the script and stylesheet tags in `index.html`; creates `dialstudio/works/default/`; starts the dev server, fetches the workbench and the page, and stops it. A `-` line is a step that was already done: running init again is safe. `already set up: nothing changed` means the project needed nothing.

2. **On `error: init stopped at <step>: <reason>`**, fix the cause the reason names and run init again; the steps before it stay done.

   | Step | Usual cause | Fix |
   | --- | --- | --- |
   | `detect` | Not the project's root, or a DialKit project | `cd` to the folder with `package.json` or `index.html`; a DialKit project moves with `mallestudio migrate` |
   | `install` | The package manager failed (shown below the line) | Fix what its output says; before publication, pass `--package <tgz>` |
   | `wire` | A config init cannot read | Make the edit the message gives by hand, then run init again |
   | `workbench` | Dependencies not installed, or the dev server failed (its last output is shown) | Install the dependencies, fix the dev server's own error |

3. **Open it for the user.** Start the dev server with the command on init's `done:` line (in the background: it runs until stopped) and give the user the `Workbench:` address it prints. The workbench opens at `/__dialstudio`, under the configured base path for Vite. Done when the user has the address and the server is running.

The page has no Subjects yet: the sidebar says so until the first one is added. Continue with [Adding a control](SKILL.md#adding-a-control) when the user asks for one.
