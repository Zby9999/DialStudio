import { useDialKit } from "dialkit";

export function Chip() {
  const v = useDialKit("Chip", { gap: [4, 0, 16, 1] }, { id: "chip", persist: true });
  return <span style={{ gap: v.gap }} />;
}
