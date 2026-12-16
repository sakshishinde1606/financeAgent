<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know
## Project context
AlphaQuant: Next.js 16 (app/) + FastAPI quant engine (quantitative_engine/) + Vercel Postgres + Groq LLM + Tavily news.

## Rules for all changes
- Make only the changes requested in the current task. No unrelated refactors.
- Never read, print, or modify .env.local or any secrets. Use env var names only; add new ones to .env.example.
- Be honest: code, comments, UI text and prompts must describe only what the code actually does.
- Run lint/tests/build relevant to your change before finishing, and report results.
- Do NOT run git commit. Finish with a summary of files changed and a suggested commit message.
This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->
