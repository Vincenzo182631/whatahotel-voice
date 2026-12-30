/**
 * Minimal Firecrawl client (https://docs.firecrawl.dev/api-reference/endpoint/scrape).
 * Used for pages a plain fetch can't get (bot protection, JS rendering) and for
 * pulling official hotel sites into markdown for research.
 */

// v1 was retired (HTTP 410); v2 keeps the same scrape response shape (data.markdown / rawHtml / metadata).
const BASE_URL = "https://api.firecrawl.dev/v2";
const SEARCH_URL = `${BASE_URL}/search`;

export interface FirecrawlPage {
  url: string;
  markdown?: string;
  rawHtml?: string;
  title?: string;
}

export interface FirecrawlSearchResult {
  url: string;
  title?: string;
  description?: string;
}

export class FirecrawlError extends Error {}

// Hosts that serve crawlers an empty shell unless fetched through Firecrawl's stealth proxy (costs more credits per page).
const STEALTH_HOSTS = ["hilton.com"];
function stealthOptions(url: string): { proxy?: "stealth"; waitFor?: number } {
  let host = "";
  try { host = new URL(url).hostname; } catch { return {}; }
  return STEALTH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? { proxy: "stealth", waitFor: 3000 } : {};
}

export class FirecrawlClient {
  constructor(
    private readonly apiKey: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  static fromEnv(env = process.env): FirecrawlClient {
    const key = env.FIRECRAWL_API_KEY;
    if (!key) throw new FirecrawlError("FIRECRAWL_API_KEY is not set");
    return new FirecrawlClient(key);
  }

  async scrape(url: string, formats: Array<"markdown" | "rawHtml"> = ["markdown"]): Promise<FirecrawlPage> {
    const res = await this.fetchFn(`${BASE_URL}/scrape`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url, formats, ...stealthOptions(url) }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      error?: string;
      data?: { markdown?: string; rawHtml?: string; metadata?: { title?: string } };
    };
    if (!res.ok || !body.success || !body.data) {
      throw new FirecrawlError(`Firecrawl ${res.status} for ${url}: ${body.error ?? "no data returned"}`);
    }
    return { url, markdown: body.data.markdown, rawHtml: body.data.rawHtml, title: body.data.metadata?.title };
  }

  /**
   * Web search (https://docs.firecrawl.dev/api-reference/endpoint/search). Supports `site:` operators.
   * Uses /v2/search (v1 was retired with HTTP 410); v2 returns results under data.web.
   */
  async search(query: string, limit = 5): Promise<FirecrawlSearchResult[]> {
    const res = await this.fetchFn(`${SEARCH_URL}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, limit }),
    });
    type Hit = { url?: string; title?: string; description?: string };
    const body = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      error?: string;
      data?: Hit[] | { web?: Hit[] };
    };
    const hits = Array.isArray(body.data) ? body.data : body.data?.web;
    if (!res.ok || !body.success || !hits) {
      throw new FirecrawlError(`Firecrawl ${res.status} search "${query}": ${body.error ?? "no data returned"}`);
    }
    return hits.filter((r): r is FirecrawlSearchResult => typeof r.url === "string");
  }
}
