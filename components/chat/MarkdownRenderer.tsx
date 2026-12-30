import React, { useMemo, useState, useCallback } from 'react'
import { Check, Copy, Download, WrapText } from 'lucide-react'
import ReactMarkdown, { type Components, type Options as ReactMarkdownOptions } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeHighlight from 'rehype-highlight'
import rehypeKatex from 'rehype-katex'
import { cn } from '@/lib/utils'
import 'katex/dist/katex.min.css' // Import KaTeX styles for math rendering

interface MarkdownRendererProps {
  content: string
  className?: string
  isStreaming?: boolean
}

function CodeBlockCopyButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      const textArea = document.createElement('textarea')
      textArea.value = code
      textArea.style.position = 'fixed'
      textArea.style.top = '0'
      textArea.style.left = '0'
      textArea.style.opacity = '0'
      document.body.appendChild(textArea)
      textArea.select()
      document.execCommand('copy')
      document.body.removeChild(textArea)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    }
  }, [code])

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
      title="Copy code"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-emerald-500" strokeWidth={2} />
          <span>Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" strokeWidth={1.6} />
          <span>Copy</span>
        </>
      )}
    </button>
  )
}

function extractCodeLanguage(node: React.ReactNode): string {
  if (React.isValidElement(node)) {
    const className = (node.props as { className?: string })?.className ?? ''
    const match = /language-([a-zA-Z0-9_+#-]+)/.exec(className)
    if (match?.[1]) return match[1]
  }
  return 'code'
}

function extractTextContent(node: React.ReactNode): string {
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (!node) return ''
  if (Array.isArray(node)) return node.map(extractTextContent).join('')
  if (typeof node === 'object' && 'props' in node) {
    return extractTextContent((node as React.ReactElement).props.children)
  }
  return ''
}

const LANG_EXT_MAP: Record<string, string> = {
  javascript: 'js',
  typescript: 'ts',
  tsx: 'tsx',
  jsx: 'jsx',
  python: 'py',
  bash: 'sh',
  shell: 'sh',
  sh: 'sh',
  zsh: 'sh',
  json: 'json',
  yaml: 'yml',
  yml: 'yml',
  html: 'html',
  css: 'css',
  sql: 'sql',
  rust: 'rs',
  go: 'go',
  markdown: 'md',
  md: 'md',
  text: 'txt',
}

function CodeBlock({ children }: { children: React.ReactNode }) {
  const [wrapped, setWrapped] = useState(false)
  const codeText = extractTextContent(children)
  const language = extractCodeLanguage(children)

  const handleDownload = useCallback(() => {
    const ext = LANG_EXT_MAP[language.toLowerCase()] ?? 'txt'
    const blob = new Blob([codeText], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `snippet.${ext}`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, [codeText, language])

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-border/60 bg-card/60">
      <div className="flex items-center justify-between gap-2 border-b border-border/40 bg-muted/30 px-3 py-1.5">
        <span className="font-mono text-[11px] text-muted-foreground lowercase">
          {language}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setWrapped((prev) => !prev)}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] transition-colors',
              wrapped
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
            )}
            title={wrapped ? 'Disable word wrap' : 'Enable word wrap'}
            aria-label="Toggle word wrap"
            aria-pressed={wrapped}
          >
            <WrapText className="h-3 w-3" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
            title="Download snippet"
            aria-label="Download snippet"
          >
            <Download className="h-3 w-3" strokeWidth={1.6} />
          </button>
          <CodeBlockCopyButton code={codeText} />
        </div>
      </div>
      <pre
        className={cn(
          '!my-0 !rounded-none !border-0 !bg-transparent p-3.5 font-mono text-[13px] leading-relaxed',
          wrapped ? 'whitespace-pre-wrap break-words' : 'overflow-x-auto',
        )}
      >
        {children}
      </pre>
    </div>
  )
}

