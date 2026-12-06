import { DialRoot, useDialKit } from 'dialkit';
import { SCENE_SPEC } from './scene-spec';
import { sceneConfig } from './scene-config';

export function Scene() {
  const v = useDialKit('场景', sceneConfig(SCENE_SPEC), { id: 'scene', persist: true });
  return (
    <>
      <div style={{ opacity: v.灯光.亮度, color: v.灯光.颜色 }} />
      <DialRoot theme="dark" versions="menu" position="top-right" />
    </>
  );
}
