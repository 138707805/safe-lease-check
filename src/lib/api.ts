import { analyze } from './engine'
import type { AnalyzeInput, AnalyzeResult } from './types'

export const CLIENT_TIMEOUT_MS = 23000

/** /api/analyze(Workers AI)를 부르고, 서버가 없거나 실패하면 브라우저에서 규칙 엔진으로 분석한다. */
export async function requestAnalysis(
  input: AnalyzeInput,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = CLIENT_TIMEOUT_MS,
): Promise<AnalyzeResult> {
  try {
    const res = await fetchImpl('/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as AnalyzeResult
    if (!Array.isArray(data?.findings) || !Array.isArray(data?.prescriptions)) throw new Error('bad response')
    return data
  } catch {
    return { ...analyze(input), fallbackReason: '분석 서버에 연결하지 못해 브라우저에서 규칙 엔진으로 분석했어요.' }
  }
}
