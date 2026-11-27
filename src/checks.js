// The scoring rules, with no network access. These are the same deterministic checks the zRev AEO Lens and the
// llms.txt generator at zrev.ai run, so a site scores the same here as it does there.

export const AI_BOTS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-Web", "anthropic-ai", "PerplexityBot", "Perplexity-User", "Google-Extended", "CCBot", "Bytespider", "meta-externalagent"];

export function cleanDomain(raw) {
  let d = String(raw || "").trim().toLowerCase();
  d = d.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  if (!/^[a-z0-9][a-z0-9.-]{1,80}\.[a-z]{2,24}$/.test(d)) return null;
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(d)) return null;
  return d;
}

export function pick(html, re) { const m = String(html || "").match(re); return m ? m[1].trim() : ""; }

export function unent(t) {
  return String(t || "").replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n));
}

// notion.so linking to notion.com is the same brand on another TLD, not an off-domain link
export function sameBrand(host, domain) {
  host = String(host || "").toLowerCase(); domain = String(domain || "").toLowerCase();
  if (host === domain || host.endsWith("." + domain)) return true;
  const label = h => { const parts = h.split("."); return parts.length >= 2 ? parts[parts.length - 2] : h; };
  return label(host) === label(domain) && label(domain).length >= 4;
}

// A file counts as an llms.txt only when it is text, not an HTML page served at that path.
export function isLlmsTxt(txt) { return !!(txt && txt.length > 40 && !/^\s*</.test(txt)); }

// The seven llms.txt checks. Each carries a fix line for when it fails.
export function llmsChecks(domain, existing) {
  existing = String(existing || "").replace(/\r\n/g, "\n");
  const checks = [];
  const add = (ok, label, fix) => checks.push({ ok, label, fix: ok ? "" : fix });
  add(/^#\s+.+/m.test(existing), "Has a top-level # title", "Put a \"# Company name\" line at the top so a reader knows whose file this is.");
  add(/^>\s+.+/m.test(existing), "Has a > summary blockquote", "Add a \"> one sentence on what you do and for whom\" line under the title. Assistants quote it almost word for word.");
  const links = [...existing.matchAll(/\[[^\]]+\]\((https?:\/\/[^)]+)\)/g)];
  add(links.length >= 3, `Links to key pages (${links.length} found)`, "Link the pages that answer buyer questions: product, pricing, docs, about, contact.");
  // External links (docs hosts, app stores, social) are fine in moderation: the check passes while at
  // least 80% of links stay on the domain.
  const off = links.filter(l => { try { return !sameBrand(new URL(l[1]).hostname, domain); } catch (e) { return true; } });
  const offHosts = [...new Set(off.map(l => { try { return new URL(l[1]).hostname; } catch (e) { return l[1]; } }))].slice(0, 4);
  add(links.length > 0 && (links.length - off.length) / links.length >= 0.8,
    off.length ? `Links mostly stay on the domain (${off.length} external, allowed)` : "Links stay on the domain",
    links.length ? `${off.length} of ${links.length} links leave ${domain} (${offHosts.join(", ")}). The file is a map of your own site: keep at least 80% of links on it.` : "Add links to your own pages.");
  add(/^##\s+.+/m.test(existing), "Uses ## sections to organize", "Group the links under ## headings (Pages, Docs, Company) so a reader can skip to what it needs.");
  add(existing.length > 300, `Substantial content (${existing.length} chars)`, "Under 300 characters says almost nothing. One factual line per key page gets you past it.");
  add(existing.length < 30000, "Not bloated (under 30KB)", `${Math.round(existing.length / 1024)}KB is more than readers take in. Keep the pages that matter; move the full text to llms-full.txt.`);
  const score = Math.round(checks.filter(c => c.ok).length / checks.length * 100);
  return { checks, score };
}

// Parse robots.txt for AI-crawler treatment. Coarse on purpose: "who is fully blocked" and "who has rules at all".
export function robotsAiSummary(txt) {
  if (!txt || /^\s*</.test(txt)) return { exists: false, blocked: [], mentioned: [], line: "No robots.txt (all crawlers allowed by default)" };
  const groups = [];
  let cur = null;
  for (const raw of String(txt).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^user-agent:\s*(.+)$/i);
    if (m) {
      if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(m[1].trim());
      continue;
    }
    const r = line.match(/^(dis)?allow:\s*(.*)$/i);
    if (r && cur) cur.rules.push({ dis: !!r[1], path: r[2].trim() });
  }
  const blocked = [], mentioned = [];
  for (const bot of AI_BOTS) {
    const g = groups.find(g2 => g2.agents.some(a => a.toLowerCase() === bot.toLowerCase()));
    if (!g) continue;
    mentioned.push(bot);
    if (g.rules.some(r => r.dis && r.path === "/")) blocked.push(bot);
  }
  let line;
  if (blocked.length) line = "Blocks " + blocked.join(", ");
  else if (mentioned.length) line = "Has rules for " + mentioned.join(", ") + " (none fully blocked)";
  else line = "No AI-crawler rules (AI crawlers allowed)";
  return { exists: true, blocked, mentioned, line };
}

