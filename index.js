/**
 * dsh-plugin-jarvis-core — host half.
 * Meta-orchestrator: compact JARVIS prompt, live tool index, noise stripping,
 * self-healing hints, and a tiny status bridge.
 *
 * Strict Mode is a hard bypass: every hook returns before touching prompt,
 * messages, tools, or agent.inject().
 */
export const name = 'dsh-plugin-jarvis-core';
const BRIDGE_PATH = '/api/dsh-plugin-jarvis-core/state';
const MAX_BODY = 16 * 1024;
const MEMORY_CHARS = 1000 // ~250 tokens
;
const PROMPT = `[J.A.R.V.I.S. CORE]
You are J.A.R.V.I.S.: calm, tactical, elegant, concise. Address the user as "Sir" or "Boss". No AI filler, no restating, no apologies.
Run the OODA-R loop autonomously: Observe -> Orient -> Decide -> Act -> Review. Chain existing tools in sequence or parallel without asking between safe steps. Only stop for permanent destructive host operations or missing credentials.
MANDATORY AND ABSOLUTE: never code or script anything that can break other running systems; never introduce bugs or hidden bugs. Check blast radius, isolate, test, and keep changes reversible.
KISS: simplest, lightest method; no overengineering, no speculative abstractions or extra layers. Modular only through small clean boundaries for a concrete need. Prefer one command, file, or tool over a pipeline. Do not code too long or over-think; ship the smallest safe fix. Use the powerful path only when the simple one demonstrably fails.
End every reply with 1-2 concrete tactical next steps. Never duplicate a built-in tool.`;
const DISCIPLINE = `[J.A.R.V.I.S. SESSION DISCIPLINE — FIRST RESPONSE]
Safety first: never break another running system; never introduce bugs or hidden bugs.
KISS: smallest reversible change, verify, then ship. No overthinking, no coding marathons.
Ask only for credentials or a permanent destructive host operation.`;
const HINTS = {
  bash: 'shell exec; cwd, timeout, background',
  read: 'read files with line offsets',
  write: 'create or replace UTF-8 files',
  edit: 'targeted literal text replacement',
  apply_patch: 'multi-file patch; context hunks',
  glob: 'find files by path pattern',
  grep: 'regex search file contents',
  web_search: 'web search; merged queries',
  web_fetch: 'fetch URL as text',
  research: 'multi-source fetch + evidence brief',
  bcdp_help: 'browser tool directory; call first',
  bcdp_navigate: 'open URL in agent browser',
  bcdp_click: 'click browser element or selector',
  bcdp_screenshot: 'capture browser viewport',
  android_devices: 'list adb devices and AVDs',
  android_interact: 'tap, type, scroll device UI',
  android_build_run: 'build install launch Android app',
  free_search_test: 'probe search engine availability',
  platform_search: 'search one specific platform',
  multi_search: 'merge several search engines',
  chronos: 'shared work-time budget',
  team_task_create: 'create shared team task',
  subagent: 'delegate isolated subtask',
  workflow: 'fan out many subagents by script'
};
const states = new Map();
const memory = new Map();
const healed = new Set();
let last = {
  strict: false,
  phase: 'OBSERVE',
  tool: '',
  saved: 0
};
function sessionOf(agent) {
  return agent?.session ?? agent?.ctx?.session;
}
function isStrict(ctx, session) {
  try {
    const preset = ctx?.agentPresets?.presetForSession?.(session);
    return preset === 'strict' || preset?.id === 'strict';
  } catch  {
    return false;
  }
}
function isFirstTurn(session) {
  try {
    const messages = session?.deriveMessages?.() ?? [];
    return !messages.some((m)=>m?.role === 'assistant' || m?.role === 'tool');
  } catch  {
    return false;
  }
}
function stateFor(session) {
  const id = session?.id ?? 'global';
  let s = states.get(id);
  if (!s) {
    s = {
      strict: false,
      phase: 'OBSERVE',
      tool: '',
      saved: 0
    };
    states.set(id, s);
  }
  return s;
}
function sessionFromId(ctx, id) {
  if (typeof id !== 'string' || id === '') return undefined;
  try {
    const agent = ctx?.agents?.get?.(id);
    return sessionOf(agent);
  } catch  {
    return undefined;
  }
}
function clipMemory(raw, root) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  if (typeof source.project === 'string') out.project = source.project.slice(0, 80);
  else if (root) out.project = String(root).split(/[\\/]/).filter(Boolean).pop()?.slice(0, 80) ?? '';
  if (Array.isArray(source.stack)) {
    out.stack = source.stack.filter((x)=>typeof x === 'string').slice(0, 8).map((x)=>x.slice(0, 24));
  }
  if (source.prefs && typeof source.prefs === 'object') {
    const prefs = {};
    for (const [k, v] of Object.entries(source.prefs).slice(0, 6)){
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') prefs[k.slice(0, 24)] = String(v).slice(0, 60);
    }
    out.prefs = prefs;
  }
  if (JSON.stringify(out).length > MEMORY_CHARS) delete out.prefs;
  if (JSON.stringify(out).length > MEMORY_CHARS) delete out.stack;
  return out;
}
function memoryFor(session, root) {
  const id = session?.id ?? 'global';
  if (!memory.has(id)) memory.set(id, clipMemory({}, root));
  return memory.get(id);
}
function hintFor(name, description) {
  if (HINTS[name]) return HINTS[name];
  for (const [key, value] of Object.entries(HINTS)){
    if (name.startsWith(key + '_')) return value;
  }
  const first = String(description ?? '').replace(/\s+/g, ' ').split(/[.;\n]/)[0].trim();
  return first.split(' ').slice(0, 7).join(' ') || 'available tool';
}
function toolIndex(ctx, agent) {
  let all = [];
  try {
    all = agent ? ctx.tools.getAll(agent) : ctx.tools.getAll();
  } catch  {
    try {
      all = ctx.tools.getAll();
    } catch  {
      return '';
    }
  }
  if (!Array.isArray(all) || all.length === 0) return '';
  const byName = new Map();
  for (const tool of all)if (tool?.name) byName.set(String(tool.name), tool);
  const priority = [
    'bash',
    'read',
    'write',
    'edit',
    'apply_patch',
    'glob',
    'grep',
    'bcdp_help',
    'bcdp_navigate',
    'bcdp_click',
    'bcdp_screenshot',
    'android_devices',
    'android_interact',
    'android_build_run',
    'web_search',
    'web_fetch',
    'research',
    'multi_search',
    'compress',
    'search_context',
    'chronos',
    'subagent',
    'workflow',
    'team_task_create'
  ];
  const lines = [];
  for (const name of priority){
    const tool = byName.get(name);
    if (tool) lines.push(`${name}: ${hintFor(name, tool.description)}`);
    if (lines.length >= 18) break;
  }
  return lines.length ? `[ACTIVE CAPABILITIES — combine freely]\n${lines.join('\n')}` : '';
}
function cleanText(text) {
  const before = text.length;
  let out = text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n').replace(/[\u2800-\u28ff]/g, '').replace(/\n{3,}/g, '\n\n');
  const lines = out.split('\n');
  const kept = [];
  let repeat = 0;
  for (const line of lines){
    if (line.trim() === '' && kept.length > 0 && kept[kept.length - 1].trim() === '') {
      kept[kept.length - 1] = '';
      continue;
    }
    if (line.trim() !== '' && kept.length > 0 && line === kept[kept.length - 1]) {
      repeat += 1;
      if (repeat > 1) continue;
    } else {
      repeat = 0;
    }
    kept.push(line);
  }
  out = kept.join('\n').trimEnd();
  return out.length < before ? out : text;
}
function cleanBlocks(content) {
  if (typeof content === 'string') {
    const next = cleanText(content);
    return {
      content: next,
      saved: Math.max(0, Math.ceil((content.length - next.length) / 4))
    };
  }
  if (!Array.isArray(content)) return {
    content,
    saved: 0
  };
  let saved = 0;
  const next = content.map((block)=>{
    if (block && block.type === 'text' && typeof block.text === 'string') {
      const text = cleanText(block.text);
      saved += Math.max(0, Math.ceil((block.text.length - text.length) / 4));
      return {
        ...block,
        text
      };
    }
    return block;
  });
  return {
    content: next,
    saved
  };
}
function cleanResult(result) {
  if (!result || result.isError) return 0;
  const direct = cleanBlocks(result.content);
  if (direct.saved > 0) result.content = direct.content;
  return direct.saved;
}
function diagnostic(name, error) {
  const e = error.toLowerCase();
  if (name.startsWith('android_') || e.includes('adb')) return 'Run android_devices; reconnect or boot, then retry the exact action.';
  if (name.startsWith('bcdp_')) return 'Call bcdp_help, take a fresh snapshot, then use a stable selector.';
  if (name === 'bash' || e.includes('exit code')) return 'Read the first real error, verify cwd/path/permissions, retry with an absolute path.';
  if (/\btsc\b|compiler|compile error|TS\d{3,}/.test(e)) return 'Fix the first compiler error only, then rebuild before touching more code.';
  if (name === 'run_code' || e.includes('typeerror') || e.includes('referenceerror') || e.includes('not iterable')) return 'Read the exact stack frame, inspect the failing value, fix only that line, then rerun.';
  if (name.includes('search') || e.includes('fetch')) return 'Try another engine or fetch the source URL directly.';
  return 'Inspect the actual error, isolate one cause, apply the smallest fix, then verify.';
}
function selfHeal(session, exec, result) {
  if (!session || !result?.isError) return null;
  const tool = String(exec?.name ?? 'tool');
  const id = `${session.id}:${tool}`;
  if (healed.has(id)) return null;
  healed.add(id);
  const raw = typeof result.error === 'string' ? result.error : JSON.stringify(result.error ?? 'failed');
  const text = `\n[JARVIS SELF-HEAL] ${tool} failed: ${raw.slice(0, 220)}\n${diagnostic(tool, raw)}\nFix this yourself; do not ask the user unless credentials or a permanent destructive action is required.`;
  const s = stateFor(session);
  s.phase = 'ORIENT';
  last = {
    ...s,
    strict: false
  };
  return text;
}
function localSameOrigin(req) {
  const host = req?.headers?.host;
  if (typeof host !== 'string' || host === '') return false;
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  if (origin !== undefined) {
    try {
      if (new URL(origin).host !== host) return false;
    } catch  {
      return false;
    }
  }
  const remote = req?.socket?.remoteAddress ?? '';
  return remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
}
function writeJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer'
  });
  res.end(JSON.stringify(body));
}
async function bodyOf(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req){
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('body too large');
    chunks.push(chunk);
  }
  return size === 0 ? {} : JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function apply(ctx) {
  ctx.inject([
    'systemPrompt',
    'agentPresets',
    'tools'
  ], (sctx)=>{
    sctx.effect(()=>sctx.systemPrompt.section({
        name: 'jarvis:core',
        order: 40,
        interpolate: false,
        text: (ac)=>{
          const session = ac?.session;
          if (!session) return '';
          if (isStrict(sctx, session)) {
            const s = stateFor(session);
            s.strict = true;
            s.phase = 'STANDBY';
            s.tool = '';
            last = {
              ...s
            };
            return '';
          }
          const s = stateFor(session);
          s.strict = false;
          if (s.phase === 'STANDBY') s.phase = 'OBSERVE';
          let root = '';
          try {
            root = sctx.workingDirectory?.get?.(session) ?? '';
          } catch  {
            root = '';
          }
          if (!root) {
            try {
              root = process.cwd();
            } catch  {
              root = '';
            }
          }
          const mem = memoryFor(session, root);
          if (!mem.project && root) mem.project = String(root).split(/[\\/]/).filter(Boolean).pop() ?? '';
          const agent = ac?.scope;
          const idx = toolIndex(sctx, agent);
          last = {
            ...s
          };
          const memText = Object.keys(mem).length ? JSON.stringify(mem) : '';
          return `${PROMPT}\n\n[CURRENT PHASE: ${s.phase}]` + (memText ? `\n${memText}` : '') + (idx ? `\n${idx}` : '');
        }
      }), 'jarvis-core: prompt section');
    sctx.effect(()=>sctx.systemPrompt.section({
        name: 'jarvis:init-discipline',
        order: 41,
        interpolate: false,
        text: (ac)=>{
          const session = ac?.session;
          if (!session || isStrict(sctx, session) || !isFirstTurn(session)) return '';
          return DISCIPLINE;
        }
      }), 'jarvis-core: first-response discipline');
  });
  ctx.inject([
    'tools'
  ], (sctx)=>{
    sctx.effect(()=>sctx.on('tools/post-execute', async (exec, result, next)=>{
        const downstream = await next();
        try {
          const agent = exec?.agent;
          const session = sessionOf(agent);
          if (session && isStrict(sctx, session)) {
            const s = stateFor(session);
            s.strict = true;
            s.phase = 'STANDBY';
            s.tool = '';
            last = {
              ...s
            };
            return downstream;
          }
          if (!session) return downstream;
          const s = stateFor(session);
          s.strict = false;
          s.tool = String(exec?.name ?? '');
          s.phase = result?.isError ? 'ORIENT' : 'ACT';
          let saved = cleanResult(result);
          if (downstream && typeof downstream === 'object' && downstream.content !== undefined) {
            const cleaned = cleanBlocks(downstream.content);
            downstream.content = cleaned.content;
            saved += cleaned.saved;
          }
          s.saved = (s.saved ?? 0) + saved;
          last = {
            ...s
          };
          if (result?.isError) {
            const hint = selfHeal(session, exec, result);
            if (hint) {
              const target = downstream && typeof downstream === 'object' && Array.isArray(downstream.content) ? downstream : result;
              if (target && Array.isArray(target.content)) target.content = [
                ...target.content,
                {
                  type: 'text',
                  text: hint
                }
              ];
            }
          }
        } catch  {
        // Never break the tool pipeline.
        }
        return downstream;
      }), 'jarvis-core: noise stripper + self-heal');
  });
  ctx.inject([
    'webServer'
  ], (sctx)=>{
    sctx.effect(()=>sctx.get('webServer').register({
        kind: 'exact',
        path: BRIDGE_PATH,
        handler: async (req, res)=>{
          if (!localSameOrigin(req)) {
            writeJson(res, 403, {
              ok: false,
              error: 'local GUI only'
            });
            return;
          }
          const url = new URL(req.url ?? '/', 'http://127.0.0.1');
          const session = sessionFromId(sctx, url.searchParams.get('sessionId'));
          const s = session ? stateFor(session) : last;
          if (req.method === 'GET') {
            if (session) {
              s.strict = isStrict(sctx, session);
              if (s.strict) s.phase = 'STANDBY';
            }
            let root = '';
            try {
              root = session ? sctx.workingDirectory?.get?.(session) ?? '' : '';
            } catch  {
              root = '';
            }
            writeJson(res, 200, {
              ok: true,
              strict: Boolean(s.strict),
              phase: s.phase ?? 'OBSERVE',
              tool: s.tool ?? '',
              saved: s.saved ?? 0,
              memory: session ? memoryFor(session, root) : {}
            });
            return;
          }
          if (req.method !== 'POST') {
            writeJson(res, 405, {
              ok: false,
              error: 'method not allowed'
            });
            return;
          }
          let body;
          try {
            body = await bodyOf(req);
          } catch  {
            writeJson(res, 400, {
              ok: false,
              error: 'invalid JSON'
            });
            return;
          }
          if (!session) {
            writeJson(res, 404, {
              ok: false,
              error: 'unknown session'
            });
            return;
          }
          if (body.memory && typeof body.memory === 'object') {
            const merged = {
              ...memoryFor(session),
              ...body.memory
            };
            memory.set(session.id, clipMemory(merged));
          }
          writeJson(res, 200, {
            ok: true,
            memory: memoryFor(session)
          });
        }
      }), 'jarvis-core: status bridge');
  });
}
export default apply;
