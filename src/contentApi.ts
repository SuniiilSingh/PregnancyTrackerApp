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
