import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { idbStorage } from '@/lib/idb-storage'
import { apiFetch } from '@/lib/api-url'
import { estimateTextTokens, getModelInfo, getModelSpecs } from '@/lib/models'
import { getMessageText, type ChatMessage } from '@/lib/chat'

export type MemoryCategory = 'identity' | 'preference' | 'fact' | 'task'

export interface MemoryItem {
  id: string
  text: string
  category: MemoryCategory
  createdAt: string
  uses: number
  source?: string
  pinned?: boolean
}

export interface RagDocumentItem {
  id: string
  title: string
  content: string
  docType: string
  chunkCount: number
  charCount: number
  createdAt: string
}

export interface RagChunkMatch {
  id: string
  docId: string
  title: string
  chunkIndex: number
  content: string
  similarity: number
}

interface MemoryStore {
  memories: MemoryItem[]
  ragDocuments: RagDocumentItem[]
  memoryEnabled: boolean
  ragEnabled: boolean
  contextCompactionEnabled: boolean
  contextThresholdPercent: number
  backendOnline: boolean | null

  addMemory: (text: string, category?: MemoryCategory, source?: string) => MemoryItem | null
  updateMemory: (id: string, text: string, category?: MemoryCategory) => void
  removeMemory: (id: string) => void
  clearMemories: () => void
  tidyMemories: () => Promise<{ removed: number }>
  incrementMemoryUses: (ids: string[]) => void

  addRagDocument: (title: string, content: string, docType?: string) => RagDocumentItem | null
  removeRagDocument: (id: string) => void
  clearRagDocuments: () => void

  setMemoryEnabled: (enabled: boolean) => void
  setRagEnabled: (enabled: boolean) => void
  setContextCompactionEnabled: (enabled: boolean) => void
  setContextThresholdPercent: (percent: number) => void
  syncWithBackend: () => Promise<boolean>
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when',
  'at', 'by', 'for', 'with', 'about', 'against', 'between', 'into',
  'through', 'during', 'before', 'after', 'to', 'from', 'up', 'down',
  'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further', 'once',
  'here', 'there', 'all', 'any', 'both', 'each', 'few', 'more', 'most',
  'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same',
  'so', 'than', 'too', 'very', 'can', 'will', 'just', 'should', 'now',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
  'do', 'does', 'did', 'of', 'it', 'its',
])

function tokenize(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/^[.,!?";:()[\]{}]+|[.,!?";:()[\]{}]+$/g, ''))
    .filter((w) => w.length >= 2)
}

function buildSparseVector(text: string): Record<string, number> {
  const tokens = tokenize(text).filter((t) => !STOP_WORDS.has(t))
  const activeTokens = tokens.length > 0 ? tokens : tokenize(text)
  const counts: Record<string, number> = {}
  for (const tok of activeTokens) {
    counts[`w:${tok}`] = (counts[`w:${tok}`] || 0) + 2.0
    if (tok.length >= 4) {
      const prefix = `p:${tok.slice(0, 4)}`
      counts[prefix] = (counts[prefix] || 0) + 1.0
    }
    const padded = `#${tok}#`
    for (let i = 0; i < padded.length - 2; i++) {
      const gram = `g:${padded.slice(i, i + 3)}`
      counts[gram] = (counts[gram] || 0) + 0.35
    }
  }
  const sumSq = Object.values(counts).reduce((acc, v) => acc + v * v, 0)
  const norm = Math.sqrt(sumSq) || 1
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(counts)) {
    out[k] = v / norm
  }
  return out
}

function cosineSimilarity(vecA: Record<string, number>, vecB: Record<string, number>): number {
  let dot = 0
  for (const [k, v] of Object.entries(vecA)) {
    if (vecB[k]) dot += v * vecB[k]
  }
  return Math.max(0, Math.min(1, dot))
}

