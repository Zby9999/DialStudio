import { useDialKit } from "dialkit";

export function Hands() {
  const h = useDialKit(
    "Hands",
    {
      "机械手位置": {
        techX: [0, 0, 100, 1],
        techY: [0, 0, 100, 1],
        techSize: [50, 0, 100, 1],
      },
      "机械手 · 材质": {
        steelColor: { type: "color", default: "#cccccc" },
        steelRough: [20, 0, 100, 1],
      },
      "真手位置": {
        humanX: [0, 0, 100, 1],
        humanY: [0, 0, 100, 1],
        humanSize: [50, 0, 100, 1],
      },
      "真手光照": {
        skinSun: [60, 0, 100, 1],
        skinSoft: [30, 0, 100, 1],
      },
      "真手 · 调色": {
        filmWarm: [0, 0, 100, 1],
        filmGrain: [0, 0, 100, 1],
      },
      "镜头": {
        cameraFov: [45, 0, 100, 1],
        cameraTilt: [0, 0, 100, 1],
      },
      "曝光": {
        exposure: [50, 0, 100, 1],
      },
      "背景色": {
        background: { type: "color", default: "#000000" },
      },
      "雾": {
        fogNear: [10, 0, 100, 1],
        fogFar: [90, 0, 100, 1],
      },
    },
    { id: "hands" },
  );
  return <canvas data-dials={JSON.stringify(h)} />;
}
