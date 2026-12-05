'use client';

import { useEffect, useRef } from 'react';
import { DialRoot, useDialKit } from 'dialkit';
import 'dialkit/styles.css';
import { cardFeel } from './card-feel';

/** A card whose panel uses Chinese keys, as DialKit shows each key as its label. */
export function Card() {
  const runRef = useRef(() => {});
  const v = useDialKit(
    '卡片',
    {
      外形: {
        圆角: [12, 0, 40, 1],
        '阴影（模糊半径，像素）': [8, 0, 32, 1],
      },
      显示: true,
      颜色: {
        底色: { type: 'color', default: '#223344' },
        描边: '#ffffff',
      },
      预览: {
        replay: { type: 'action', label: '重播' },
      },
    },
    {
      id: 'card-zh',
      persist: true,
      onAction: (action) => {
        if (action.endsWith('replay')) runRef.current();
      },
    },
  );
  const shape = v.外形, colors = v.颜色;
  useEffect(() => {
    Object.assign(cardFeel, { radius: shape.圆角, shadow: shape['阴影（模糊半径，像素）'], fill: colors.底色 });
  });
  return <div style={{ opacity: v.显示 ? 1 : 0, borderColor: v.颜色.描边 }} />;
}

export default function Root() {
  return (
    <>
      <Card />
      <DialRoot position='top-right' />
    </>
  );
}
