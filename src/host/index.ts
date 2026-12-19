// The Node half of Save changes in one module: the shared host rules and save (shared.ts), the
// standalone writer (../writer/server.ts, state.ts, host.ts) and what the browser client and
// the writer agree on (../writer/protocol.ts). Built once as dist/host/index.{js,cjs}; the
// Node entries (mallestudio/vite, mallestudio/next, mallestudio/webpack, mallestudio/writer, the CLI) import
// it from there instead of each bundling the parser again (see tsup.config.ts).
export * from './shared';
export { createFsHost, type FsHostOptions } from '../writer/host';
export { startWriter, loopbackOrigin, type Writer, type WriterOptions } from '../writer/server';
export { startSavedWriter } from '../writer/state';
export { WRITER_ENV, parseWriterConfig, formatWriterConfig, type WriterConfig } from '../writer/protocol';
export { startDevProxy, startSavedDevProxy, type DevProxy, type DevProxyOptions } from '../proxy';
