// `mallestudio`: the command line. Two jobs share it:
//
//   mallestudio list|get|set|add ... Read and change current values, and add controls and Subjects (src/cli/commands.ts);
//   mallestudio save ...           make current values the code's defaults (src/cli/save.ts).
//   mallestudio migrate ...        move a DialKit project to Dialstudio (src/cli/migrate).
//   mallestudio install-skill      install the agent Skill globally or for one project (src/cli/skill.ts).
//   mallestudio init [<dir>]       set a Vite, Next.js or bundler-free project up and check the workbench opens (src/cli/init.ts).
//   mallestudio serve [<dir>]       Serve a site that has no bundler, with the workbench and its Subject files
//                                 (the dev proxy, src/proxy), until Ctrl-C.
//
// and DialKit's source writer for any dev setup without a DialKit plugin (the generic fallback; Vite, Next.js,
// webpack and Rspack have one-line plugins):
//
//   mallestudio -- <dev command...>   Main form, put in the project's dev script ("dev": "mallestudio -- webpack serve").
//                                 Starts the writer, runs the command with DIALKIT_WRITER="<port>:<token>" in its
//                                 environment, passes output and signals through, and exits when it exits.
//   mallestudio                    Fallback: just the writer, until Ctrl-C. Nothing can hand the page a token
//                                 then, so it runs without one and accepts only one page origin: the first
//                                 that saves, or the one given with --origin.
//
// Options: --port <n>, --origin <url>, --root <dir> (default: the current directory), --no-save (or --save=false):
// no writer at all; with a command, just run it. DIALKIT_SAVE=0|false|off in the environment does the same and wins.
import path from 'node:path';
import type { Writer } from '../host';
import { COMMANDS, commandUsage, runCommand } from '../cli/commands';
import { CommandError } from '../cli/subjects';

const SERVE_USAGE = `  mallestudio serve [<dir>] [--port <n>]             serve a site without a bundler, with the workbench`;
async function usage() {
  const { SKILL_USAGE } = await import('../cli/skill');
  const { MIGRATE_USAGE } = await import('../cli/migrate');
  const { INIT_USAGE } = await import('../cli/init');
  return `usage:
${await commandUsage()}
${MIGRATE_USAGE}
${SKILL_USAGE}
${INIT_USAGE}
  mallestudio doctor [--root <dir>] [--json] [--url <workbenchUrl>]
                                                    check setup, layout and optional live Workbench
${SERVE_USAGE}
  mallestudio [--no-save] [--port <n>] [--origin <url>] [--root <dir>] [-- <dev command...>]
                                                    run the source writer, or a dev command with it`;
}

async function parse(argv: string[]) {
  const options: { port?: number; origin?: string; root: string; command: string[]; save?: boolean } = { root: process.cwd(), command: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) fail(`${arg} needs a value`);
      return v;
    };
    if (arg === '--') {
      options.command = argv.slice(i + 1);
      break;
    } else if (arg === '--port') {
      options.port = Number(value());
      if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) fail('--port must be a port number');
    } else if (arg === '--origin') options.origin = value();
    else if (arg === '--root') options.root = path.resolve(value());
    else if (arg === '--no-save') options.save = false;
    else if (arg === '--save') options.save = true;
    else if (arg.startsWith('--save=')) options.save = !/^(0|false|off|no)$/i.test(arg.slice(7));
    else if (arg === '-h' || arg === '--help') {
      console.log(await usage());
      process.exit(0);
    } else fail(`unknown argument ${arg}\n${await usage()}`);
  }
  return options;
}

function fail(message: string): never {
  console.error(`[mallestudio] ${message}`);
  process.exit(2);
}

/** `mallestudio serve`: the folder's files, the workbench and the Subject files under `<dir>/dialstudio`, on one origin. */
async function serve(argv: string[]) {
  let dir: string | undefined;
  let port: number | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port') {
      port = Number(argv[++i]);
      if (!Number.isInteger(port) || port < 1 || port > 65535) fail('--port must be a port number');
    } else if (arg === '-h' || arg === '--help') {
      console.log(`usage:\n${SERVE_USAGE}`);
      process.exit(0);
    } else if (!arg.startsWith('-') && dir === undefined) dir = arg;
    else fail(`unknown argument ${arg}\nusage:\n${SERVE_USAGE}`);
  }
  const root = path.resolve(dir ?? process.cwd());
  let proxy;
  try {
    const { startSavedDevProxy } = await import('../host');
    proxy = await startSavedDevProxy({ root, port, serve: root });
  } catch (error) {
    fail(`could not serve ${root}: ${error instanceof Error ? error.message : error}`);
  }
  console.log(`[mallestudio] serving ${root}`);
  console.log(`[mallestudio] Page:      ${proxy.origin}/`);
  console.log(`[mallestudio] Workbench: ${proxy.workbench}`);
  console.log(`[mallestudio] current values are kept in ${path.join(root, 'dialstudio')}. Ctrl-C to stop.`);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => {
    void proxy.close().then(() => process.exit(0));
  });
}

