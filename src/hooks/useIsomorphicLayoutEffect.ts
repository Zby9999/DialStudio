import { useEffect, useLayoutEffect } from 'react';

/** A layout effect in the browser, before the page paints; a plain effect on a server, which has no layout. */
export const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
