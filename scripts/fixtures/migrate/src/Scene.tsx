"use client";

import { useDialKit } from "dialkit";
import { dialConfig, SCENE_SPEC } from "./scene-spec";

/** A scene whose panel is built at run time from a spec. */
export function Scene() {
  const values = useDialKit("Scene", dialConfig(SCENE_SPEC), { id: "scene", persist: true });
  return <canvas data-values={JSON.stringify(values)} />;
}
