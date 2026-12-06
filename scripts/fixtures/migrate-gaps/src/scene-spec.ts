// Each control once, under an English key, with the label the panel shows: group: [folder, { key: [label, …] }].
export const SCENE_SPEC = {
  light: ['灯光', { power: ['亮度', 0.5, 0, 1, 0.01], tint: ['颜色', '#ffaa00'], mode: ['模式', { type: 'select', options: ['柔', '硬'], default: '柔' }] }],
  camera: ['镜头', { fov: ['视角（度）', 40, 10, 90, 1] }],
} as const;