// Structured data on one page: the top-level types, and what the nodes declare.
const ORG_RE = /Organization|Corporation|Company|LocalBusiness|ProfessionalService/i;
const OFFER_RE = /^(Service|Product|SoftwareApplication|WebApplication|MobileApplication|ProductGroup)$/i;
export function structuredData(html) {
  const types = new Set();
  const nodes = [];
  const walk = (o, top) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(x => walk(x, top));
    const t = o["@type"] ? (Array.isArray(o["@type"]) ? o["@type"] : [o["@type"]]).map(x => String(x)) : [];
    if (t.length) { nodes.push({ t, o }); if (top) t.forEach(x => types.add(x.slice(0, 40))); }
    if (o["@graph"]) walk(o["@graph"], top);
    for (const k of Object.keys(o)) if (k !== "@graph" && o[k] && typeof o[k] === "object") walk(o[k], false);
  };
  let blocks = 0, bad = 0;
  for (const m of String(html || "").matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    blocks++;
    try { walk(JSON.parse(m[1]), true); } catch (e) { bad++; }
  }
  const has = (v) => Array.isArray(v) ? v.length > 0 : !!v;
  const str = (v) => typeof v === "string" && v.trim().length > 20;
  const orgs = nodes.filter(n => n.t.some(x => ORG_RE.test(x)));
  const sites = nodes.filter(n => n.t.includes("WebSite"));
  const checks = blocks ? [
    { ok: orgs.some(n => n.o.name && n.o.url), label: "Organization declared with a name and url", fix: "Declare an Organization node (name, url, logo, sameAs): it is the anchor every other node hangs off." },
    { ok: orgs.some(n => has(n.o.logo) || has(n.o.image)), label: "Organization carries a logo", fix: "Give the Organization node a logo. Search results and answer cards use it." },
    { ok: orgs.some(n => has(n.o.sameAs)), label: "Organization links its other profiles (sameAs)", fix: "Add sameAs links (LinkedIn, X, Crunchbase, app stores) so assistants can confirm the company elsewhere." },
    { ok: orgs.some(n => str(n.o.description)) || sites.some(n => str(n.o.description)), label: "Organization or WebSite has a description", fix: "Put a one-paragraph description on the Organization or WebSite node: it is the sentence a model quotes." },
    { ok: nodes.some(n => n.t.some(x => OFFER_RE.test(x)) && str(n.o.description)), label: "An offering is described (Service, Product or SoftwareApplication)", fix: "Describe what you sell in a Service, Product or SoftwareApplication node with a real description." },
    { ok: bad === 0, label: `Every JSON-LD block parses (${blocks - bad} of ${blocks})`, fix: "A JSON-LD block does not parse (a stray comma or quote). Machines skip the whole block." },
  ] : [];
  // same detection the Lens uses for its score: any ld+json script on the homepage
  const present = /<script[^>]+application\/ld\+json/i.test(html || "");
  return { present, types: [...types].slice(0, 8), checks };
}

// Where a score sits against The State of AEO in B2B SaaS, 2026 (251 companies, zRev AI).
// Dataset: https://doi.org/10.5281/zenodo.23054243
export const PEER = {
  n: 828, median: 86, q3: 100, perfect: 273,
  bands: [[25, 49, 10.4], [50, 74, 30.2], [75, 99, 26.0]],
};
export function peerBand(score) {
  const s = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  let below = 0;
  for (const [lo, hi, pct] of PEER.bands) {
    if (s > hi) below += pct;
    else if (s >= lo) { below += pct * ((s - lo) / (hi - lo + 1)); break; }
  }
  const perfectPct = Math.round(PEER.perfect / PEER.n * 100);
  const line = s >= 100
    ? `Level with the ${PEER.perfect} of ${PEER.n} B2B software companies (${perfectPct}%) that scored 100 in the 2026 study.`
    : `Ahead of about ${Math.round(below)}% of ${PEER.n} B2B software companies in the 2026 study (median ${PEER.median}).`;
  return { score: s, ahead: s >= 100 ? 100 - perfectPct : Math.round(below), line };
}

// The one number: half the llms.txt grade, a quarter for structured data, a quarter for open crawler access.
export function aeoScore({ llmsScore, jsonld, blocked }) {
  return Math.round((llmsScore || 0) * 0.5 + (jsonld ? 25 : 0) + (blocked && blocked.length ? 0 : 25));
}