export function inferMemoryCategory(text: string): MemoryCategory {
  const lower = (text || '').toLowerCase()
  if (/\b(my name is|i am|i'm|call me|i work as|i live in|my role|user's name|user lives)\b/.test(lower)) {
    return 'identity'
  }
  if (/\b(prefer|prefers|like|likes|love|dislike|dislikes|hate|favorite|always use|never use|style)\b/.test(lower)) {
    return 'preference'
  }
  if (/\b(todo|task|deadline|remind|working on|building|goal|project)\b/.test(lower)) {
    return 'task'
  }
  return 'fact'
}

/**
 * Ported from Example/odysseus-dev/src/memory.py `process_inline_memory_command`.
 * Detects inline commands like "remember: I prefer TypeScript and Tailwind".
 */
export function parseInlineMemoryCommand(message: string): {
  isCommand: boolean
  extractedText: string
} {
  const match = /^(?:remember|memorize|save to memory|note to self)[:\-]\s+(.+)$/i.exec(
    (message || '').trim(),
  )
  if (!match) {
    return { isCommand: false, extractedText: '' }
  }
  return { isCommand: true, extractedText: match[1].trim() }
}

/**
 * Ported from Example/odysseus-dev/services/memory/memory_extractor.py `_fallback_memory_candidates`.
 * Extracts durable personal facts from a user prompt automatically.
 */
