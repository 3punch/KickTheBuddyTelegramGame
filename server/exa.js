/**
 * Exa web search — lets the app (or a bot/agent command) pull relevant pages
 * with highlights. Requires EXA_API_KEY; without it the route reports 503.
 */
import Exa from "exa-js";
import { config } from "./config.js";

const MAX_RESULTS = 10;

let client = null;

export const exaEnabled = () => Boolean(config.exaApiKey);

function getClient() {
  if (!config.exaApiKey) {
    throw Object.assign(new Error("exa_not_configured"), { status: 503 });
  }
  if (!client) client = new Exa(config.exaApiKey);
  return client;
}

/**
 * Search the web for `query` and return compact results with highlights.
 * @param {string} query
 * @param {{ numResults?: number }} [options]
 */
export async function searchWeb(query, { numResults = 5 } = {}) {
  const text = String(query || "").trim();
  if (!text) throw Object.assign(new Error("missing_query"), { status: 400 });
  const results = Math.min(MAX_RESULTS, Math.max(1, Math.round(Number(numResults) || 5)));

  const response = await getClient().search(text, {
    type: "auto",
    numResults: results,
    contents: { highlights: true },
  });

  return (response.results || []).map((result) => ({
    title: result.title || "",
    url: result.url,
    publishedDate: result.publishedDate || null,
    author: result.author || null,
    highlights: Array.isArray(result.highlights) ? result.highlights : [],
  }));
}
