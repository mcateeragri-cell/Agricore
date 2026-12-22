// Tab-memory only: never store customer searches or records on disk.
const views = new Map<string, unknown>();
const LIMIT = 32;
export function readView<T>(key: string, fallback: T): T {
  return views.has(key) ? views.get(key) as T : fallback;
}
export function writeView<T>(key: string, value: T) {
  views.delete(key);
  views.set(key, value);
  while (views.size > LIMIT) views.delete(views.keys().next().value!);
}
export function clearViews() { views.clear(); }
