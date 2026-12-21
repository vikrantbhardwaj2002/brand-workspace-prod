// Shared by the React tables (components/Pagination.jsx) and the Home table (pages/homeDashboard.js).

export const PAGE_SIZE_OPTIONS = [20, 50, 100];
export const DEFAULT_PAGE_SIZE = PAGE_SIZE_OPTIONS[0];
const MIN_TABLE_HEIGHT = 240;
const STORAGE_PREFIX = "brand-workspace:rows-per-page:";

export function readPageSize(tableName) {
  try {
    const saved = Number(window.localStorage.getItem(STORAGE_PREFIX + tableName));
    return PAGE_SIZE_OPTIONS.includes(saved) ? saved : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

export function savePageSize(tableName, size) {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + tableName, String(size));
  } catch {
    // Private browsing can refuse storage: the choice then lasts until the page reloads.
  }
}

// The tallest the table box can be so that, once the page is scrolled to the bottom, the box runs from just
// under the app's top bar to just above what follows it (pager, footer): the whole table and its header in view.
export function heightToFillWindow(box) {
  const topBarHeight = document.querySelector("[data-app-top-bar]")?.offsetHeight ?? 0;
  const boxBottomInPage = box.getBoundingClientRect().bottom + window.scrollY;
  const contentBelowBox = document.documentElement.scrollHeight - boxBottomInPage;
  return Math.max(MIN_TABLE_HEIGHT, Math.floor(window.innerHeight - topBarHeight - contentBelowBox));
}
