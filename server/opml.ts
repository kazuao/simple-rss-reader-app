import { XMLParser } from 'fast-xml-parser';
import { normalizeHttpUrl, sanitizeLinkUrl } from './rss.ts';
import type { Feed } from './types.ts';

const opmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

export interface OpmlEntry {
  title: string;
  feedUrl: string;
  siteUrl: string;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildOpml(feeds: Feed[]): string {
  const now = new Date().toUTCString();
  const outlines = feeds
    .map((feed) => {
      const title = escapeXmlAttr(feed.title);
      const xmlUrl = escapeXmlAttr(feed.feedUrl);
      const htmlUrl = escapeXmlAttr(feed.siteUrl || feed.feedUrl);
      return `      <outline type="rss" text="${title}" title="${title}" xmlUrl="${xmlUrl}" htmlUrl="${htmlUrl}" />`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>Simple RSS Reader Subscriptions</title>
    <dateCreated>${now}</dateCreated>
  </head>
  <body>
${outlines}
  </body>
</opml>
`;
}

function collectOutlines(node: unknown, entries: OpmlEntry[], seen: Set<string>): void {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectOutlines(item, entries, seen);
    return;
  }
  if (typeof node !== 'object') return;

  const rec = node as Record<string, unknown>;
  const rawXmlUrl =
    (typeof rec['@_xmlUrl'] === 'string' && rec['@_xmlUrl']) ||
    (typeof rec['@_xmlurl'] === 'string' && rec['@_xmlurl']) ||
    '';

  if (rawXmlUrl.trim()) {
    try {
      const feedUrl = normalizeHttpUrl(rawXmlUrl);
      const normalizedKey = feedUrl.toLowerCase();
      if (!seen.has(normalizedKey)) {
        seen.add(normalizedKey);
        const rawTitle =
          (typeof rec['@_title'] === 'string' && rec['@_title'].trim()) ||
          (typeof rec['@_text'] === 'string' && rec['@_text'].trim()) ||
          new URL(feedUrl).hostname;
        const rawHtmlUrl =
          (typeof rec['@_htmlUrl'] === 'string' && rec['@_htmlUrl']) ||
          (typeof rec['@_htmlurl'] === 'string' && rec['@_htmlurl']) ||
          '';
        const siteUrl = sanitizeLinkUrl(rawHtmlUrl, feedUrl) || new URL(feedUrl).origin;
        entries.push({ title: rawTitle, feedUrl, siteUrl });
      }
    } catch {
      // Skip invalid URLs in OPML
    }
  }

  if (rec.outline) {
    collectOutlines(rec.outline, entries, seen);
  }
}

export function parseOpml(xmlText: string): OpmlEntry[] {
  let doc: Record<string, unknown>;
  try {
    doc = opmlParser.parse(xmlText) as Record<string, unknown>;
  } catch {
    throw new Error('OPMLファイルのXML解析に失敗しました');
  }

  const opml = doc.opml as Record<string, unknown> | undefined;
  const body = opml?.body as Record<string, unknown> | undefined;
  if (!body) {
    throw new Error('有効なOPML形式ではありません（<body> が見つかりません）');
  }

  const entries: OpmlEntry[] = [];
  collectOutlines(body.outline, entries, new Set<string>());
  return entries;
}
