// Build isolated browser fixtures against the packaged adapters after npm run build.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const root = process.cwd();
const require = createRequire(path.join(root, "package.json"));
const { build } = require("esbuild");
const out = path.resolve(
  process.env.DIALKIT_FIXTURE_DIR || ".toolbar-fixtures",
);
fs.mkdirSync(out, { recursive: true });
const config = `{ title: 'Original', amount: [10, 0, 100] }`;
const entries = {
  react: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {DialRoot,useDialKit} from 'dialstudio'; function App(){useDialKit('Fixture',${config},{id:'fixture'});return React.createElement(DialRoot,{defaultOpen:true,theme:'light'});}createRoot(document.getElementById('app')).render(React.createElement(App));`,
  vanilla: `import {createDialKit,createDialRoot} from 'dialstudio/vanilla';createDialKit('Fixture',${config},{id:'fixture'});createDialRoot({defaultOpen:true,theme:'light'});`,
};
const timelineConfig = `{ enter: { at: 0, duration: 0.5, from: { opacity: 0 }, to: { opacity: 1 } } }`;
for (const name of ["react", "vanilla"]) {
  let source = entries[name]
    .replaceAll(config, timelineConfig)
    // Timelines are not Subjects: they keep their declaration as it was (no key needed).
    .replaceAll(",{id:'fixture'}", "")
    .replaceAll("DialRoot", "DialTimeline")
    .replaceAll("useDialKit", "useDialTimeline")
    .replaceAll("createDialKit", "createDialTimeline");
  if (name === "vanilla")
    source = source
      .replace("createDialTimeline({", "createDialTimelineRoot({")
      .replace(
        "createDialTimeline,createDialTimeline}",
        "createDialTimeline,createDialTimelineRoot}",
      );
  entries[name + "-timeline"] = source;
  // Boolean controls next to a text control, so a test can Tab from one to the other.
  entries[name + "-checkbox"] = entries[name].replaceAll(
    config,
    `{ title: 'Original', visible: true, muted: false }`,
  );
}
for (const [name, entry] of Object.entries(entries)) {
  const contents = entry.replaceAll(
    "theme:'light'",
    "theme: new URLSearchParams(location.search).get('theme') || 'light'",
  );
  await build({
    stdin: { contents, resolveDir: out, sourcefile: name + "-entry.js" },
    outfile: path.join(out, name + ".js"),
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["browser"],
    nodePaths: [path.join(root, "node_modules")],
    alias: Object.fromEntries(
      ["store", "vanilla", "timeline"]
        .map((n) => ["dialstudio/" + n, path.join(root, "dist", n, "index.js")])
        .concat([["dialstudio", path.join(root, "dist/index.js")]]),
    ),
    define: { "process.env.NODE_ENV": '"development"' },
    logLevel: "error",
  });
  fs.writeFileSync(
    path.join(out, name + ".html"),
    `<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><h1>${name}</h1><div id="app"></div><script type="module" src="${name}.js"></script></body></html>`,
  );
}
fs.copyFileSync("dist/styles.css", path.join(out, "styles.css"));
console.log(out);
