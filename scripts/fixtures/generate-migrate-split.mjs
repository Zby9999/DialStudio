// Writes scripts/fixtures/migrate-split (issue #98): Stage.tsx, Hands.tsx and the export DialKit would save for them.
// Run from the repo root: node scripts/fixtures/generate-migrate-split.mjs scripts/fixtures/migrate-split
import fs from 'node:fs';
const out = process.argv[2];
const s = (key, label, v = 0) => ({ key, label, def: [v, 0, 100, 1], meta: { type: 'slider', min: 0, max: 100, step: 1 }, v });
const c = (key, label, v) => ({ key, label, def: `"${v}"`, meta: { type: 'color' }, v, color: true });
// Folders in the order the panel shows them: the robot's and the ball's interleaved, so a cut by order mixes them.
const folders = [
  ['机器人位置', [s('robotX', 'Robot X'), s('robotY', 'Robot Y'), s('robotSize', 'Robot Size', 40)]],
  ['球位置', [s('ballX', 'Ball X'), s('ballY', 'Ball Y'), s('ballSize', 'Ball Size', 20)]],
  ['机器人颜色', [c('robotBody', 'Robot Body', '#888888'), c('robotEye', 'Robot Eye', '#ff0000')]],
  ['球颜色', [c('ballFill', 'Ball Fill', '#ffcc00'), c('ballRim', 'Ball Rim', '#000000')]],
  ['机器人动作', [s('robotWave', 'Robot Wave'), s('robotSpeed', 'Robot Speed', 50)]],
  ['球弹跳', [s('ballBounce', 'Ball Bounce'), s('ballHeight', 'Ball Height', 30)]],
  ['灯光', ['亮度', '颜色温度', '角度', '高度', '柔和', '闪烁', '范围'].flatMap((w, i) => [
    { ...s(`top${i + 1}`, `顶灯 ${w}`, 10 + i) }, { ...s(`floor${i + 1}`, `地灯 ${w}`, 20 + i) },
  ])],
  ['颗粒', Array.from({ length: 13 }, (_, i) => s(`n${i + 1}`, `颗粒${i + 1}`, i))],
  ['背景', [c('bgColor', 'Bg Color', '#101010')]],
];
const lit = (x) => (x.color ? `{ type: "color", default: ${x.def} }` : `[${x.def.join(', ')}]`);
const config = folders.map(([f, xs]) => `      ${f}: {\n${xs.map((x) => `        ${x.key}: ${lit(x)},`).join('\n')}\n      },`).join('\n');
const tsx = `import { useEffect, useRef } from "react";
import { useDialKit } from "dialkit";
import { Backdrop, Lights, Robot } from "./parts";

export function Stage() {
  const v = useDialKit(
    "Stage",
    {
${config}
    },
    { id: "stage" },
  );
  const ballRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const ball = ballRef.current!;
    ball.style.left = \`\${v.球位置.ballX}px\`;
    ball.style.top = \`\${v.球位置.ballY + v.球弹跳.ballHeight}px\`;
    ball.style.width = \`\${v.球位置.ballSize}px\`;
    ball.animate([{ translate: "0 0" }, { translate: \`0 -\${v.球弹跳.ballBounce}px\` }], 600);
  });
  return (
    <>
      <Robot x={v.机器人位置.robotX} y={v.机器人位置.robotY} size={v.机器人位置.robotSize} body={v.机器人颜色.robotBody} eye={v.机器人颜色.robotEye} wave={v.机器人动作.robotWave} speed={v.机器人动作.robotSpeed} />
      <div ref={ballRef} style={{ background: v.球颜色.ballFill, borderColor: v.球颜色.ballRim }} />
      <Lights
        top={{ ${[1, 2, 3, 4, 5, 6, 7].map((i) => `t${i}: v.灯光.top${i}`).join(', ')} }}
        floor={{ ${[1, 2, 3, 4, 5, 6, 7].map((i) => `f${i}: v.灯光.floor${i}`).join(', ')} }}
      />
      <Backdrop color={v.背景.bgColor} />
    </>
  );
}
`;
fs.writeFileSync(`${out}/src/Stage.tsx`, tsx);
fs.writeFileSync(`${out}/src/parts.tsx`, `export const Robot = (props: Record<string, unknown>) => <i data-robot={JSON.stringify(props)} />;
export const Lights = (props: Record<string, unknown>) => <i data-lights={JSON.stringify(props)} />;
export const Backdrop = (props: { color: string }) => <i style={{ background: props.color }} />;
`);
// A panel whose values the code hands on whole (so nothing says where each goes), named so the Sections of one hand
// start alike.
const handFolders = [
  ['机械手位置', [s('techX', 'Tech X'), s('techY', 'Tech Y'), s('techSize', 'Tech Size', 50)]],
  ['机械手 · 材质', [c('steelColor', 'Steel Color', '#cccccc'), s('steelRough', 'Steel Rough', 20)]],
  ['真手位置', [s('humanX', 'Human X'), s('humanY', 'Human Y'), s('humanSize', 'Human Size', 50)]],
  ['真手光照', [s('skinSun', 'Skin Sun', 60), s('skinSoft', 'Skin Soft', 30)]],
  ['真手 · 调色', [s('filmWarm', 'Film Warm'), s('filmGrain', 'Film Grain')]],
  ['镜头', [s('cameraFov', 'Camera Fov', 45), s('cameraTilt', 'Camera Tilt')]],
  ['曝光', [s('exposure', 'Exposure', 50)]],
  ['背景色', [c('background', 'Background', '#000000')]],
  ['雾', [s('fogNear', 'Fog Near', 10), s('fogFar', 'Fog Far', 90)]],
];
const handConfig = handFolders.map(([f, xs]) => `      ${JSON.stringify(f)}: {\n${xs.map((x) => `        ${x.key}: ${lit(x)},`).join('\n')}\n      },`).join('\n');
fs.writeFileSync(`${out}/src/Hands.tsx`, `import { useDialKit } from "dialkit";

export function Hands() {
  const h = useDialKit(
    "Hands",
    {
${handConfig}
    },
    { id: "hands" },
  );
  return <canvas data-dials={JSON.stringify(h)} />;
}
`);
const panel = (id, name, fs) => {
  const values = {};
  const controls = fs.map(([f, xs]) => ({
    type: 'folder', path: f, label: f,
    children: xs.map((x) => { values[`${f}.${x.key}`] = x.v; return { ...x.meta, path: `${f}.${x.key}`, label: x.label }; }),
  }));
  return { id, name, kind: 'panel', controls, values, defaults: values };
};
const data = { format: 'dialkit-export', version: 1, url: 'http://localhost:3000/', exportedAt: '2026-12-01T00:00:00.000Z',
  panels: [panel('stage', 'Stage', folders), panel('hands', 'Hands', handFolders)], storage: {} };
fs.writeFileSync(`${out}/dialkit-export.json`, JSON.stringify(data, null, 2) + '\n');
