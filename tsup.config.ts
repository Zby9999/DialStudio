import path from 'node:path';
import { defineConfig } from 'tsup';

const externalPackageStorePlugin = {
  name: 'external-package-store',
  setup(build: { onResolve: (options: { filter: RegExp }, callback: () => { path: string; external: boolean }) => void }) {
    build.onResolve({ filter: /^(\.\.?\/)+store\/DialStore$/ }, () => ({
      path: 'mallestudio/store',
      external: true,
    }));
  },
};

// The Node entries import the shared Save changes module as `../host`; it stays a separate file,
// in the same format as the importing build.
const nodeHostExternal = {
  name: 'node-host-external',
  setup(build: { initialOptions: { format?: string }; onResolve: (options: { filter: RegExp }, callback: () => { path: string; external: boolean }) => void }) {
    const ext = build.initialOptions.format === 'cjs' ? 'cjs' : 'js';
    build.onResolve({ filter: /^\.\.\/host$/ }, () => ({ path: `../host/index.${ext}`, external: true }));
  },
};

/** Swap modules for stand-ins, by path from the repository root without extension (`src/env`). */
function standIns(name: string, map: Record<string, string>) {
  return {
    name,
    setup(build: { onResolve: (options: { filter: RegExp }, callback: (args: { path: string; resolveDir: string }) => { path: string } | undefined) => void }) {
      build.onResolve({ filter: /^\.\.?\// }, (args) => {
        const module = path.relative(process.cwd(), path.resolve(args.resolveDir, args.path)).split(path.sep).join('/');
        return Object.hasOwn(map, module) ? { path: path.resolve(map[module]) } : undefined;
      });
    },
  };
}

// Production entries (src/production): development-only modules are swapped for their production stand-ins, so
// the code that draws the workbench or checks labels is not in the files at all.
const productionStandIns = standIns('production-stand-ins', {
  'src/env': 'src/production/env.ts',
  'src/store/label-check': 'src/production/label-check.ts',
  'src/workbench/stage': 'src/production/stage.ts',
  'src/playbar/page': 'src/production/playbar-page.ts',
});

// The vanilla browser build has no build mode to read: it is in development when a dev server serves the page.
const browserEnv = standIns('browser-env', {
  'src/env': 'src/vanilla/browser-env.ts',
  'src/vanilla/draws-by-default': 'src/vanilla/browser-draws-by-default.ts',
});

export default defineConfig([
  // Store build. Framework entries bundle their own copy of the store code, and
  // pageSingleton (store/shared.ts) makes every copy use the same instance.
  {
    entry: { index: 'src/store/DialStore.ts' },
    outDir: 'dist/store',
    format: ['esm', 'cjs'],
    dts: true,
    splitting: false,
    sourcemap: true,
  },
  // Framework-neutral timeline runtime, also published as its own subpath.
  {
    entry: { index: 'src/timeline/index.ts' },
    outDir: 'dist/timeline',
    format: ['esm', 'cjs'],
    dts: true,
    splitting: false,
    sourcemap: true,
    esbuildPlugins: [externalPackageStorePlugin],
  },
  // Dependency-free DOM adapter, including a single script for plain HTML.
  {
    entry: { index: 'src/vanilla/index.ts' },
    outDir: 'dist/vanilla',
    format: ['esm', 'cjs'],
    dts: true,
    splitting: false,
    sourcemap: true,
  },
  {
    entry: { browser: 'src/vanilla/browser.ts' },
    outDir: 'dist/vanilla',
    format: ['iife'],
    globalName: 'DialKit',
    define: { 'import.meta': '{}' },
    esbuildPlugins: [browserEnv],
    splitting: false,
    sourcemap: true,
  },
  // React build
  {
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    dts: true,
    splitting: false,
    sourcemap: true,
    external: ['react', 'react-dom', 'motion'],
    esbuildOptions(options) {
      options.banner = {
        js: '"use client";',
      };
    },
    onSuccess: 'node scripts/copy-styles.mjs',
  },
  // Production entries (Ticket #20): the `production` export condition of `mallestudio` and `mallestudio/vanilla`.
  {
    entry: { index: 'src/production/index.ts', vanilla: 'src/production/vanilla.ts' },
    outDir: 'dist/production',
    format: ['esm', 'cjs'],
    dts: false,
    splitting: false,
    sourcemap: true,
    external: ['react', 'react-dom', 'motion'],
    esbuildPlugins: [productionStandIns],
    esbuildOptions(options) {
      options.banner = { js: '"use client";' };
    },
  },
  // The workbench's host page script: self-contained, React included, so the dev server can serve it
  // whatever the project's bundler (src/workbench/host.tsx). Dev only; loaded by /__dialstudio.
  {
    entry: { 'workbench/browser': 'src/workbench/host.tsx' },
    format: ['esm'],
    platform: 'browser',
    splitting: false,
    sourcemap: true,
    noExternal: [/.*/],
    define: { 'process.env.NODE_ENV': '"production"' },
    minify: true,
  },
  // Save changes, Node side. dist/host holds the source rewriter (with the parser bundled, so users
  // install nothing more), the shared host rules and the standalone writer, once. The entries users
  // import (mallestudio/vite, mallestudio/next, mallestudio/webpack, mallestudio/writer) and the `mallestudio` CLI are
  // thin and load it from there (nodeHostExternal). Node only, dev server only.
  {
    entry: { 'host/index': 'src/host/index.ts' },
    format: ['esm', 'cjs'],
    platform: 'node',
    target: 'node18',
    dts: false,
    splitting: false,
    sourcemap: true,
    noExternal: ['@babel/parser'],
    tsconfig: 'tsconfig.vite.json',
  },
  {
    entry: {
      'vite/index': 'src/vite/index.ts',
      'next/index': 'src/next/index.ts',
      'webpack/index': 'src/webpack/index.ts',
      'writer/index': 'src/writer/index.ts',
    },
    format: ['esm', 'cjs'],
    platform: 'node',
    target: 'node18',
    dts: true,
    splitting: false,
    sourcemap: true,
    external: ['vite'],
    noExternal: ['magic-string'],
    tsconfig: 'tsconfig.vite.json',
    esbuildPlugins: [nodeHostExternal],
  },
  {
    // Lazy entries use import.meta.url to locate dist and the packaged Skill.
    entry: { cli: 'src/writer/cli.ts' },
    outDir: 'dist/writer',
    minify: true,
    format: ['esm'],
    platform: 'node',
    target: 'node18',
    splitting: true,
    sourcemap: true,
    tsconfig: 'tsconfig.vite.json',
    banner: { js: '#!/usr/bin/env node' },
    esbuildPlugins: [nodeHostExternal],
  },
]);
