# Releasing mallestudio

See the [README](../README.md) for project setup. The first release is `mallestudio@0.1.0` under MIT.

Publish the public, unscoped `mallestudio` package from a reviewed commit of [this fork](https://github.com/Zby9999/DialStudio). Follow the same steps for the first release and every update. The maintainer signs in to npm personally and confirms the first publication. Keep passwords, tokens and one-time codes out of the repository and agent conversations.

## Verify a candidate

Use one shell from the repository root. Start with a clean release checkout. A separate checkout keeps local tuning out of the release. Never reset or stash the showcase's tuned files. Check the intended commit and version before building. For an update, put the new version in both package files through a reviewed change first.

```sh
git status --short
commit=$(git rev-parse HEAD)
echo "$commit"
registry=https://registry.npmjs.org/
version=$(node -p "require('./package.json').version")
npm view mallestudio versions maintainers repository --json --registry="$registry"
```

For the first release a registry 404 is expected if the name has no public package. Confirm the registry and inspect the error before continuing. A 404 alone cannot establish name availability. Stop if a different maintainer has the name or the version is already public. Published name and version pairs cannot be reused. See [npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish/).

Use Node 24, npm 11 and Google Chrome for [the full suite](../CONTRIBUTING.md#tests). The packed test installs offline. Populate the npm cache from the Next.js fixture in a temporary folder on a new machine. Run the checks explicitly when shipping a tarball. The full suite builds the package. Pack that build once and keep the archive outside the checkout.

```sh
set -e
out=$(mktemp -d)
mkdir "$out/next"
cp scripts/fixtures/next-host/package.json "$out/next/"
npm install --prefix "$out/next" --ignore-scripts --no-audit --no-fund
npm ci
npm run typecheck
unset DIALKIT_SKIP_BUILD
npm run build
npm test
npm run test:ui:gates
npm pack --dry-run
npm pack --ignore-scripts --json --pack-destination "$out" > "$out/pack.json"
archive="$out/mallestudio-$version.tgz"
test -s "$archive"
tar -tzf "$archive"
node scripts/test-init-packed-browser.mjs "$archive"
npm publish "$archive" --dry-run --registry="$registry" --access public --tag latest --json > "$out/dry-run.json"
expected=$(node -p "require(process.argv[1])[0].integrity" "$out/pack.json")
echo "$expected"
```

Reject anything outside `dist/`, the three files in `skills/mallestudio/`, `README.md`, `LICENSE` and `package.json`. Check that the CLI is `mallestudio` and that the build has no imports from the old package. The browser check installs the exact archive, compares those files byte for byte with the checkout, checks the CLI link and sets up fresh Vite, Next.js and plain HTML projects. It repeats `init` and opens each workbench in Chrome. Passing the archive also runs migration, Skill installation, eval checker and production tests against the installed files. Confirm the same version, public access, tag and integrity in the dry run. Keep the commit, archive path and integrity together for approval. Rebuild and repeat the checks after any change.

## Confirm and publish

The maintainer runs `npm login --registry=https://registry.npmjs.org/` and checks the account with `npm whoami --registry=https://registry.npmjs.org/`. Follow [npm's public package instructions](https://docs.npmjs.com/creating-and-publishing-unscoped-public-packages/) for authentication. The maintainer completes any additional authentication directly with npm.

Before the first upload, get the maintainer's explicit confirmation of the name, version, registry, public access, tag and tested archive. Use the exact tarball and verify its integrity again in the same shell.

```sh
(
  set -eu
  test "$registry" = https://registry.npmjs.org/
  test -s "$archive"
  test "$archive" = "$out/mallestudio-$version.tgz"
  actual=$(node -p "'sha512-' + require('node:crypto').createHash('sha512').update(require('node:fs').readFileSync(process.argv[1])).digest('base64')" "$archive")
  test -n "${actual:-}" && test "$actual" = "${expected:-}" && npm publish --access public "$archive" --registry="$registry" --tag latest
)
```

If the upload is interrupted, check the registry before trying again. A successful dry run alone leaves the release pending.

## Verify the public install

Check both the version and the `latest` tag. Download the registry copy for the same three-host test while the verified build is still present.

```sh
set -e
test "$(npm view "mallestudio@$version" dist.integrity --registry="$registry")" = "$expected"
test "$(npm view mallestudio dist-tags.latest --registry="$registry")" = "$version"
mkdir -p "$out/published"
npm pack "mallestudio@$version" --registry="$registry" --pack-destination "$out/published"
cmp "$archive" "$out/published/mallestudio-$version.tgz"
node scripts/test-init-packed-browser.mjs "$out/published/mallestudio-$version.tgz"
```

Finally follow the [Skill installation flow](../skills/mallestudio/install.md) in a new project with an empty npm cache. Use the public latest tag and confirm that the installed version matches the candidate. Run the usual Skill command again with the installed package.

```sh
demo=$(mktemp -d)
(
  cd "$demo"
  export npm_config_registry="$registry"
  export npm_config_cache="$out/clean-cache"
  npm init -y
  npm install -D vite
  npm pkg set scripts.dev=vite
  printf '%s\n' '<!doctype html><title>Release check</title><main>Hello Dialstudio</main>' > index.html
  npx mallestudio@latest init
  npm ls "mallestudio@$version" --depth=0
  npx --yes mallestudio init
  npm run dev
)
```

Open the printed Workbench URL in Chrome. Check that the stage shows “Hello Dialstudio”, the CLI check passed and the second `init` left the project unchanged. This minimal site has no Subjects yet. The three-host test above covers a real control and its Subject file. Stop the dev server and record the registry version, integrity and verification results in the release issue. Keep the issue open if any step is still pending.

## Tag the verified commit

After the public smoke test passes, create an annotated tag on the commit recorded above. Review the generated GitHub Release notes and include the npm version and verification results.

```sh
git tag -a "v$version" "$commit" -m "mallestudio $version"
git push origin "refs/tags/v$version"
gh release create "v$version" --repo Zby9999/DialStudio --verify-tag --title "mallestudio $version" --generate-notes --draft
```

Publish the reviewed draft on GitHub and link it from the release issue.
