export type PublishedWeekContent = {
  week: number;
  locale: string;
  title: string;
  development: string;
  maternalChanges: string;
  practicalInfo: string;
  sources: Array<{ title: string; publisher: string; url: string }>;
  reviewerRole: string;
  reviewedAt: string;
  contentVersion: number;
};

export type WeekContentResult =
  | { status: 'not-configured' }
  | { status: 'loaded'; weeks: PublishedWeekContent[]; source: 'live' | 'cached' }
  | { status: 'unavailable' };

export async function loadPublishedLocales(): Promise<string[]> {
  const baseUrl = contentApiBaseUrl();
  if (!baseUrl) return [];
  try {
    const response = await fetch(`${baseUrl}/api/v1/content/meta`, { headers: { Accept: 'application/json' } });
    if (!response.ok) return [];
    const metadata = await response.json() as { locales?: unknown };
    return Array.isArray(metadata.locales) ? metadata.locales.filter((value): value is string => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

function contentApiBaseUrl(): string | null {
  const configured = process.env.EXPO_PUBLIC_CONTENT_API_URL?.trim();
  return configured ? configured.replace(/\/+$/, '') : null;
}

export async function loadPublishedWeeks(locale = 'en-US'): Promise<WeekContentResult> {
  const baseUrl = contentApiBaseUrl();
  if (!baseUrl) return { status: 'not-configured' };

  try {
    const response = await fetch(`${baseUrl}/api/v1/content/weeks?locale=${encodeURIComponent(locale)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return { status: 'unavailable' };
    const weeks = await response.json() as PublishedWeekContent[];
    return { status: 'loaded', weeks, source: 'live' };
  } catch {
    return { status: 'unavailable' };
  }
}

export type Resource = PublishedWeekContent['sources'][number] & {
  reviewerRole: string; reviewedAt: string; expiresAt: string;
};
export type Library = {
  locale: string; weeks: PublishedWeekContent[]; resources: Resource[]; locales: string[];
  history: { week: number; reviewedAt: string; version: number }[];
};
export type Snapshot = { library: Library; fetchedAt: number };
const nonempty = (s: unknown) => typeof s === 'string' && !!s.trim();
const weekNumber = (n: number) => Number.isInteger(n) && n >= 1 && n <= 42;
const reviewDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Date.parse(date) <= Date.now() && new Date(date).toISOString().slice(0, 10) === date;
function validLink(item: PublishedWeekContent['sources'][number]) {
  return !!item && nonempty(item.title) && nonempty(item.publisher) &&
    typeof item.url === 'string' && /^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#]\S*)?$/i.test(item.url);
}

export function readLibrary(raw: unknown, locale: string): Library | null {
  const lib = raw as Library;
  if (!lib || lib.locale !== locale || !Array.isArray(lib.weeks) || !Array.isArray(lib.history)
    || !Array.isArray(lib.locales) || !Array.isArray(lib.resources)
    || !lib.locales.every(tag => typeof tag === 'string' && /^[a-z0-9-]{1,35}$/i.test(tag))) return null;
  if (!lib.weeks.every(w => w && w.locale === locale && weekNumber(w.week) &&
    [w.title, w.development, w.maternalChanges, w.practicalInfo, w.reviewerRole].every(nonempty) &&
    reviewDate(w.reviewedAt) && Number.isInteger(w.contentVersion) && w.contentVersion > 0 &&
    Array.isArray(w.sources) && w.sources.length && w.sources.every(validLink))) return null;
  if (new Set(lib.weeks.map(w => w.week)).size !== lib.weeks.length) return null;
  if (!lib.history.every(h => h && weekNumber(h.week) && Number.isInteger(h.version) && h.version > 0 && reviewDate(h.reviewedAt))) return null;
  return { ...lib, resources: lib.resources.filter(r => validLink(r) && nonempty(r.reviewerRole)
    && reviewDate(r.reviewedAt) && /^\d{4}-\d{2}-\d{2}$/.test(r.expiresAt) && Date.parse(r.expiresAt) > Date.now()) };
}

export async function fetchLibrary(locale: string): Promise<Library | null> {
  const base = contentApiBaseUrl();
  if (!base) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(base + '/api/v1/content/library?locale=' + encodeURIComponent(locale),
      { headers: { Accept: 'application/json' }, signal: controller.signal });
    if (response.status === 404) {
      // During rollout an older server only has the weekly endpoint.
      const legacy = await loadPublishedWeeks(locale);
      if (legacy.status === 'loaded') return readLibrary({ locale, weeks: legacy.weeks,
        history: [], locales: await loadPublishedLocales(), resources: [] }, locale);
    }
    if (response.ok) return readLibrary(await response.json(), locale);
  } catch { /* The caller checks the dated local copy. */ }
  finally { clearTimeout(timeout); }
  return null;
}

export function cachedLibrary(json: string, locale: string): Snapshot | null {
  try {
    const snapshot: Snapshot = JSON.parse(json);
    const age = Date.now() - snapshot.fetchedAt;
    if (!Number.isFinite(snapshot.fetchedAt) || age < 0 || age >= 7 * 86400000) return null;
    const library = readLibrary(snapshot.library, locale);
    return library ? { library, fetchedAt: snapshot.fetchedAt } : null;
  } catch { return null; }
}
