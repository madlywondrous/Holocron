'use client'

import { useMemo } from 'react'
import { ChevronDown, ChevronUp, RefreshCw, Star, ToggleLeft, ToggleRight, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ConfiguredEndpoint } from '@/lib/api-key-store'
import { formatContextWindow, getModelSpecs } from '@/lib/models'
import { cn } from '@/lib/utils'

interface EndpointRowCardProps {
  endpoint: ConfiguredEndpoint
  expanded: boolean
  onToggleExpand: () => void
  searchQuery: string
  onSearchChange: (q: string) => void
  isRefreshing: boolean
  isProbing?: boolean
  probeSummary?: string
  onRefresh: () => void
  onProbeAccess?: () => void
  onToggleEnabled: () => void
  onDelete: () => void
  onToggleModelHidden: (modelId: string) => void
  onSetAllModelsHidden: (hideAll: boolean) => void
  favoriteModels: string[]
  onToggleFavorite: (modelId: string) => void
}

export function EndpointRowCard({
  endpoint,
  expanded,
  onToggleExpand,
  searchQuery,
  onSearchChange,
  isRefreshing,
  isProbing,
  probeSummary,
  onRefresh,
  onProbeAccess,
  onToggleEnabled,
  onDelete,
  onToggleModelHidden,
  onSetAllModelsHidden,
  favoriteModels,
  onToggleFavorite,
}: EndpointRowCardProps) {
  const safeModels = useMemo(
    () => (Array.isArray(endpoint.models) ? endpoint.models : []),
    [endpoint.models],
  )
  const hiddenSet = useMemo(
    () => new Set(Array.isArray(endpoint.hiddenModels) ? endpoint.hiddenModels : []),
    [endpoint.hiddenModels],
  )
  const verifiedSet = useMemo(
    () =>
      endpoint.kind === 'api' && Array.isArray(endpoint.verifiedModels)
        ? new Set(endpoint.verifiedModels)
        : null,
    [endpoint.kind, endpoint.verifiedModels],
  )

  const activeCount = useMemo(() => {
    if (verifiedSet) {
      return safeModels.filter(
        (m) => m && !hiddenSet.has(m.id) && verifiedSet.has(m.id),
      ).length
    }
    return safeModels.filter((m) => m && !hiddenSet.has(m.id)).length
  }, [safeModels, hiddenSet, verifiedSet])

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const base = !q
      ? safeModels
      : safeModels.filter(
          (m) => m && (m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)),
        )
    // Put verified/visible models first
    return [...base].sort((a, b) => {
      const aActive = !hiddenSet.has(a.id) && (!verifiedSet || verifiedSet.has(a.id)) ? 0 : 1
      const bActive = !hiddenSet.has(b.id) && (!verifiedSet || verifiedSet.has(b.id)) ? 0 : 1
      return aActive - bActive
    })
  }, [safeModels, searchQuery, hiddenSet, verifiedSet])

  const maskedKey =
    endpoint.apiKey && endpoint.apiKey.length > 8
      ? `${endpoint.apiKey.slice(0, 4)}•••${endpoint.apiKey.slice(-4)}`
      : null

  return (
    <div
      className={cn(
        'rounded-xl border transition-colors overflow-hidden',
        endpoint.enabled
          ? 'border-border/50 bg-card/50'
          : 'border-border/30 bg-muted/10 opacity-60',
      )}
    >
      <div
        onClick={onToggleExpand}
        className="flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-muted/30 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={cn(
              'h-2 w-2 rounded-full flex-shrink-0',
              !endpoint.enabled
                ? 'bg-muted-foreground/40'
                : endpoint.online === false
                  ? 'bg-destructive'
                  : 'bg-emerald-500',
            )}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-foreground truncate">{endpoint.name}</span>
              {maskedKey && (
                <span className="rounded bg-muted/70 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground shrink-0">
                  {maskedKey}
                </span>
              )}
              <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                {activeCount} {verifiedSet ? 'verified' : 'models'}
              </span>
              {typeof endpoint.latencyMs === 'number' && (
                <span className="hidden sm:inline text-[11px] font-mono text-muted-foreground/70 shrink-0">
                  {endpoint.latencyMs}ms
                </span>
              )}
            </div>
            {endpoint.error && (
              <p className="text-[11px] text-destructive truncate mt-0.5">{endpoint.error}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
          <Button
            size="icon"
            variant="ghost"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            title="Refresh models"
            aria-label="Refresh models"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')} strokeWidth={1.7} />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={onToggleEnabled}
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            title={endpoint.enabled ? 'Disable' : 'Enable'}
            aria-label={endpoint.enabled ? 'Disable endpoint' : 'Enable endpoint'}
          >
            {endpoint.enabled ? (
              <ToggleRight className="h-4 w-4" strokeWidth={1.7} />
            ) : (
              <ToggleLeft className="h-4 w-4" strokeWidth={1.7} />
            )}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={onDelete}
            className="h-7 w-7 text-muted-foreground hover:text-destructive"
            title="Remove"
            aria-label="Remove endpoint"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
          </Button>
          <button
            type="button"
            onClick={onToggleExpand}
            className="h-7 w-7 flex items-center justify-center rounded text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Toggle models list"
          >
            {expanded ? (
              <ChevronUp className="h-4 w-4" strokeWidth={1.7} />
            ) : (
              <ChevronDown className="h-4 w-4" strokeWidth={1.7} />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-border/40 bg-background/40 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Input
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={`Filter ${safeModels.length} models...`}
              className="h-7 text-xs bg-background max-w-[220px]"
            />
            <div className="flex items-center gap-1.5">
              {onProbeAccess && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onProbeAccess}
                  disabled={isProbing || safeModels.length === 0}
                  className="h-6 px-2 text-[10px]"
                  title="Check which models this key can access"
                >
                  {isProbing ? 'Testing...' : 'Test Access'}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onSetAllModelsHidden(false)}
                className="h-6 px-2 text-[10px] text-muted-foreground hover:text-foreground"
              >
                Show All
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onSetAllModelsHidden(true)}
                className="h-6 px-2 text-[10px] text-muted-foreground hover:text-foreground"
              >
                Hide All
              </Button>
            </div>
          </div>

          {probeSummary && (
            <p className="text-[11px] text-muted-foreground px-0.5">{probeSummary}</p>
          )}

          <div className="max-h-48 overflow-y-auto scrollbar-thin grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
            {filteredModels.map((model) => {
              const isHidden = hiddenSet.has(model.id)
              const isUnverified = Boolean(verifiedSet && !verifiedSet.has(model.id))
              const isFav = favoriteModels.includes(model.id)
              const specs = getModelSpecs(model.id)
              const ctx = model.contextWindow ?? specs?.contextWindow

              return (
                <div
                  key={model.id}
                  onClick={() => onToggleModelHidden(model.id)}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition-colors',
                    isHidden || isUnverified
                      ? 'border-border/30 bg-muted/10 text-muted-foreground opacity-55'
                      : 'border-border/50 bg-card/80 hover:border-border text-foreground',
                  )}
                >
                  <div className="min-w-0 flex-1 flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!isHidden}
                      onChange={() => {}}
                      className="rounded border-border accent-primary pointer-events-none"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{model.label}</div>
                      <div className="text-[10px] font-mono text-muted-foreground truncate">
                        {model.id.replace(/^custom:/, '')}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {verifiedSet && !isUnverified && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Verified working" />
                    )}
                    {ctx && (
                      <span className="rounded bg-muted/60 px-1 py-0.5 text-[10px] font-mono text-muted-foreground">
                        {formatContextWindow(ctx)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onToggleFavorite(model.id)
                      }}
                      className={cn(
                        'p-0.5 rounded transition-colors',
                        isFav ? 'text-amber-400' : 'text-muted-foreground/30 hover:text-foreground',
                      )}
                      title={isFav ? 'Unfavorite' : 'Favorite'}
                    >
                      <Star className={cn('h-3.5 w-3.5', isFav && 'fill-current')} strokeWidth={1.7} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