export function extractCandidateFactsFromText(text: string): Array<{ text: string; category: MemoryCategory }> {
  const cleaned = (text || '').trim()
  if (!cleaned) return []
  const candidates: Array<{ text: string; category: MemoryCategory }> = []

  const add = (fact: string, category: MemoryCategory) => {
    const norm = fact.replace(/\s+/g, ' ').trim()
    if (norm.length >= 4 && norm.length <= 130) {
      candidates.push({ text: norm, category })
    }
  }

  const nameMatch = /\bmy name is\s+([A-Za-z][A-Za-z0-9 .'-]{1,40})\b/i.exec(cleaned)
  if (nameMatch?.[1]) {
    add(`User's name is ${nameMatch[1].trim().replace(/[.,!?]+$/, '')}.`, 'identity')
  }

  const callMeMatch = /\bcall me\s+([A-Za-z][A-Za-z0-9 .'-]{1,40})\b/i.exec(cleaned)
  if (callMeMatch?.[1]) {
    add(`User wants to be called ${callMeMatch[1].trim().replace(/[.,!?]+$/, '')}.`, 'identity')
  }

  const prefMatch = /\bi (prefer|always use|like using|love using|hate|don't like|do not like)\s+([^.!?\n]{3,85})/i.exec(cleaned)
  if (prefMatch?.[1] && prefMatch?.[2]) {
    const verb = prefMatch[1].toLowerCase()
    const target = prefMatch[2].trim().replace(/[.,!?]+$/, '')
    if (verb === 'hate' || verb === "don't like" || verb === 'do not like') {
      add(`User dislikes ${target}.`, 'preference')
    } else {
      add(`User prefers ${target}.`, 'preference')
    }
  }

  const buildMatch = /\bi(?:'m| am) (?:working on|building|developing)\s+([^.!?\n]{3,90})/i.exec(cleaned)
  if (buildMatch?.[1]) {
    add(`User is building ${buildMatch[1].trim().replace(/[.,!?]+$/, '')}.`, 'task')
  }

  return candidates.slice(0, 2)
}

/**
 * Ported from Example/odysseus-dev/src/rag_vector.py `_split_into_chunks`.
 * Sentence-boundary-aware chunking with sliding overlap.
 */
export function splitIntoChunks(text: string, chunkSize = 900, overlap = 180): string[] {
  const cleaned = (text || '').trim()
  if (!cleaned) return []
  if (cleaned.length <= chunkSize) return [cleaned]

  const sentences = cleaned
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean)

  const chunks: string[] = []
  let current: string[] = []
  let currentLen = 0

  for (const sentence of sentences) {
    if (sentence.length > chunkSize) {
      if (current.length > 0) {
        chunks.push(current.join(' '))
        current = []
        currentLen = 0
      }
      const step = Math.max(100, chunkSize - overlap)
      for (let start = 0; start < sentence.length; start += step) {
        chunks.push(sentence.slice(start, start + chunkSize))
      }
      continue
    }

    if (currentLen + sentence.length + 1 > chunkSize && current.length > 0) {
      chunks.push(current.join(' '))
      const overlapSentences: string[] = []
      let overlapLen = 0
      for (let i = current.length - 1; i >= 0; i--) {
        if (overlapLen + current[i].length > overlap) break
        overlapSentences.unshift(current[i])
        overlapLen += current[i].length + 1
      }
      current = overlapSentences
      currentLen = current.reduce((sum, s) => sum + s.length, 0) + Math.max(0, current.length - 1)
    }

    current.push(sentence)
    currentLen += sentence.length + (currentLen > 0 ? 1 : 0)
  }

  if (current.length > 0) {
    chunks.push(current.join(' '))
  }
  return chunks.length > 0 ? chunks : [cleaned]
}

/**
 * Ported from Example/odysseus-dev/src/rag_vector.py `search`.
 * Hybrid 70% vector similarity + 30% keyword overlap over indexed RAG documents.
 */
export function getRelevantRagChunks(
  query: string,
  documents: RagDocumentItem[],
  k = 4,
  threshold = 0.1,
): RagChunkMatch[] {
  const safeDocs = Array.isArray(documents) ? documents : []
  if (!safeDocs.length || !(query || '').trim()) return []

  const qVec = buildSparseVector(query)
  const qWords = new Set(tokenize(query).filter((w) => !STOP_WORDS.has(w)))
  const activeQWords = qWords.size > 0 ? qWords : new Set(tokenize(query))

  const matches: RagChunkMatch[] = []

  for (const doc of safeDocs) {
    if (!doc || !doc.content) continue
    const chunks = splitIntoChunks(doc.content, 900, 180)
    chunks.forEach((chunkText, idx) => {
      const cVec = buildSparseVector(`${doc.title} ${chunkText}`)
      const vecSim = cosineSimilarity(qVec, cVec)

      const docWords = new Set(tokenize(`${doc.title} ${chunkText}`))
      let overlap = 0
      activeQWords.forEach((w) => {
        if (docWords.has(w)) overlap++
      })
      const kwScore = activeQWords.size > 0 ? overlap / activeQWords.size : 0
      const hybridScore = 0.7 * vecSim + 0.3 * kwScore

      if (hybridScore >= threshold) {
        matches.push({
          id: `${doc.id}_c${idx}`,
          docId: doc.id,
          title: doc.title,
          chunkIndex: idx,
          content: chunkText,
          similarity: Number(hybridScore.toFixed(4)),
        })
      }
    })
  }

  matches.sort((a, b) => b.similarity - a.similarity)
  return matches.slice(0, k)
}

/**
 * Ported from Example/odysseus-dev/src/memory.py `get_relevant_memories`.
 * Scores stored memories against the active prompt using hybrid cosine + Jaccard similarity
 * and semantic category boosts (identity, preference, task, fact).
 */
export function getRelevantMemories(
  query: string,
  memories: MemoryItem[],
  maxItems = 8,
  threshold = 0.04,
): MemoryItem[] {
  const safeMemories = Array.isArray(memories) ? memories : []
  if (!safeMemories.length || !(query || '').trim()) {
    return []
  }

  const queryLower = query.toLowerCase()
  const queryTokens = new Set(tokenize(queryLower))
  const queryVec = buildSparseVector(queryLower)

  const identityWords = ['name', 'who', 'i', 'am', 'myself', 'me', 'my', 'background', 'profile']
  const preferenceWords = ['like', 'prefer', 'favorite', 'want', 'style', 'format', 'stack', 'use', 'code', 'write']
  const taskWords = ['todo', 'task', 'project', 'working', 'build', 'app', 'feature', 'next']

  const isIdentityQuery = identityWords.some((w) => queryTokens.has(w))
  const isPreferenceQuery = preferenceWords.some((w) => queryTokens.has(w))
  const isTaskQuery = taskWords.some((w) => queryTokens.has(w))

  const scored: Array<{ score: number; item: MemoryItem }> = []

  for (const item of safeMemories) {
    if (!item || !item.text) continue
    if (item.category === 'identity' || item.pinned) {
      scored.push({ score: isIdentityQuery ? 0.95 : 0.35, item })
      continue
    }

    const memTokens = new Set(tokenize(item.text))
    if (memTokens.size === 0) continue

    let intersection = 0
    memTokens.forEach((tok) => {
      if (queryTokens.has(tok)) intersection++
    })
    const union = new Set([...Array.from(queryTokens), ...Array.from(memTokens)]).size
    const jaccard = union > 0 ? intersection / union : 0
    const cosSim = cosineSimilarity(queryVec, buildSparseVector(item.text))
    let score = 0.65 * cosSim + 0.35 * jaccard

    if (item.category === 'preference') {
      score = Math.max(score, 0.15)
      if (isPreferenceQuery) score *= 1.4
    } else if (item.category === 'task' && isTaskQuery) {
      score = Math.max(score, 0.1) * 1.35
    }

    if (queryLower.includes(item.text.toLowerCase()) || item.text.toLowerCase().includes(queryLower)) {
      score = Math.max(score, 0.8)
    }

    if (score >= threshold) {
      scored.push({ score, item })
    }
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, maxItems).map((entry) => entry.item)
}

/**
 * Ported from Example/odysseus-dev/src/context_compactor.py `trim_for_context`.
 * Protects recent turns and compacts older history into a dense summary header
 * when the conversation approaches the model's context window threshold.
 */
export function compactMessagesForContext(
  messages: ChatMessage[],
  modelId: string,
  thresholdPercent = 85,
): { messages: ChatMessage[]; wasCompacted: boolean; estimatedTokens: number; contextWindow: number } {
  const specs = getModelSpecs(modelId)
  const modelInfo = getModelInfo(modelId)
  const contextWindow = specs?.contextWindow ?? modelInfo.contextWindow ?? 128000
  const clampedThreshold = Math.max(50, Math.min(95, thresholdPercent))
  const tokenBudget = Math.floor(contextWindow * (clampedThreshold / 100)) - 1024

  const estimateMsgTokens = (m: ChatMessage) => estimateTextTokens(getMessageText(m)) + 6
  const totalTokens = messages.reduce((sum, m) => sum + estimateMsgTokens(m), 0)

  if (totalTokens <= tokenBudget || messages.length <= 6) {
    return { messages, wasCompacted: false, estimatedTokens: totalTokens, contextWindow }
  }

  const protectedCount = Math.min(8, Math.max(4, Math.floor(messages.length / 2)))
  const recentMessages = [...messages.slice(-protectedCount)]
  const olderMessages = messages.slice(0, messages.length - protectedCount)

  while (
    recentMessages.length > 2 &&
    recentMessages.reduce((sum, m) => sum + estimateMsgTokens(m), 0) > tokenBudget
  ) {
    recentMessages.shift()
  }

  const summaryLines = olderMessages.slice(-12).map((m) => {
    const snippet = getMessageText(m).replace(/\s+/g, ' ').trim().slice(0, 180)
    return `- ${m.role.toUpperCase()}: ${snippet}${snippet.length >= 180 ? '...' : ''}`
  })

  const summaryMessage: ChatMessage = {
    id: `compacted-summary-${olderMessages.length}`,
    role: 'system',
    metadata: {
      createdAt: new Date().toISOString(),
      model: modelId,
    },
    parts: [
      {
        type: 'text',
        text: `[Conversation summary — ${olderMessages.length} earlier messages compacted to fit context budget]\n${summaryLines.join('\n')}`,
      },
    ],
  }

  const compacted = [summaryMessage, ...recentMessages]
  const finalTokens = compacted.reduce((sum, m) => sum + estimateMsgTokens(m), 0)
  return {
    messages: compacted,
    wasCompacted: true,
    estimatedTokens: finalTokens,
    contextWindow,
  }
}

export const useMemoryStore = create<MemoryStore>()(
  persist(
    (set, get) => ({
      memories: [],
      ragDocuments: [],
      memoryEnabled: true,
      ragEnabled: true,
      contextCompactionEnabled: true,
      contextThresholdPercent: 85,
      backendOnline: null,

      addMemory: (text, category, source = 'user') => {
        const cleaned = (text || '').trim()
        if (!cleaned) return null

        const currentMemories = Array.isArray(get().memories) ? get().memories : []
        const existing = currentMemories.find(
          (m) => m.text.toLowerCase() === cleaned.toLowerCase(),
        )
        if (existing) {
          return existing
        }

        const resolvedCategory = category ?? inferMemoryCategory(cleaned)
        const item: MemoryItem = {
          id: crypto.randomUUID(),
          text: cleaned,
          category: resolvedCategory,
          createdAt: new Date().toISOString(),
          uses: 0,
          source,
          pinned: resolvedCategory === 'identity',
        }

        set((state) => ({
          memories: [item, ...(Array.isArray(state.memories) ? state.memories : [])],
        }))

        // Non-blocking sync to Python backend if running
        apiFetch('/api/memory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item),
        }).catch(() => {})

        return item
      },

      updateMemory: (id, text, category) => {
        const cleaned = (text || '').trim()
        if (!cleaned) return
        let updatedItem: MemoryItem | null = null
        set((state) => ({
          memories: (Array.isArray(state.memories) ? state.memories : []).map((m) => {
            if (m.id !== id) return m
            updatedItem = {
              ...m,
              text: cleaned,
              category: category ?? m.category,
            }
            return updatedItem
          }),
        }))
        if (updatedItem) {
          apiFetch('/api/memory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updatedItem),
          }).catch(() => {})
        }
      },

      removeMemory: (id) => {
        set((state) => ({
          memories: (Array.isArray(state.memories) ? state.memories : []).filter((m) => m.id !== id),
        }))
        apiFetch(`/api/memory?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {})
      },

      clearMemories: () => {
        set({ memories: [] })
        apiFetch('/api/memory?clearAll=true', { method: 'DELETE' }).catch(() => {})
      },

      tidyMemories: async () => {
        const current = Array.isArray(get().memories) ? get().memories : []
        const beforeCount = current.length
        const kept: MemoryItem[] = []
        for (const item of current) {
          const isDup = kept.some((existing) => {
            const sim = cosineSimilarity(
              buildSparseVector(item.text),
              buildSparseVector(existing.text),
            )
            return sim >= 0.8 || existing.text.toLowerCase() === item.text.toLowerCase()
          })
          if (!isDup) kept.push(item)
        }
        set({ memories: kept })

        try {
          const res = await apiFetch(
            '/api/memory',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'tidy' }),
            },
            'tidy',
          )
          if (res.ok) {
            const data = await res.json()
            if (Array.isArray(data.memories)) {
              set({ memories: data.memories })
              return { removed: Number(data.removed) || beforeCount - data.memories.length }
            }
          }
        } catch {
          // Local tidy already applied
        }
        return { removed: Math.max(0, beforeCount - kept.length) }
      },

      incrementMemoryUses: (ids) => {
        if (!ids.length) return
        const idSet = new Set(ids)
        set((state) => ({
          memories: (Array.isArray(state.memories) ? state.memories : []).map((m) =>
            idSet.has(m.id) ? { ...m, uses: (m.uses || 0) + 1 } : m,
          ),
        }))
      },

      addRagDocument: (title, content, docType = 'text') => {
        const cleanedTitle = (title || 'Untitled Document').trim().slice(0, 160)
        const cleanedContent = (content || '').trim()
        if (!cleanedContent) return null

        const chunks = splitIntoChunks(cleanedContent, 900, 180)
        const item: RagDocumentItem = {
          id: `doc_${crypto.randomUUID().slice(0, 12)}`,
          title: cleanedTitle,
          content: cleanedContent,
          docType,
          chunkCount: chunks.length,
          charCount: cleanedContent.length,
          createdAt: new Date().toISOString(),
        }

        set((state) => ({
          ragDocuments: [
            item,
            ...(Array.isArray(state.ragDocuments) ? state.ragDocuments : []).filter(
              (d) => d.title.toLowerCase() !== cleanedTitle.toLowerCase(),
            ),
          ],
        }))

        apiFetch('/api/rag', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: cleanedTitle,
            content: cleanedContent,
            docType,
          }),
        }).catch(() => {})

        return item
      },

      removeRagDocument: (id) => {
        set((state) => ({
          ragDocuments: (Array.isArray(state.ragDocuments) ? state.ragDocuments : []).filter(
            (d) => d.id !== id,
          ),
        }))
        apiFetch(`/api/rag?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {})
      },

      clearRagDocuments: () => {
        set({ ragDocuments: [] })
        apiFetch('/api/rag?clearAll=true', { method: 'DELETE' }).catch(() => {})
      },

      setMemoryEnabled: (enabled) => set({ memoryEnabled: enabled }),
      setRagEnabled: (enabled) => set({ ragEnabled: enabled }),
      setContextCompactionEnabled: (enabled) => set({ contextCompactionEnabled: enabled }),
      setContextThresholdPercent: (percent) =>
        set({ contextThresholdPercent: Math.max(50, Math.min(95, percent)) }),

      syncWithBackend: async () => {
        try {
          const res = await apiFetch('/api/backend-status', { cache: 'no-store' })
          if (!res.ok) {
            set({ backendOnline: false })
            return false
          }
          const statusData = await res.json()
          const online = Boolean(statusData?.online)
          set({ backendOnline: online })
          if (!online) return false

          // Pull memories & RAG documents from Python SQLite backend
          const [memRes, ragRes] = await Promise.all([
            apiFetch('/api/memory', { cache: 'no-store' }),
            apiFetch('/api/rag', { cache: 'no-store' }),
          ])
          if (memRes.ok) {
            const memData = await memRes.json()
            if (Array.isArray(memData?.memories)) {
              set({
                memories: memData.memories.map((bm: Record<string, unknown>) => ({
                  id: String(bm.id || crypto.randomUUID()),
                  text: String(bm.text || ''),
                  category: (bm.category as MemoryCategory) || 'fact',
                  createdAt: String(bm.createdAt || new Date().toISOString()),
                  uses: Number(bm.uses) || 0,
                  source: typeof bm.source === 'string' ? bm.source : undefined,
                  pinned: Boolean(bm.pinned),
                })),
              })
            }
          }
          if (ragRes.ok) {
            const ragData = await ragRes.json()
            if (Array.isArray(ragData?.documents)) {
              set((state) => {
                const localById = new Map(
                  (Array.isArray(state.ragDocuments) ? state.ragDocuments : []).map((d) => [d.id, d]),
                )
                return {
                  ragDocuments: ragData.documents.map((bd: Record<string, unknown>) => {
                    const id = String(bd.id || '')
                    const local = localById.get(id)
                    return {
                      id,
                      title: String(bd.title || 'Untitled Document'),
                      content: local?.content || '',
                      docType: String(bd.docType || 'text'),
                      chunkCount: Number(bd.chunkCount) || 0,
                      charCount: Number(bd.charCount) || 0,
                      createdAt: String(bd.createdAt || new Date().toISOString()),
                    }
                  }),
                }
              })
            }
          }
          return true
        } catch {
          set({ backendOnline: false })
          return false
        }
      },
    }),
    {
      name: 'holocron-memory-store',
      storage: createJSONStorage(() => idbStorage),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState as Partial<MemoryStore>) || {}
        return {
          ...currentState,
          ...persisted,
          memories: Array.isArray(persisted.memories) ? persisted.memories : [],
          ragDocuments: Array.isArray(persisted.ragDocuments) ? persisted.ragDocuments : [],
        }
      },
    },
  ),
)