const markdownComponents: Components = {
  h1: ({ children }) => <h1 className="first:mt-0 mb-2.5 mt-4 text-lg font-bold text-foreground">{children}</h1>,
  h2: ({ children }) => <h2 className="first:mt-0 mb-2 mt-3.5 text-base font-bold text-foreground">{children}</h2>,
  h3: ({ children }) => <h3 className="first:mt-0 mb-1.5 mt-3 text-[15px] font-semibold text-foreground">{children}</h3>,
  h4: ({ children }) => <h4 className="first:mt-0 mb-1 mt-2 text-sm font-semibold text-foreground">{children}</h4>,
  h5: ({ children }) => <h5 className="first:mt-0 mb-1 mt-2 text-xs font-semibold text-foreground">{children}</h5>,
  h6: ({ children }) => <h6 className="first:mt-0 mb-1 mt-2 text-xs font-medium text-foreground">{children}</h6>,
  p: ({ children }) => <p className="last:mb-0 mb-3 leading-6 text-foreground/90">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic text-foreground/90">{children}</em>,
  del: ({ children }) => <del className="line-through text-foreground/70">{children}</del>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
      {children}
    </a>
  ),
  ul: ({ children }) => <ul className="mb-4 ml-4 list-disc space-y-1 text-foreground/90">{children}</ul>,
  ol: ({ children }) => <ol className="mb-4 ml-4 list-decimal space-y-1 text-foreground/90">{children}</ol>,
  li: ({ children }) => <li className="pl-1 leading-relaxed">{children}</li>,
  input: ({ type, checked, disabled }) => {
    if (type === 'checkbox') {
      return <input type="checkbox" checked={checked} disabled={disabled} className="mr-2 scale-90 accent-primary" readOnly />
    }

    return <input type={type} checked={checked} disabled={disabled} readOnly />
  },
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ className, children }) => {
    if (!className) {
      return (
        <code className="mx-0.5 rounded-md border border-border/60 bg-muted/75 px-1.5 py-[1px] font-mono text-[0.9em] text-foreground">
          {children}
        </code>
      )
    }

    return (
      <code className={cn('block p-0 font-mono text-sm leading-relaxed', className)}>
        {children}
      </code>
    )
  },
  hr: () => <hr className="my-6 border-border/40" />,
  blockquote: ({ children }) => (
    <blockquote className="my-4 rounded-r-md border-l-4 border-primary/30 bg-muted/10 py-2 pl-4 italic text-foreground/80">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-lg border border-border/40">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-border/40 bg-muted/50">{children}</thead>,
  tbody: ({ children }) => <tbody className="divide-y divide-border/20">{children}</tbody>,
  th: ({ children }) => (
    <th className="border-r border-border/20 px-4 py-3 text-left font-semibold text-foreground last:border-r-0">{children}</th>
  ),
  td: ({ children }) => (
    <td className="border-r border-border/20 px-4 py-3 align-top text-foreground/90 last:border-r-0">{children}</td>
  ),
}

const rehypePlugins = [
  [rehypeHighlight, { ignoreMissing: true }],
  rehypeKatex
] as unknown as NonNullable<ReactMarkdownOptions['rehypePlugins']>
const remarkPlugins = [remarkGfm, remarkMath] as unknown as NonNullable<ReactMarkdownOptions['remarkPlugins']>

export const MarkdownRenderer = React.memo(function MarkdownRenderer({
  content,
  className,
  isStreaming = false,
}: MarkdownRendererProps) {
  const processedContent = useMemo(() => {
    if (!content) {
      return ''
    }

    return content.trim().replace(/\n{3,}/g, '\n\n')
  }, [content])

  if (!processedContent) {
    return null
  }

  return (
    <div
      className={cn(
        'markdown-body text-sm leading-6',
        isStreaming && 'markdown-streaming',
        className,
      )}
    >
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={markdownComponents}>
        {processedContent}
      </ReactMarkdown>
    </div>
  )
})
