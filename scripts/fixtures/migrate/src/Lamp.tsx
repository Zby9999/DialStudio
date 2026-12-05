import { useDialKit, type DialConfig } from "dialkit";

const LAMP_DIALS = {
  light: { power: [1, 0, 2, 0.1] },
} satisfies DialConfig;

/** The values go back to the caller, and the config is read again below. */
function useLampDials() {
  return useDialKit("Lamp", LAMP_DIALS, { id: "lamp", persist: true });
}

export function Lamp() {
  const dials = useLampDials();
  return <div data-power={dials.light.power} data-max={LAMP_DIALS.light.power[2]} />;
}
