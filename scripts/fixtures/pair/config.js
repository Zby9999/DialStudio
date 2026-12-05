// The Subject both pages of the pair fixture declare: a paired control with a lock, one without, and a position.
export const CONFIG = {
  padding: { type: 'pair', of: { padLeft: 16, padRight: 16 }, range: [0, 64, 1], lock: 'unlocked' },
  margin: { type: 'pair', of: { marginTop: 8, marginBottom: 24 }, range: [0, 40, 1] },
  // A position: each value with its own range, negative allowed, no lock.
  position: { type: 'pair', of: { x: [0, -100, 100, 1], y: [0, -50, 50, 1] } },
};
