# Toolyfi — Search Indexing & Off-Page Authority Playbook (Step 3)

Now that the on-site structure is split cleanly into two topical silos — **English AI, LLM & Developer Workbench (`https://toolyfi.com/`)** and **Portuguese Seller Hub (`https://toolyfi.com/pt-br/`)** — traffic requires two things Google cannot generate on its own: **clean re-crawl** and **external referring links / brand mentions**.

---

## 1. Search Console & Bing Webmaster Setup (Day 1 After Publish)

1. **Google Search Console (`https://search.google.com/search-console`):**
   - Submit **both** sitemaps under *Indexing → Sitemaps*:
     - `https://toolyfi.com/sitemap.xml` (English AI, LLM, Dev & Archive)
     - `https://toolyfi.com/pt-br/sitemap.xml` (Brazilian Portuguese Seller Hub)
   - Use **URL Inspection → Request Indexing** on your highest-signal pages first:
     1. `https://toolyfi.com/`
     2. `https://toolyfi.com/pt-br/`
     3. `https://toolyfi.com/llm-api-cost-calculator.html`
     4. `https://toolyfi.com/llm-vram-calculator.html`
     5. `https://toolyfi.com/mcp-config-generator.html`
     6. `https://toolyfi.com/agents-md-generator.html`
     7. `https://toolyfi.com/json-to-toon.html`
     8. `https://toolyfi.com/rag-text-chunker.html`
2. **Bing Webmaster Tools + IndexNow (`https://www.bing.com/webmasters`):**
   - Import directly from Google Search Console (takes ~1 minute) and submit both sitemaps. Bing feeds DuckDuckGo and ChatGPT/Copilot search citations.

---

## 2. Fixing Brand Confusion (`Toolyfi` vs `toolify.ai`)

Because `toolify.ai` is a large AI directory, brand queries currently get autocorrected or outranked. Every external bio, GitHub README, and directory listing should use consistent entity phrasing:
- **Brand Title:** `Toolyfi — Browser-Local AI, LLM & Developer Utilities`
- **Short Description:** `Free client-side calculators and generators for AI builders (LLM API Cost, GPU VRAM, MCP configs, AGENTS.md, llms.txt, JSON-to-TOON, RAG chunking) — zero sign-ups, zero server uploads.`

---

## 3. High-Leverage Backlink & Launch Channels (Weeks 1–4)

Focus on niche developer/AI targets where your 8 specialized tools genuinely solve pain points (avoid generic spam directories):

### A. GitHub Awesome Lists (High-Authority Editorial Backlinks)
Open clean, value-first PRs adding the specific tool (not just the homepage) where relevant:
- **LLM VRAM Calculator** (`/llm-vram-calculator.html`) → local LLM / Ollama / `llama.cpp` resource lists
- **MCP Config Generator** (`/mcp-config-generator.html`) → Model Context Protocol (`awesome-mcp-*`) community resource lists
- **llms.txt Generator** (`/llms-txt-generator.html`) & **Toolyfi `/llms.txt`** → `llms.txt` directory & validator showcases
- **AGENTS.md Generator** (`/agents-md-generator.html`) → AI coding agent / Cursor rules resource lists
- **JSON to TOON Converter** (`/json-to-toon.html`) → TOON ecosystem / LLM token optimization repos

### B. Technical Walkthrough Posts (Dev.to, Hashnode, Medium)
Write 2 concise, practical tutorials (linking organically to the browser-local tool):
1. *"How much VRAM does Llama / Qwen / DeepSeek actually need with KV cache?"* → embeds concrete examples + links to `/llm-vram-calculator.html` and `/llm-api-cost-calculator.html`.
2. *"Cutting structured LLM prompt tokens with TOON + MCP + AGENTS.md"* → links to `/json-to-toon.html`, `/mcp-config-generator.html`, and `/agents-md-generator.html`.

### C. Developer Communities & Product Launches
- **Hacker News (`Show HN`)** & **`r/LocalLLaMA` / `r/ClaudeAI` / `r/cursor` / `r/webdev`**: Share your zero-upload, browser-local LLM toolkit (use `node scripts/reddit-draft.js` with `reddit/tool-catalog.json` to draft helpful replies only where subreddit rules permit links, with clear founder disclosure).
- **AlternativeTo / SaaSHub / MicroLaunch**: List **Toolyfi** under *Developer Tools → AI Utilities* (emphasizing 100% client-side execution).
- **Portuguese Seller Communities (WhatsApp/YouTube/Reddit BR)**: Share `https://toolyfi.com/pt-br/` cleanly with Brazilian Shopee/Mercado Livre sellers who search in Portuguese for fee & label tools.

---

## 4. Tracking Progress (Every 14 Days)

- Check Google Search Console **Queries** for exact long-tail terms (`llm vram calculator`, `mcp config generator`, `json to toon`, `agents.md generator`, `calculadora shopee 2026`).
- Run `npm run seo-check` before every deploy so broken links, stale sitemaps, or language leaks never return.
