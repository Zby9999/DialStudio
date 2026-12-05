'use client';
// The same Subject as the Vite and bundler-free fixtures (scripts/lib/host-checks.mjs).
import { useEffect } from 'react';
import { DialRoot, useDialKit } from 'dialstudio';

export default function Hero() {
  const hero = useDialKit('Hero', { size: [40, 0, 100, 1], gap: [8, 0, 32, 1] }, { id: 'hero' });
  useEffect(() => {
    window.__load ??= Math.random();
  }, []);
  return (
    <>
      <output id="size">{String(hero.size)}</output>
      <output id="gap">{String(hero.gap)}</output>
      <div id="box" style={{ width: `${hero.size}%`, height: 20, background: '#c33' }} />
      <DialRoot defaultOpen theme="light" />
    </>
  );
}
