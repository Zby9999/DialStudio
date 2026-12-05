import { useDialKit } from "dialkit";

/** A panel switched off when the export was made, so the export does not have it. */
export function Badge() {
  const v = useDialKit("徽章", { 大小: [16, 8, 32, 1] }, { id: "badge" });
  return <span style={{ fontSize: v.大小 }} />;
}
