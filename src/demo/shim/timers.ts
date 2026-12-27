const wait = <T,>(ms?: number, value?: T): Promise<T | undefined> => new Promise((ok) => { globalThis.setTimeout(() => ok(value), ms) })
export { wait as setTimeout }
