/** JSON with bigints as decimal strings (for relayer, SSE and API responses). */
export function toJson(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
}

export function jsonSafe<T>(v: T): unknown {
  return JSON.parse(toJson(v));
}
