import { formatManwon } from './engine'
import type { AnalyzeResult, Level } from './types'

export const LEVEL_LABEL: Record<Level, string> = { danger: '위험', warning: '주의', safe: '안전' }
const MARK: Record<Level, string> = { danger: '🔴', warning: '🟡', safe: '🟢' }

export const DISCLAIMER =
  '본 결과는 법률 자문이 아닌 계약 전 사전 점검용 참고 자료입니다. 실제 계약 전에는 등기부등본을 직접 발급해 확인하고, 필요하면 변호사·법무사 또는 대한법률구조공단(132)·주택임대차분쟁조정위원회에 상담하세요.'

export function prescriptionText(result: AnalyzeResult): string {
  return result.prescriptions.map((p, i) => `${i + 1}. ${p.clause}`).join('\n')
}

/** 체크리스트·처방전 내보내기 (Markdown 또는 일반 텍스트) */
export function buildReport(result: AnalyzeResult, format: 'md' | 'txt', now = new Date()): string {
  const md = format === 'md'
  const h = (lvl: number, t: string) => (md ? `${'#'.repeat(lvl)} ${t}` : lvl === 1 ? `${t}\n${'='.repeat(30)}` : `\n[${t}]`)
  const count = (l: Level) => result.findings.filter((f) => f.level === l).length
  const n = result.numbers
  const lines: string[] = [
    h(1, '안심계약 체크 (SafeLease) 점검 결과'),
    `점검일: ${now.toLocaleDateString('ko-KR')} · 분석 방식: ${result.mode === 'ai' ? 'Workers AI + 규칙 엔진' : '규칙 엔진'}`,
    `요약: 위험 ${count('danger')} · 주의 ${count('warning')} · 안전 ${count('safe')}`,
  ]
  if (n.ratio !== undefined)
    lines.push(`선순위 채권+보증금 / 시세: ${(n.ratio * 100).toFixed(1)}% (보증금 ${formatManwon(n.deposit ?? 0)}, 시세 ${formatManwon(n.marketPrice ?? 0)}, 선순위 채권 ${formatManwon(n.seniorDebt ?? 0)})`)
  if (result.aiSummary) lines.push(`AI 요약: ${result.aiSummary}`)

  lines.push('', h(2, '체크리스트'))
  for (const f of result.findings) {
    const box = f.level === 'safe' ? '[x]' : '[ ]'
    lines.push(`${md ? '- ' : ''}${box} ${MARK[f.level]} ${LEVEL_LABEL[f.level]} — ${f.title}`)
    lines.push(`${md ? '  - ' : '    · '}근거: ${f.reason}`)
    if (f.evidence) lines.push(`${md ? '  - ' : '    · '}${f.evidence.kind === 'quote' ? '원문' : f.evidence.kind === 'calc' ? '계산' : '확인'}: ${f.evidence.text}`)
  }

  lines.push('', h(2, '안전 특약 처방전 (집주인·공인중개사 전달용)'))
  lines.push(result.prescriptions.length ? prescriptionText(result) : '추가로 요청할 특약이 없어요.')
  lines.push('', md ? `> ${DISCLAIMER}` : `※ ${DISCLAIMER}`, '')
  return lines.join('\n')
}

export function downloadFile(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
