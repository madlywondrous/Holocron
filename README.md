# Holocron

A multi-session, multi-tab AI chat workspace built with **Next.js 15**, **React 18**, **Tailwind CSS**, and a **Python Backend Engine** (`backend/`).

## Features

- **Universal BYOK & Local LLM Registry**:
  - **15 Cloud API Presets**: OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, Groq, xAI Grok, Mistral AI, Together AI, Fireworks AI, NVIDIA NIM, Perplexity Sonar, Featherless.ai, Z.AI (Zhipu GLM), and Custom OpenAI-compatible URLs.
  - **Local LLM Servers**: One-click connection for **Ollama** (`:11434`), **LM Studio** (`:1234`), **vLLM**, and **llama.cpp** with automatic `/v1/models` and `/api/tags` discovery.
  - **Expandable Endpoint Cards**: Live connection probing (`ms` latency), per-model visibility checkboxes, and `★` favorite model pinning.
- **Per-Turn & Cumulative Telemetry**:
  - Tracks **Input / Output / Reasoning / Total tokens**, **Tokens/sec (`tok/s`)**, **Time-to-First-Token (`TTFT`)**, **total latency**, **USD turn & tab cost**, and a circular **SVG Context-Window Usage Ring** with an interactive **Message Stats** popover.
- **Live Reasoning Accordions**:
  - Automatically extracts `<think>...</think>` blocks and reasoning streams into collapsible **Thought process** accordions.
- **Cross-Chat Memory, Hybrid RAG & Context Compaction**:
  - **Persistent Python SQLite + Browser IndexedDB**: Works seamlessly with the local Python backend (`backend/data/holocron.db` on `:8000`) and falls back to browser IndexedDB (`holocron-db`) when running standalone in the browser.
  - **Cross-Chat Memory**: Auto-extracts durable user facts from conversations, supports inline `remember: ...` commands, and deduplicates memories via **Tidy**.
  - **Hybrid RAG Knowledge Base**: Sentence-boundary document chunking with hybrid **70% vector cosine + 30% keyword overlap** retrieval across uploaded/pasted documents.
  - **Auto Context Compaction**: Summarizes older turns automatically when a conversation exceeds your configured context threshold (`50%–95%`).

## Quick Start

```bash
# Start both the Python Backend (:8000) and Next.js Frontend (:3000)
make dev
```

Or run individual services:

```bash
make backend        # Start only the Python backend on http://127.0.0.1:8000
make dev-frontend   # Start only the Next.js frontend on http://localhost:3000
make check          # Run ESLint + TypeScript typecheck
```
