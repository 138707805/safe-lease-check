import { analyze, buildPrescriptions } from './engine'
import type { AnalyzeInput, AnalyzeResult, Finding, Level } from './types'

export const AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
export const AI_TIMEOUT_MS = 20000
const AI_TEXT_LIMIT = 6000

/** Workers AI 바인딩(env.AI)에서 쓰는 부분만 */
export interface AiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>
}

const SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          level: { type: 'string', enum: ['danger', 'warning'] },
          title: { type: 'string' },
          reason: { type: 'string' },
          quote: { type: 'string' },
        },
        required: ['level', 'title', 'reason', 'quote'],
      },
    },
  },
  required: ['summary', 'findings'],
}

const SYSTEM = `당신은 한국 주택 전월세 계약서를 임차인(세입자) 입장에서 사전 점검하는 도우미입니다.
규칙 엔진이 이미 찾은 항목 목록을 참고해, 규칙 엔진이 놓친 임차인에게 불리하거나 모호한 특약만 최대 5개 찾으세요.
- level: danger(위험) / warning(주의)
- quote: 반드시 계약서 원문에서 그대로 복사한 문장(수정 금지)
- reason: 임차인이 왜 조심해야 하는지 2문장 이내, 확실하지 않은 법 조항 번호는 쓰지 마세요.
- summary: 반드시 한국어로, 계약의 핵심과 주의할 점을 담은 완결된 1~2문장(총 120자 이내). "Heavy" 같은 단어 하나·영어 문장·중간에 끊긴 문장은 금지
- title·reason·quote도 모두 한국어로 쓰세요.
반드시 한국어 JSON만 출력하세요. 법률 자문처럼 단정하지 말고, 계약이 안전하다거나 문제없다고 쓰지 마세요.`

const norm = (s: string) => s.replace(/\s+/g, ' ').trim()

const SUMMARY_MAX = 160
const REASSURING = /안전|안심|문제(?:가|는|점이)?\s*없|위험(?:이|은|성이)?\s*(?:없|낮)|유리/

/** AI가 준 요약을 한국어 1~2문장으로 다듬는다. 영문·단어 조각·빈 값이면 ''. */
export function normalizeSummary(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  let s = raw.replace(/\s+/g, ' ').trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
  if (!s) return ''
  const hangul = (s.match(/[가-힣]/g) ?? []).length
  const latin = (s.match(/[A-Za-z]/g) ?? []).length
  // 한 단어("Heavy")·영문 위주·영문이 섞인 어색한 요약은 버리고 규칙 기반 요약으로 대체한다
  // 소문자가 섞인 영어 단어("When 전세…")로 시작해도 버린다. HUG 같은 대문자 약어는 괜찮다
  if (hangul < 6 || latin * 2 > hangul || /^[A-Za-z]*[a-z]/.test(s)) return ''
  const sentences = s.split(/(?<=[.!?。])\s+/).map((t) => t.trim()).filter(Boolean)
  s = sentences.slice(0, 2).join(' ').replace(/\s+/g, ' ').trim()
  if (s.length > SUMMARY_MAX) s = s.slice(0, SUMMARY_MAX - 1).trimEnd() + '…'
  return s
}

/** AI 요약이 비거나 부실할 때 규칙 엔진 판정으로 만드는 한국어 1~2문장 요약 */
export function ruleSummary(findings: Finding[]): string {
  const danger = findings.filter((f) => f.level === 'danger')
  const warning = findings.filter((f) => f.level === 'warning')
  const safe = findings.filter((f) => f.level === 'safe')
  const pick = (t: string) => `'${t.replace(/\s+/g, ' ').slice(0, 40)}'`
  if (danger.length) {
    return `위험 항목 ${danger.length}건이 발견되어 계약 전에 수정이 필요해요. 대표적으로 ${pick(danger[0].title)} 항목부터 확인하세요.`
  }
  if (warning.length) {
    return `위험 항목은 없지만 주의 항목 ${warning.length}건이 있어 확인이 필요해요. 특히 ${pick(warning[0].title)} 내용을 계약 전에 확인하세요.`
  }
  if (safe.length) return '살펴본 항목에서는 위험 문구를 찾지 못했어요. 안전을 보장하는 결과는 아니니 서류를 직접 확인하세요.'
  return '뚜렷한 위험 항목을 찾지 못했어요. 보증금·시세와 특약 문구를 더 넣어 주세요.'
}

