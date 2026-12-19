import { analyzeWithAI, type AiBinding } from '../../src/lib/ai'
import { validateInput } from '../../src/lib/engine'

interface Env {
  AI?: AiBinding
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })

// 본문 최대 30,000자 + JSON 여유분 (문자 수 기준)
const MAX_BODY_CHARS = 256 * 1024

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  let body: unknown
  try {
    const raw = await request.text()
    if (raw.length > MAX_BODY_CHARS) return json({ error: '요청이 너무 커요.' }, 413)
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'JSON 형식의 요청 본문이 필요해요.' }, 400)
  }
  const input = validateInput(body)
  if (typeof input === 'string') return json({ error: input }, 400)
  return json(await analyzeWithAI(input, env.AI))
}
