// State made by a collect() run, keyed by object identity to the product that ran it. A file cannot forge an entry: serialising state
// and reading it back makes a new object that is no longer here. Persisted state must come back through a manifest root instead.
const collected = new WeakMap();
export const trustCollectorOutput = (state, product) => { if (state && typeof state === 'object') collected.set(state, product); return state; };
export const collectedProduct = state => (state && typeof state === 'object' ? collected.get(state) : undefined);