/** AI 응답을 검증한다. 원문에 없는 인용은 버린다(환각 방지). 형식이 틀리면 throw. */
export function parseAiOutput(raw: unknown, sourceText: string): { summary: string; findings: Finding[] } {
  let data: unknown = raw && typeof raw === 'object' && 'response' in raw ? (raw as { response: unknown }).response : raw
  if (typeof data === 'string') {
    const start = data.indexOf('{')
    const end = data.lastIndexOf('}')
    if (start < 0 || end <= start) throw new Error('AI 응답에서 JSON을 찾지 못함')
    data = JSON.parse(data.slice(start, end + 1))
  }
  if (!data || typeof data !== 'object' || !Array.isArray((data as { findings?: unknown }).findings)) throw new Error('AI 응답 형식 오류')
  const d = data as { summary?: unknown; findings: unknown[] }
  const haystack = norm(sourceText)
  const findings: Finding[] = []
  for (const item of d.findings.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue
    const f = item as Record<string, unknown>
    const level = f.level as Level
    // AI가 '안전'이라고 한 항목은 검증할 수 없어 쓰지 않는다
    if (!['danger', 'warning'].includes(level)) continue
    if (typeof f.title !== 'string' || typeof f.reason !== 'string' || typeof f.quote !== 'string') continue
    const q = norm(f.quote)
    if (q.length < 4 || !haystack.includes(q)) continue
    findings.push({
      id: `ai-${findings.length}`,
      level,
      title: f.title.slice(0, 80),
      reason: f.reason.slice(0, 400),
      evidence: { kind: 'quote', text: q.slice(0, 220) },
      source: 'ai',
    })
  }
  return { summary: normalizeSummary(d.summary), findings }
}

export function describeAiError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (/timeout/i.test(msg)) return 'AI 응답이 늦어 규칙 엔진 결과만 보여 드려요.'
  if (/(429|4006|limit|quota|neuron|allocation|capacity)/i.test(msg)) return 'Workers AI 무료 한도를 초과해 규칙 엔진으로 자동 전환했어요.'
  return 'AI 분석 중 오류가 나서 규칙 엔진으로 자동 전환했어요.'
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>
  return Promise.race([p, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms) })]).finally(() => clearTimeout(t))
}

/** 규칙 엔진은 항상 돌리고, Workers AI가 되면 놓친 항목과 요약을 덧붙인다. */
export async function analyzeWithAI(input: AnalyzeInput, ai?: AiBinding, timeoutMs = AI_TIMEOUT_MS): Promise<AnalyzeResult> {
  const base = analyze(input)
  if (!ai) return { ...base, fallbackReason: 'Workers AI가 연결되지 않아 규칙 엔진으로 분석했어요.' }
  if (!input.text.trim()) return { ...base, fallbackReason: '계약서 문구가 없어 수치 규칙만 적용했어요.' }

  try {
    const known = base.findings.map((f) => `- [${f.level}] ${f.title}`).join('\n') || '- (없음)'
    const raw = await withTimeout(
      ai.run(AI_MODEL, {
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: `계약 유형: ${input.leaseType === 'jeonse' ? '전세' : '월세'}\n규칙 엔진이 찾은 항목:\n${known}\n\n계약서 원문:\n${input.text.slice(0, AI_TEXT_LIMIT)}` },
        ],
        response_format: { type: 'json_schema', json_schema: SCHEMA },
        max_tokens: 1200,
        temperature: 0.1,
      }),
      timeoutMs,
    )
    const ai_ = parseAiOutput(raw, input.text)
    // 규칙 엔진이 이미 인용한 문장은 중복으로 보고 뺀다
    const ruleQuotes = base.findings.filter((f) => f.evidence?.kind === 'quote').map((f) => norm(f.evidence!.text).replace(/…$/, ''))
    const extra = ai_.findings.filter((f) => !ruleQuotes.some((q) => q.includes(f.evidence!.text) || f.evidence!.text.includes(q)))
    const order = { danger: 0, warning: 1, safe: 2 }
    const findings = [...base.findings, ...extra].sort((a, b) => order[a.level] - order[b.level])
    // AI가 계약을 안심시키는 요약을 쓰면 규칙 요약으로 바꾼다
    const summary = ai_.summary && !REASSURING.test(ai_.summary) ? ai_.summary : ruleSummary(findings)
    return { ...base, findings, prescriptions: buildPrescriptions(findings), mode: 'ai', aiSummary: summary }
  } catch (e) {
    console.warn('[safe-lease] Workers AI fallback:', e)
    return { ...base, fallbackReason: describeAiError(e) }
  }
}
