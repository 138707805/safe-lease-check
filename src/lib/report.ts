import { formatManwon } from './engine'
import type { AnalyzeResult, Level } from './types'

export const LEVEL_LABEL: Record<Level, string> = { danger: '위험', warning: '주의', safe: '안전' }
const MARK: Record<Level, string> = { danger: '🔴', warning: '🟡', safe: '🟢' }

export const DISCLAIMER =
  '본 결과는 법률 자문이 아닌 계약 전 사전 점검용 참고 자료입니다. 실제 계약 전에는 등기부등본을 직접 발급해 확인하고, 필요하면 변호사·법무사 또는 대한법률구조공단(132)·주택임대차분쟁조정위원회에 상담하세요.'

export const DOC_CHECKLIST = [
  '등기부등본을 계약 당일과 잔금 당일에 다시 떼어 소유자·근저당·압류·신탁을 확인',
  '건축물대장에서 위반건축물·용도(근린생활시설 등) 확인',
  '임대인 신분증과 등기부상 소유자 일치 확인 (대리인이면 위임장·인감증명서)',
  '임대인의 국세·지방세 완납증명서 확인',
  '다가구주택이면 확정일자 부여현황·전입세대 열람으로 선순위 보증금 확인',
  '계약금·잔금은 등기부상 소유자 명의 계좌로만 이체',
  '잔금 당일 전입신고와 확정일자 받기',
  '전세라면 전세보증금반환보증 가입 가능 여부를 계약 전에 확인',
]

export function overallVerdict(result: AnalyzeResult): { level: Level; label: string; text: string } | null {
  const has = (l: Level) => result.findings.some((f) => f.level === l)
  if (!result.findings.length) return null
  if (has('danger')) return { level: 'danger', label: '계약 보류 권장', text: '위험 항목을 특약 수정·추가로 해소하기 전에는 계약금 입금을 미루세요.' }
  if (has('warning')) return { level: 'warning', label: '보완 후 진행', text: '주의 항목을 특약으로 보완하고 서류를 직접 확인한 뒤 진행하세요.' }
  // 비율 계산 결과만 있으면 계약서 문구는 읽지 않은 상태다
  if (result.findings.every((f) => f.id === 'ratio')) return { level: 'warning', label: '금액만 확인함', text: '계약서 문구는 아직 확인하지 않았어요. 특약 내용을 붙여넣어 다시 진단하세요.' }
  return { level: 'safe', label: '찾은 위험 없음 (안전 보장 아님)', text: '이 도구가 살펴본 항목에서는 위험 문구를 찾지 못했어요. 놓친 위험이 있을 수 있으니 등기부등본과 아래 서류를 직접 확인하세요.' }
}

/** 집주인·공인중개사에게 그대로 보낼 요청 메시지 */
export function landlordMessage(result: AnalyzeResult): string {
  return [
    '안녕하세요. 계약 진행 전에 아래 특약을 계약서에 추가(또는 수정)해 주실 수 있을지 요청드립니다.',
    '',
    prescriptionText(result),
    '',
    '검토 후 회신 부탁드립니다. 감사합니다.',
  ].join('\n')
}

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
  const verdict = overallVerdict(result)
  if (verdict) lines.push(`종합 판정: ${MARK[verdict.level]} ${verdict.label} — ${verdict.text}`)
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
  lines.push('', h(2, '계약 전 필수 확인 서류'))
  for (const d of DOC_CHECKLIST) lines.push(`${md ? '- ' : ''}[ ] ${d}`)
  lines.push('', md ? `> ${DISCLAIMER}` : `※ ${DISCLAIMER}`, '')
  return lines.join('\n')
}

export function downloadFile(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
