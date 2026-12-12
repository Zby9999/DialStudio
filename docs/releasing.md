# Releasing Dialstudio

Publish the public, unscoped `dialstudio` package from a reviewed commit of [this fork](https://github.com/Zby9999/DialStudio). Follow the same steps for the first release and every update. The maintainer signs in to npm personally and confirms the first publication. Keep passwords, tokens and one-time codes out of the repository and agent conversations.

## Verify a candidate

Use one shell from the repository root. Start with a clean release checkout. A separate checkout keeps local tuning out of the release. Never reset or stash the showcase's tuned files. Check the intended commit and version before building. For an update, put the new version in both package files through a reviewed change first.

```sh
git status --short
git rev-parse HEAD
registry=https://registry.npmjs.org/
version=$(node -p "require('./package.json').version")
npm view dialstudio versions maintainers repository --json --registry="$registry"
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
npm test
npm pack --ignore-scripts --json --pack-destination "$out" > "$out/pack.json"
archive="$out/dialstudio-$version.tgz"
test -s "$archive"
tar -tzf "$archive"
node scripts/test-init-packed-browser.mjs "$archive"
npm publish "$archive" --dry-run --registry="$registry" --access public --tag latest --json > "$out/dry-run.json"
node -p "require(process.argv[1])[0].integrity" "$out/pack.json"
```

Check the file list for the build, three Skill files, README, licence and package manifest. The browser check installs the exact archive, compares those files byte for byte with the checkout, checks the CLI link and sets up fresh Vite, Next.js and plain HTML projects. It repeats `init` and opens each workbench in Chrome. Confirm the same version, public access, tag and integrity in the dry run. Keep the commit, archive path and integrity together for approval. Rebuild and repeat the checks after any change.

## Confirm and publish

The maintainer runs `npm login --registry=https://registry.npmjs.org/` and checks the account with `npm whoami --registry=https://registry.npmjs.org/`. Follow [npm's public package instructions](https://docs.npmjs.com/creating-and-publishing-unscoped-public-packages/) for authentication. The maintainer completes any additional authentication directly with npm.

Before the first upload, get the maintainer's explicit confirmation of the name, version, registry, public access, tag and tested archive. Use the exact tarball and verify its integrity again in the same shell.

```sh
(
  set -eu
  test "$registry" = https://registry.npmjs.org/
  test -s "$archive"
  test "$archive" = "$out/dialstudio-$version.tgz"
  expected=$(node -p "require(process.argv[1])[0].integrity" "$out/pack.json")
  actual=$(node -p "'sha512-' + require('node:crypto').createHash('sha512').update(require('node:fs').readFileSync(process.argv[1])).digest('base64')" "$archive")
  test -n "${actual:-}" && test "$actual" = "${expected:-}" && npm publish "$archive" --registry="$registry" --access public --tag latest
)
```

If the upload is interrupted, check the registry before trying again. A successful dry run alone leaves the release pending.

## Verify the public install

Check both the version and the `latest` tag. Download the registry copy for the same three-host test while the verified build is still present.

```sh
set -e
test "$(npm view "dialstudio@$version" dist.integrity --registry="$registry")" = "$expected"
test "$(npm view dialstudio dist-tags.latest --registry="$registry")" = "$version"
mkdir -p "$out/published"
npm pack "dialstudio@$version" --registry="$registry" --pack-destination "$out/published"
cmp "$archive" "$out/published/dialstudio-$version.tgz"
node scripts/test-init-packed-browser.mjs "$out/published/dialstudio-$version.tgz"
```

Finally follow the [Skill installation flow](../skills/dialstudio/install.md) in a new project with an empty npm cache. Pin the first command to the published version so an older global CLI cannot silently set up the project. Run the usual Skill command again with the installed package.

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
  npx --yes --package="dialstudio@$version" dialstudio init --package "dialstudio@$version"
  npm ls "dialstudio@$version" --depth=0
  npx --yes dialstudio init
  npm run dev
)
```

Open the printed Workbench URL in Chrome. Check that the stage shows “Hello Dialstudio”, the CLI check passed and the second `init` left the project unchanged. This minimal site has no Subjects yet. The three-host test above covers a real control and its Subject file. Stop the dev server and record the registry version, integrity and verification results in the release issue. Keep the issue open if any step is still pending.
