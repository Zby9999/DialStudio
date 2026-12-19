// The sidebar renders DialKit's own components, which reach the store through page singletons
// (src/store/shared.ts). In the host page those singletons must be the stage's: this module puts a
// forwarder under each singleton key before any store code in the bundle runs (host.tsx imports it
// first), so every component call lands on the page's one store object. Forwarding is a plain
// function call on that object, never a message (docs/adr/0004).
import { SOURCE_WRITER_KEY } from '../writer/protocol';
import { STORE_KEYS } from './protocol';

type StoreName = keyof typeof STORE_KEYS;
type Registry = Record<symbol, unknown>;

/** The stage's stores as of its last full load. Kept until the next one, so cleanups reach the stores they subscribed to. */
let current: Partial<Record<StoreName, object>> = {};
let stageWindow: Window | null = null;

/** Take the stores of the document now in the stage. False when the page has not loaded Dialstudio. */
export function bindStage(win: Window): boolean {
  const registry = win as unknown as Registry;
  const next: Partial<Record<StoreName, object>> = {};
  for (const name of Object.keys(STORE_KEYS) as StoreName[]) {
    const store = registry[Symbol.for(STORE_KEYS[name])];
    if (!store || typeof store !== 'object') {
      // Nothing of the previous page may answer for this one.
      current = {};
      stageWindow = null;
      return false;
    }
    next[name] = store;
  }
  current = next;
  stageWindow = win;
  return true;
}

/** Release every reference to the last stage when the user returns to Multiview. */
export function releaseStage(): void {
  current = {};
  stageWindow = null;
}

function target(name: StoreName): object {
  const store = current[name];
  if (!store) throw new Error(`[mallestudio] the stage has no ${name} yet`);
  return store;
}

// One bound copy per store and method, so `DialStore.subscribe === DialStore.subscribe` holds as it does on the store.
const bound = new WeakMap<object, Map<PropertyKey, unknown>>();
function boundMethod(store: object, prop: PropertyKey, method: (...args: unknown[]) => unknown): unknown {
  let methods = bound.get(store);
  if (!methods) bound.set(store, (methods = new Map()));
  let fn = methods.get(prop);
  if (!fn) methods.set(prop, (fn = method.bind(store)));
  return fn;
}

const host = globalThis as unknown as Registry;
for (const name of Object.keys(STORE_KEYS) as StoreName[]) {
  host[Symbol.for(STORE_KEYS[name])] = new Proxy({}, {
    get(_, prop) {
      const store = target(name);
      const value = Reflect.get(store, prop, store);
      return typeof value === 'function' ? boundMethod(store, prop, value) : value;
    },
    set(_, prop, value) {
      return Reflect.set(target(name), prop, value);
    },
    has(_, prop) {
      return prop in target(name);
    },
  });
}

// Save changes: the page's source writer (it talks to the dev server over the page's own connection).
Object.defineProperty(host, Symbol.for(SOURCE_WRITER_KEY), {
  configurable: true,
  get: () => (stageWindow as unknown as Registry | null)?.[Symbol.for(SOURCE_WRITER_KEY)],
});
