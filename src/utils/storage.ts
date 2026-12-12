// Browsers that block site data throw a DOMException on any storage access.
const ignoreBlockedStorage = (error: unknown): void => {
  if (!(error instanceof DOMException)) throw error;
};

// Null where storage is switched off altogether.
const storage = (): Storage | null => window.localStorage;

export const readStored = (key: string): string | null => {
  try {
    return storage()?.getItem(key) ?? null;
  } catch (error) {
    ignoreBlockedStorage(error);
    return null;
  }
};

export const writeStored = (key: string, value: string): void => {
  try {
    storage()?.setItem(key, value);
  } catch (error) {
    ignoreBlockedStorage(error);
  }
};
