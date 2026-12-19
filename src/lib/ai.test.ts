import { describe, expect, it, vi } from 'vitest'
import { AI_MODEL, analyzeWithAI, parseAiOutput } from './ai'
import { requestAnalysis } from './api'
import { SAMPLES } from './samples'
import { onRequestPost } from '../../functions/api/analyze'

const toxic = SAMPLES[0].input
const fakeAi = (impl: () => Promise<unknown>) => ({ run: vi.fn(impl) })
vi.spyOn(console, 'warn').mockImplementation(() => {})

describe('Workers AI 호출과 폴백', () => {
  it('정상 응답이면 AI 항목·요약을 붙이고 mode=ai', async () => {
    const ai = fakeAi(async () => ({
      response: {
        summary: '임차인에게 불리한 특약이 많아요.',
        findings: [
          { level: 'warning', title: '관리비 항목 불명확', reason: '관리비 포함 항목이 없어요.', quote: '관리비 7만원' },
          { level: 'danger', title: '지어낸 인용', reason: 'x', quote: '원문에 없는 문장입니다' },
        ],
      },
    }))
    const r = await analyzeWithAI(toxic, ai)
    expect(ai.run).toHaveBeenCalledWith(AI_MODEL, expect.objectContaining({ response_format: expect.any(Object) }))
    expect(r.mode).toBe('ai')
    expect(r.aiSummary).toContain('불리한')
    expect(r.findings.filter((f) => f.source === 'ai').map((f) => f.title)).toEqual(['관리비 항목 불명확'])
  })

  it('문자열 JSON 응답도 파싱한다', () => {
    const out = parseAiOutput({ response: '결과: {"summary":"s","findings":[]}' }, '')
    expect(out).toEqual({ summary: 's', findings: [] })
  })

  it('바인딩이 없으면 규칙 엔진으로 폴백', async () => {
    const r = await analyzeWithAI(toxic, undefined)
    expect(r.mode).toBe('rules')
    expect(r.fallbackReason).toContain('연결되지 않아')
    expect(r.findings.length).toBeGreaterThan(0)
  })

  it('한도 초과 오류 → 규칙 엔진 폴백', async () => {
    const r = await analyzeWithAI(toxic, fakeAi(async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons') }))
    expect(r.mode).toBe('rules')
    expect(r.fallbackReason).toContain('한도')
  })

  it('형식이 틀린 응답 → 폴백', async () => {
    const r = await analyzeWithAI(toxic, fakeAi(async () => ({ response: 'sorry' })))
    expect(r.mode).toBe('rules')
    expect(r.fallbackReason).toContain('오류')
  })

  it('응답이 늦으면 타임아웃 후 폴백', async () => {
    const r = await analyzeWithAI(toxic, fakeAi(() => new Promise(() => {})), 20)
    expect(r.mode).toBe('rules')
    expect(r.fallbackReason).toContain('늦어')
  })
})

describe('Pages Function /api/analyze', () => {
  const post = (body: string) => new Request('http://x/api/analyze', { method: 'POST', body })

  it('env.AI 없이도 200과 규칙 결과를 돌려준다', async () => {
    const res = await onRequestPost({ request: post(JSON.stringify(toxic)), env: {} })
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.mode).toBe('rules')
    expect(data.prescriptions.length).toBeGreaterThan(0)
  })

  it('잘못된 요청은 400', async () => {
    expect((await onRequestPost({ request: post('{'), env: {} })).status).toBe(400)
    expect((await onRequestPost({ request: post(JSON.stringify({ text: '', deposit: -5 })), env: {} })).status).toBe(400)
  })

  it('너무 큰 요청은 413', async () => {
    expect((await onRequestPost({ request: post(JSON.stringify({ text: 'x'.repeat(300_000) })), env: {} })).status).toBe(413)
  })
})

describe('브라우저 클라이언트 폴백', () => {
  it('서버 응답을 그대로 쓴다', async () => {
    const payload = { findings: [], prescriptions: [], mode: 'ai', numbers: { extracted: [] } }
    const r = await requestAnalysis(toxic, (async () => new Response(JSON.stringify(payload))) as typeof fetch)
    expect(r.mode).toBe('ai')
  })

  it('서버가 없거나(404) 네트워크 오류면 브라우저 규칙 엔진으로 분석', async () => {
    for (const f of [async () => new Response('', { status: 404 }), async () => { throw new TypeError('Failed to fetch') }]) {
      const r = await requestAnalysis(toxic, f as typeof fetch)
      expect(r.mode).toBe('rules')
      expect(r.fallbackReason).toContain('브라우저')
      expect(r.findings.some((x) => x.id === 'restore')).toBe(true)
    }
  })
})
