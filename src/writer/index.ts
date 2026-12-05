// dialstudio/writer: the standalone source writer, for dev servers that are not Vite. Most projects
// never import this: dialstudio/next, dialstudio/webpack and the `dialstudio` CLI start it.
export { startWriter, loopbackOrigin, WRITER_ENV, SAVE_ENV, parseWriterConfig, formatWriterConfig } from '../host';
export type { Writer, WriterOptions, WriterConfig } from '../host';
