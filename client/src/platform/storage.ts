/**
 * Platform storage seam. The web/Capacitor builds use localStorage (available
 * in both); nothing outside this module touches a storage API directly, so a
 * future platform (e.g. React Native → AsyncStorage) swaps one file.
 */
export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* private mode / quota — non-fatal, name just won't persist */
    }
  },
};