async function main() {
  const [first, ...rest] = process.argv.slice(2);
  if (first === 'doctor') {
    const { doctor } = await import('../cli/doctor');
    process.exitCode = await doctor(rest);
    return;
  }
  if (first === 'serve') {
    await serve(rest);
    return;
  }
  if (first === 'init') {
    const { init } = await import('../cli/init');
    const result = await init(rest, process.cwd(), (line) => process.stdout.write(`${line}\n`));
    process.stderr.write(result.err);
    process.exitCode = result.code;
    return;
  }
  if (first === 'install-skill') {
    try {
      const { installSkill } = await import('../cli/skill');
      process.stdout.write(installSkill(rest));
    } catch (error) {
      process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = error instanceof CommandError ? error.code : 1;
    }
    return;
  }
  if (first === 'migrate') {
    let result;
    try {
      const { migrate } = await import('../cli/migrate');
      result = migrate(rest, process.cwd());
    } catch (error) {
      result = { code: error instanceof CommandError ? error.code : 1, out: '', err: `error: ${error instanceof Error ? error.message : String(error)}\n` };
    }
    process.stdout.write(result.out);
    process.stderr.write(result.err);
    process.exitCode = result.code;
    return;
  }
  if ((COMMANDS as readonly string[]).includes(first)) {
    const result = await runCommand(first as (typeof COMMANDS)[number], rest, process.cwd());
    if (result.out) process.stdout.write(result.out);
    if (result.err) process.stderr.write(result.err);
    process.exitCode = result.code;
    return;
  }
  const options = await parse(process.argv.slice(2));
  const { WRITER_ENV, saveOffLine, saveOnLine, startSavedWriter } = await import('../host');
  const wrapping = options.command.length > 0;
  let writer: Writer | null = null;
  try {
    writer = await startSavedWriter({ root: options.root, port: options.port, origin: options.origin, token: wrapping ? true : false, save: options.save, saveOptionName: '--no-save' });
  } catch (error) {
    // The dev command still runs: a missing writer only means no Save changes button.
    console.error(saveOffLine(`could not start the source writer: ${error instanceof Error ? error.message : error}`));
    if (!wrapping) process.exit(1);
  }

  if (!wrapping && !writer) process.exit(0); // saving is off: the line saying so is printed
  if (!wrapping) {
    console.log(saveOnLine(`source writer at http://127.0.0.1:${writer!.port} for ${options.root}`));
    console.log(`[mallestudio] no token in this mode; it accepts ${options.origin ?? 'the first local page that saves'} only.`);
    console.log(`[mallestudio] pages find it with ${WRITER_ENV}="${writer!.config}" (inlined by the bundler, or globalThis.${WRITER_ENV} = '${writer!.config}' in the page). Ctrl-C to stop.`);
    // The server is unref'd so it never holds a dev process open; here it is the process.
    const keepAlive = setInterval(() => {}, 1 << 30);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => {
      clearInterval(keepAlive);
      void writer!.close().then(() => process.exit(0));
    });
    return;
  }

  if (writer) console.log(saveOnLine(`source writer at http://127.0.0.1:${writer.port} for ${options.root}`));
  const [command, ...args] = options.command;
  const { spawn } = await import('node:child_process');
  const child = spawn(command, args, {
    stdio: 'inherit',
    // Off means off: an inherited DIALKIT_WRITER (a wrapper around a wrapper) is dropped too.
    env: writer ? { ...process.env, [WRITER_ENV]: writer.config } : Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== WRITER_ENV)),
    // npm scripts on Windows run .cmd shims, which need a shell.
    shell: process.platform === 'win32',
  });
  // Ctrl-C reaches the whole foreground process group, the child included; a signal sent to this process alone
  // (a process manager, `kill`) is passed on. Either way this process waits for the child and exits with it.
  const forward = (signal: NodeJS.Signals) => () => {
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, forward(signal));
  child.on('error', (error) => {
    console.error(`[mallestudio] could not run ${command}: ${error.message}`);
    process.exit(127);
  });
  child.on('exit', (code, signal) => {
    void writer?.close();
    if (signal) {
      // Exit the way the child did, so shells and process managers see the same thing.
      process.removeAllListeners(signal);
      process.kill(process.pid, signal);
    } else process.exit(code ?? 0);
  });
}

void main();
