// The one line a Next.js project adds (mallestudio/next): `next dev` then also serves the workbench.
import { withDialKit } from 'mallestudio/next';

export default withDialKit({
  // A fixture inside another repository: its own folder is the root, and Next writes no agent files into it.
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
  agentRules: false,
  experimental: { agentUpgrade: false },
});
