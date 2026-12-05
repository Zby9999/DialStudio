// The one line a Next.js project adds (dialstudio/next): `next dev` then also serves the workbench.
import { withDialKit } from 'dialstudio/next';

export default withDialKit({
  // A fixture inside another repository: its own folder is the root, and Next writes no agent files into it.
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
  agentRules: false,
  experimental: { agentUpgrade: false },
});
