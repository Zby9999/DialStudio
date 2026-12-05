# Hard-fork DialKit 2.3.0, keeping only React and vanilla

Dialstudio is a hard fork of DialKit 2.3.0 (MIT, commit `a93732b`) and no longer stays mergeable with upstream; later upstream changes are picked up by hand, from reading the diff. The reason is that we are rewriting three parts at the core of upstream, layout, storage and grouping, and a soft fork would conflict in those files on every sync.

The Solid, Svelte, Vue and Lit adapters (about 15,000 lines) are deleted at the same time, leaving only React and vanilla. Vanilla has to stay: the user has 9 bundler-free plain JS sites using it, and the complex controls (colour, image, pad and so on) are already plain DOM, mounted by each framework.

## Consequences

Upstream moves fast and is building features that overlap with our goals (2.3.0 already has saving back to source, an inline mode, a version gallery and a timeline). Hard-forking means those later improvements will not arrive on their own.
