// Network side: everything here talks to the site being checked and to nothing else. No telemetry.
import { llmsChecks, isLlmsTxt, robotsAiSummary, structuredData, aeoScore, peerBand, pick, unent, sameBrand } from "./checks.js";

export const VERSION = "1.0.0";
const UA = `Mozilla/5.0 (compatible; zrev-aeo/${VERSION}; +https://github.com/shivilsahni/zrev-aeo)`;
const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36";
// The crawlers' own user agents, with a "zrev-aeo live test" tag so the site's logs can tell this test from the
// real crawler. Bot rules match on the crawler's name, so the tag does not change what the test measures.
const LIVE_BOTS = [
  ["GPTBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot) zrev-aeo live test"],
  ["ClaudeBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com) zrev-aeo live test"],
  ["PerplexityBot", "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot) zrev-aeo live test"],
];

export async function fetchText(url, cap, ua = UA) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "follow", headers: { "user-agent": ua } });
    if (!r.ok) return null;
    return (await r.text()).slice(0, cap || 400000);
  } catch (e) { return null; }
}

// The Lens read: homepage, llms.txt and robots.txt, scored. Pass `llmsText` to grade a local file instead.
export async function readDomain(domain, { llmsText } = {}) {
  const t0 = Date.now();
  let home = await fetchText(`https://${domain}/`, 400000);
  if (!home) home = await fetchText(`https://www.${domain}/`, 400000);
  const [llmsTxt, robotsTxt] = await Promise.all([
    llmsText != null ? Promise.resolve(llmsText) : fetchText(`https://${domain}/llms.txt`, 120000),
    fetchText(`https://${domain}/robots.txt`, 40000),
  ]);
  const title = unent(pick(home, /<title[^>]*>\s*([^<]{1,160})/i)).replace(/\s+/g, " ");
  const description = unent(pick(home, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']{1,300})/i)
    || pick(home, /<meta[^>]+content=["']([^"']{1,300})["'][^>]+name=["']description["']/i)).replace(/\s+/g, " ");
  const llms = isLlmsTxt(llmsTxt) ? { exists: true, source: llmsText != null ? "local file" : `https://${domain}/llms.txt`, bytes: llmsTxt.length, ...llmsChecks(domain, llmsTxt) }
    : { exists: false, score: 0, checks: [] };
  const sd = structuredData(home);
  const robots = robotsAiSummary(robotsTxt);
  const aeo = aeoScore({ llmsScore: llms.score, jsonld: sd.present, blocked: robots.blocked });
  return {
    domain, reachable: !!home, title, description,
    aeo, peer: peerBand(aeo),
    llms, structuredData: sd, robots,
    _llmsTxt: llms.exists ? llmsTxt : "",
    ms: Date.now() - t0, at: new Date().toISOString(),
  };
}

// --live: fetch the homepage as GPTBot, ClaudeBot and PerplexityBot. robots.txt is a request; a firewall is a wall.
async function fetchAs(url, ua) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "follow", headers: { "user-agent": ua, "accept": "text/html,*/*" } });
    const body = (await r.text()).slice(0, 20000);
    const title = pick(body, /<title[^>]*>([\s\S]*?)<\/title>/i).slice(0, 80);
    const challenge = /just a moment|attention required|access denied|verify you are human|enable javascript and cookies|are you a robot|checking your browser/i.test(title + " " + body.slice(0, 3000));
    return { status: r.status, mitigated: r.headers.get("cf-mitigated") || "", challenge };
  } catch (e) { return { status: 0, mitigated: "", challenge: false, error: String(e && e.name || e).slice(0, 40) }; }
}
const classify = (bot, r) => {
  const blocked = r.status === 401 || r.status === 403 || r.status === 429 || r.challenge || !!r.mitigated;
  const ok = r.status >= 200 && r.status < 300 && !blocked;
  const note = blocked ? (r.mitigated ? `blocked at the edge (cf-mitigated: ${r.mitigated})` : r.challenge ? "served a challenge page" : `refused with HTTP ${r.status}`)
    : ok ? "gets the page" : r.status === 0 ? `no answer (${r.error || "timeout"})` : `HTTP ${r.status}`;
  return { bot, status: r.status, ok, blocked, unknown: !ok && !blocked, note };
};
export async function liveAccess(domain) {
  const url = `https://${domain}/`;
  const [results, browser] = await Promise.all([
    Promise.all(LIVE_BOTS.map(async ([bot, ua]) => classify(bot, await fetchAs(url, ua)))),
    fetchAs(url, BROWSER_UA).then(r => classify("browser", r)),
  ]);
  return { results, browser, blocked: results.filter(r => r.blocked).map(r => r.bot) };
}

// --links: do the llms.txt links on your own domain resolve? (first 15, the ones the author put first)
async function probe(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: "manual", headers: { "user-agent": UA } });
    try { if (r.body) await r.body.cancel(); } catch (e) {}
    return { status: r.status, to: r.headers.get("location") || "" };
  } catch (e) { return { status: 0, to: "" }; }
}
export async function checkLinks(domain, llmsTxt) {
  const links = [...String(llmsTxt || "").matchAll(/\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)].map(m => m[1]);
  const own = [...new Set(links.filter(l => { try { return sameBrand(new URL(l).hostname, domain); } catch (e) { return false; } }))];
  const probed = await Promise.all(own.slice(0, 15).map(async (u) => ({ url: u, ...(await probe(u)) })));
  return {
    checked: probed.length, of: own.length,
    dead: probed.filter(p => p.status === 404 || p.status === 410).map(p => p.url),
    redirects: probed.filter(p => p.status >= 300 && p.status < 400).map(p => p.url + (p.to ? " -> " + p.to : "")),
    errors: probed.filter(p => p.status === 0 || p.status >= 500).map(p => p.url),
  };
}
