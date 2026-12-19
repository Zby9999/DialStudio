// mallestudio/writer: the standalone source writer, for dev servers that are not Vite. Most projects
// never import this: mallestudio/next, mallestudio/webpack and the `mallestudio` CLI start it.
export { startWriter, loopbackOrigin, WRITER_ENV, SAVE_ENV, parseWriterConfig, formatWriterConfig } from '../host';
export type { Writer, WriterOptions, WriterConfig } from '../host';
