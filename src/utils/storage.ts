// Browsers that block site data throw a DOMException on any storage access.
const ignoreBlockedStorage = (error: unknown): void => {
  if (!(error instanceof DOMException)) throw error;
};

export const readStored = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    ignoreBlockedStorage(error);
    return null;
  }
};

export const writeStored = (key: string, value: string): void => {
  try {
    window.localStorage.setItem(key, value);
  } catch (error) {
    ignoreBlockedStorage(error);
  }
};
