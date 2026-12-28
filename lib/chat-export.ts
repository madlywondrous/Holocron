import type { ChatMessage } from '@/lib/chat'
import type { ChatTab, Session } from '@/lib/store'

function getMessageText(msg: ChatMessage): string {
  if (!Array.isArray(msg.parts)) return ''
  return msg.parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return slug || 'chat'
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportSessionsAsJson(sessions: Session[]): void {
  const payload = {
    version: 1,
    app: 'Holocron',
    exportedAt: new Date().toISOString(),
    sessions,
  }
  const dateStamp = new Date().toISOString().slice(0, 10)
  downloadFile(
    `holocron-chats-${dateStamp}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8',
  )
}

export function tabToMarkdown(sessionName: string, tab: ChatTab): string {
  const lines: string[] = [
    `# ${tab.name}`,
    '',
    `- **Session:** ${sessionName}`,
    `- **Model:** ${tab.model}`,
    `- **Exported:** ${new Date().toISOString()}`,
    '',
    '---',
    '',
  ]

  for (const msg of tab.messages) {
    const roleLabel =
      msg.role === 'user' ? 'User' : msg.role === 'assistant' ? 'Assistant' : 'System'
    lines.push(`### ${roleLabel}`)
    lines.push('')
    lines.push(getMessageText(msg))
    lines.push('')
  }

  return lines.join('\n')
}

export function exportTabAsMarkdown(sessionName: string, tab: ChatTab): void {
  const md = tabToMarkdown(sessionName, tab)
  downloadFile(`${slugify(tab.name)}.md`, md, 'text/markdown;charset=utf-8')
}

export function parseImportedSessionsJson(rawText: string): Session[] {
  const parsed: unknown = JSON.parse(rawText)
  let rawSessions: unknown = null

  if (Array.isArray(parsed)) {
    rawSessions = parsed
  } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { sessions?: unknown }).sessions)) {
    rawSessions = (parsed as { sessions: unknown[] }).sessions
  }

  if (!Array.isArray(rawSessions)) {
    throw new Error('Invalid backup format. Expected a Holocron JSON export with a sessions list.')
  }

  const valid = rawSessions.filter(
    (s): s is Session => Boolean(s && typeof s === 'object' && Array.isArray((s as Session).tabs)),
  )

  if (valid.length === 0) {
    throw new Error('No valid chat sessions found in this file.')
  }

  return valid
}
