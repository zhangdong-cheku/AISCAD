import { errorMessage } from './userMessages';

const damagedKeys = new Set<string>();
export function browserStorage(): Storage {
  try {
    const storage = globalThis.localStorage;
    if (storage) return storage;
  } catch (error) { throw new Error(errorMessage(error,'保存')); }
  throw new Error('浏览器本地存储不可用。请导出工程文件保存当前修改。');
}
export function markDamagedStorage(key: string) { damagedKeys.add(key); }
export function writeStoredJson(key: string, value: unknown): void {
  try {
    const storage = browserStorage();
    const serialized = JSON.stringify(value);
    // Preserve malformed bytes before replacing a damaged cache, and abort if backup fails.
    if (damagedKeys.has(key)) {
      const raw = storage.getItem(key);
      if (raw !== null) storage.setItem(key+':recovery',raw);
    }
    storage.setItem(key,serialized);
    damagedKeys.delete(key);
  } catch (error) { throw new Error(errorMessage(error,'保存')); }
}
