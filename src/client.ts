/**
 * dsh-plugin-jarvis-core — browser half.
 * A one-line, non-blocking status pill in the official `shell.bottom` slot.
 * Safe when Better Sidebar is disabled: this slot belongs to the shell.
 */

declare const window: any
declare const fetch: any
declare const setInterval: any
declare const clearInterval: any
declare const AbortController: any

type Status = { strict: boolean; phase: string; tool: string; saved: number }

window.__ModuleLoader__.load({
  id: '@local/dsh-plugin-jarvis-core',
  factory(require: any) {
    const React = require('react')
    const h = React.createElement

    const ENDPOINT = '/api/dsh-plugin-jarvis-core/state'
    const GLOBAL_ENDPOINT = '/api/dsh-global-instruction/state'
    const EMPTY: Status = { strict: false, phase: 'OBSERVE', tool: '', saved: 0 }

    function currentSessionId(props: any): string | undefined {
      const useSessions = props?.useSessions
      if (typeof useSessions !== 'function') return undefined
      try {
        const value = useSessions((state: any) => state?.current ?? state?.session ?? state)
        if (typeof value === 'string') return value
        return value?.id
      } catch {
        return undefined
      }
    }

    function Pill(props: any) {
      const sessionId = currentSessionId(props)
      const [status, setStatus] = React.useState(EMPTY) as [Status, (value: Status) => void]
      const [globalState, setGlobalState] = React.useState('') as [string, (value: string) => void]

      React.useEffect(() => {
        let alive = true
        let controller: any
        const load = () => {
          try {
            const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''
            fetch(ENDPOINT + query, { signal: controller.signal, headers: { accept: 'application/json' } })
              .then((r: any) => r.ok ? r.json() : null)
              .then((data: any) => {
                if (!alive || !data?.ok) return
                setStatus({
                  strict: Boolean(data.strict),
                  phase: String(data.phase || 'OBSERVE'),
                  tool: String(data.tool || ''),
                  saved: Number(data.saved) || 0,
                })
              })
              .catch(() => {})
          } catch {
            // Status is decorative; never disturb the shell.
          }
        }
        const loadGlobal = () => {
          try {
            fetch(GLOBAL_ENDPOINT, { signal: controller.signal, headers: { accept: 'application/json' } })
              .then((r: any) => r.ok ? r.json() : null)
              .then((data: any) => {
                if (!alive || !data?.ok) return
                setGlobalState(data.enabled === false ? 'OFF' : Number(data.length) ? 'ON' : 'EMPTY')
              })
              .catch(() => {})
          } catch {
            // Global Instruction may be absent; the pill stays decorative.
          }
        }
        const loadAll = () => {
          try {
            controller = new AbortController()
            load()
            loadGlobal()
          } catch {}
        }
        loadAll()
        const timer = setInterval(loadAll, 2500)
        return () => {
          alive = false
          clearInterval(timer)
          try { controller?.abort() } catch {}
        }
      }, [sessionId])

      const strict = status.strict
      const globalSuffix = strict ? ' | GLOBAL: SKIP' : (globalState ? ` | GLOBAL: ${globalState}` : '')
      const label = (strict
        ? 'JARVIS: STANDBY - STRICT MODE'
        : `JARVIS: ${status.phase} | ${status.tool || 'idle'} | Saved: ${(status.saved / 1000).toFixed(1)}k tok`) + globalSuffix

      return h('div', {
        className: 'flex h-6 w-full items-center gap-2 border-t border-white/10 bg-neutral-950/80 px-3 font-mono text-[10px] leading-none text-neutral-400 select-none',
        style: {
          display: 'flex', alignItems: 'center', gap: '8px', height: '24px',
          width: '100%', boxSizing: 'border-box', padding: '0 12px',
          borderTop: '1px solid rgba(255,255,255,0.10)', background: 'rgba(10,10,11,0.82)',
          color: '#a3a3a3', fontFamily: 'ui-monospace,SFMono-Regular,Menlo,monospace',
          fontSize: '10px', lineHeight: '1', userSelect: 'none', overflow: 'hidden',
        },
        title: strict ? 'J.A.R.V.I.S. is on standby; Strict Mode owns this session.' : 'J.A.R.V.I.S. core status',
      },
      h('span', {
        style: {
          width: '6px', height: '6px', borderRadius: '99px', flex: '0 0 auto',
          background: strict ? '#f59e0b' : '#22d3ee',
          boxShadow: strict ? '0 0 6px rgba(245,158,11,.6)' : '0 0 6px rgba(34,211,238,.6)',
        },
      }),
      h('span', { style: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, label))
    }

    return {
      name: 'jarvis-core-client',
      inject: ['slots'],
      apply(ctx: any) {
        ctx.slots.inject('shell.bottom', () => ctx.slots.register({
          name: 'shell.bottom',
          id: 'jarvis-core',
          order: 100,
          label: () => 'JARVIS',
        }, Pill))
      },
    }
  },
})
