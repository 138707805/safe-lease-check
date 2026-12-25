import { describe, expect, it } from 'vitest'
import { analyze, CLAUSES, formatManwon, parseKoreanAmount, validateInput } from './engine'
import { SAMPLES } from './samples'
import { buildReport, landlordMessage, overallVerdict } from './report'
import type { AnalyzeInput, Level } from './types'

const levelOf = (input: AnalyzeInput, id: string) => analyze(input).findings.find((f) => f.id === id)?.level
const count = (input: AnalyzeInput, l: Level) => analyze(input).findings.filter((f) => f.level === l).length

describe('금액 파싱', () => {
  it.each([
    ['250,000,000원', 250_000_000],
    ['2억 5,000만원', 250_000_000],
    ['2억5천만원', 250_000_000],
    ['금 이억오천만원정', 250_000_000],
    ['일천만원정', 10_000_000],
    ['3억', 300_000_000],
    ['오십오만원', 550_000],
    ['1억 8000만', 180_000_000],
  ])('%s → %d', (raw, won) => expect(parseKoreanAmount(raw)).toBe(won))

  it('숫자가 아니면 null', () => expect(parseKoreanAmount('반환')).toBeNull())
  it('만원 표시', () => {
    expect(formatManwon(25000)).toBe('2억 5,000만원')
    expect(formatManwon(30000)).toBe('3억원')
    expect(formatManwon(500)).toBe('500만원')
  })
})

describe('입력 검증', () => {
  it('정상 입력과 문자열 숫자를 받아들인다', () => {
    expect(validateInput({ leaseType: 'monthly', text: 'a', deposit: '1000' })).toEqual({ leaseType: 'monthly', text: 'a', deposit: 1000 })
  })
  it('음수·과대 금액·긴 문구를 거부한다', () => {
    expect(typeof validateInput({ text: '', deposit: -1 })).toBe('string')
    expect(typeof validateInput({ text: '', marketPrice: 1e12 })).toBe('string')
    expect(typeof validateInput({ text: 'x'.repeat(30001) })).toBe('string')
    expect(typeof validateInput(null)).toBe('string')
  })
})

describe('깡통전세 비율', () => {
  const base = { leaseType: 'jeonse' as const, text: '' }
  it('70% 초과 → 위험, 계산식 표시', () => {
    const r = analyze({ ...base, deposit: 25000, marketPrice: 35000, seniorDebt: 18000 })
    const f = r.findings.find((x) => x.id === 'ratio')!
    expect(f.level).toBe('danger')
    expect(f.evidence?.text).toContain('122.9%')
    expect(r.prescriptions.some((p) => p.id === 'ratio')).toBe(true)
  })
  it('60~70% → 주의, 60% 이하 → 안전', () => {
    expect(levelOf({ ...base, deposit: 13000, marketPrice: 20000 }, 'ratio')).toBe('warning')
    expect(levelOf({ ...base, deposit: 12000, marketPrice: 20000, seniorDebt: 0 }, 'ratio')).toBe('safe')
    expect(levelOf({ ...base, deposit: 12000, marketPrice: 20000 }, 'ratio')).toBe('warning') // 근저당 모름
  })
  it('본문에서 보증금·시세·채권최고액을 추출한다', () => {
    const r = analyze({ ...base, text: '보증금 일금 이억원정\n매매 시세: 4억원\n채권최고액 금60,000,000원\n채권최고액 금 4,000만원' })
    expect(r.numbers).toMatchObject({ deposit: 20000, marketPrice: 40000, seniorDebt: 10000 })
    expect(r.numbers.extracted).toEqual(['deposit', 'marketPrice', 'seniorDebt'])
  })
})

describe('특약 규칙', () => {
  const m = (text: string): AnalyzeInput => ({ leaseType: 'monthly', text })
  it('원상복구 포괄 부과 → 위험 / 통상 손모 제외 → 안전', () => {
    expect(levelOf(m('임차인은 퇴거 시 모든 시설을 원상복구한다.'), 'restore')).toBe('danger')
    expect(levelOf(m('원상복구는 고의·과실 훼손에 한하며 통상 손모는 제외한다.'), 'restore')).toBe('safe')
  })

  it.each([
    '자연 마모 외의 훼손에 한하여 원상복구한다.',
    '자연 마모 외의 훼손에 한하여 원상복구',
    '임차인의 원상복구 의무는 고의·과실로 인한 훼손에 한하며, 통상의 사용에 따른 자연 마모·노후(도배·장판 변색, 못 자국 등)는 원상복구 대상에서 제외한다.',
    '통상의 사용에 따른 자연 마모를 제외하고 원상복구한다.',
    '자연 마모를 초과하는 훼손에 한해 원상복구한다.',
    '임차인은 고의·과실로 인한 경우에 한하여 원상복구한다.',
    '원상복구 의무는 임차인이 설치한 시설물에 한한다.',
    '임차인은 임차인이 증축·변경한 부분만 원상복구한다.',
    '퇴거 시 원상복구는 임차인의 고의·과실로 인한 손상에 국한한다.',
    '임차인은 자연 마모를 제외한 부분에 대해서만 원상복구한다.',
    '임차인의 원상복구 의무에서 통상 손모 및 노후는 제외된다.',
    '퇴거 시 원상복구에서 통상의 사용에 따른 자연 마모는 임차인이 책임지지 않는다.',
    '원상복구 비용은 통상의 손모를 뺀 나머지에 한하여 임차인이 부담한다.',
  ])('안전한 제한 문구는 safe: %s', (text) => {
    expect(levelOf(m(text), 'restore'), text).toBe('safe')
  })

  it.each([
    '임차인은 퇴거 시 모든 시설을 원상복구한다.',
    '퇴거 시 원상복구 일체를 임차인이 부담한다.',
    '자연 마모 및 노후까지 임차인이 원상복구한다.',
    '도배·장판·신품 등 모든 것을 원상복구한다.',
    '원상복구 비용은 임차인이 전액 부담한다.',
    '임차인은 자연 마모와 관계없이 원상복구한다.',
    '통상의 사용에 따른 자연 마모도 포함하여 임차인이 원상복구한다.',
    '퇴거 시 원상복구는 임차인이 하고 도배·장판은 신품으로 교체한다.',
    '임차인은 계약 종료 시 시설물을 원상복구하고 청소 및 도배 비용을 부담한다.',
    '임차인은 고의·과실 여부를 불문하고 원상복구한다.',
    '원상복구는 임차인이 부담하되, 자연 마모 및 노후도 임차인의 부담으로 한다.',
    '임대인은 원상복구 비용 중 일부를 제외하고 임차인에게 전액 부담하게 한다.',
    '임차인은 원상복구 시 통상 손모·마모를 포함한 모든 손상을 배상한다.',
    '임차인이 입은 손상은 고의·과실을 막론하고 원상복구한다.',
  ])('포괄 부과·부당 문구는 danger: %s', (text) => {
    expect(levelOf(m(text), 'restore'), text).toBe('danger')
  })
  it('보증금 지연 이자 면제 → 위험', () => {
    expect(levelOf(m('보증금 반환이 늦어져도 임차인은 이자를 청구하지 않는다.'), 'deposit-interest')).toBe('danger')
  })
  it('전입신고 금지 → 위험, 하지만 익일 방어 특약은 오탐하지 않는다', () => {
    expect(levelOf(m('임차인은 전입신고를 하지 않는다.'), 'move-in-ban')).toBe('danger')
    expect(levelOf(m('임대인은 전입신고 다음 날까지 근저당을 설정하지 않는다.'), 'move-in-ban')).toBeUndefined()
  })
  it('익일 효력 방어 특약 누락: 전세는 위험, 월세는 주의, 있으면 안전', () => {
    expect(levelOf({ leaseType: 'jeonse', text: '특약 없음' }, 'next-day')).toBe('danger')
    expect(levelOf(m('특약 없음'), 'next-day')).toBe('warning')
    expect(levelOf(m('임대인은 잔금일 익일까지 근저당을 설정하지 않는다.'), 'next-day')).toBe('safe')
  })
  it('등기부 위험 권리 감지, 부정문은 제외', () => {
    expect(levelOf(m('갑구 3번 가압류 2026년 1월 접수'), 'registry')).toBe('danger')
    expect(levelOf(m('압류·가압류 등 권리 하자가 없음을 확인하였다.'), 'registry')).toBeUndefined()
  })
  it('5% 초과 인상 → 주의', () => {
    expect(levelOf(m('임대인은 매년 차임을 10% 인상할 수 있다.'), 'rent-increase')).toBe('warning')
  })
  it('계약갱신요구권 포기 → 위험, 임대인 거절 금지 문장은 오탐하지 않는다', () => {
    expect(levelOf(m('임차인은 계약갱신을 요구하지 않는다.'), 'renewal')).toBe('danger')
    expect(levelOf(m('임대인은 임차인의 계약갱신 요구를 거절할 수 없다.'), 'renewal')).toBeUndefined()
  })
  it('장기수선충당금: 임차인 최종 부담 → 주의, 반환 약정 있으면 통과', () => {
    expect(levelOf(m('장기수선충당금은 임차인이 부담한다.'), 'long-term-repair')).toBe('warning')
    expect(levelOf(m('장기수선충당금은 임차인이 납부하고 퇴거 시 반환한다.'), 'long-term-repair')).toBeUndefined()
  })
  it('금액 없는 보증금 공제 → 주의, 정액 기재는 통과', () => {
    expect(levelOf(m('청소비는 임대인이 정한 금액을 보증금에서 공제한다.'), 'deduction')).toBe('warning')
    expect(levelOf(m('퇴실 청소비 50,000원은 보증금에서 공제한다.'), 'deduction')).toBeUndefined()
  })
  it('위반건축물: 전세 위험, 월세 주의, 부정문 제외', () => {
    expect(levelOf({ leaseType: 'jeonse', text: '본 건물은 위반건축물로 등재되어 있다.' }, 'building')).toBe('danger')
    expect(levelOf(m('본 건물은 위반건축물로 등재되어 있다.'), 'building')).toBe('warning')
    expect(levelOf(m('위반건축물이 아님을 확인하였다.'), 'building')).toBeUndefined()
  })
  it('다가구·대리 계약일 때만 해당 보호 특약을 검사한다', () => {
    expect(levelOf(m('아파트 계약'), 'prior-tenants')).toBeUndefined()
    expect(levelOf({ leaseType: 'jeonse', text: '다가구주택 전세' }, 'prior-tenants')).toBe('danger')
    expect(levelOf(m('다가구주택. 임대인은 확정일자 부여현황을 제시한다.'), 'prior-tenants')).toBe('safe')
    expect(levelOf(m('임대인의 대리인이 계약한다.'), 'agent')).toBe('warning')
    expect(levelOf(m('임대인의 대리인이 위임장을 첨부하여 계약한다.'), 'agent')).toBe('safe')
  })
  it.each([
    ['next-day', '임대인은 잔금일 다음 날 해당 주택을 담보로 대출을 받을 수 있으며 임차인은 이의를 제기하지 않는다.'],
    ['guarantee', '임대인은 전세보증금반환보증 가입에 협조하지 않는다.'],
    ['guarantee', '본 주택은 HUG 보증보험 가입 불가 물건이다.'],
    ['loan', '전세대출이 거절되더라도 계약금은 반환하지 않는다.'],
    ['tax', '임대인에게 국세 체납 사실이 있으며 임차인은 이를 알고 계약한다.'],
    ['tax', '임대인은 국세 완납증명서를 제시하지 않는다.'],
    ['mortgage-cancel', '기존 근저당권은 말소하지 않는다.'],
    ['prior-tenants', '다가구주택으로 선순위 보증금은 임차인에게 고지하지 않는다.'],
    ['agent', '대리인이 위임장 없이 계약한다.'],
  ])('보호 특약과 반대로 적힌 문구는 안전이 아니라 위험: %s %s', (id, text) => {
    expect(levelOf({ leaseType: 'jeonse', text, seniorDebt: 5000 }, id)).toBe('danger')
  })
  it.each([
    ['next-day', CLAUSES.nextDay],
    ['guarantee', CLAUSES.guarantee],
    ['guarantee', '임대인이 보증보험 가입에 협조하지 않을 경우 임차인은 계약을 해제할 수 있다.'],
    ['guarantee', '보증보험 가입이 불가능할 경우 계약을 해제하고 계약금을 반환한다.'],
    ['loan', CLAUSES.loan],
    ['loan', '대출이 거절되면 위약금 없이 해제하고 계약금을 반환한다.'],
    ['tax', CLAUSES.tax],
    ['tax', '임대인은 국세·지방세 체납이 없음을 확인한다.'],
    ['mortgage-cancel', CLAUSES.mortgageCancel],
    ['prior-tenants', '다가구주택. ' + CLAUSES.priorTenants],
    ['agent', CLAUSES.agent],
  ])('제대로 적힌 보호 특약은 안전: %s %s', (id, text) => {
    expect(levelOf({ leaseType: 'jeonse', text, seniorDebt: 5000 }, id)).toBe('safe')
  })
  it('금액만 넣으면 안전 판정을 하지 않는다', () => {
    expect(overallVerdict(analyze({ leaseType: 'jeonse', text: '', deposit: 20000, marketPrice: 40000, seniorDebt: 0 }))?.label).toBe('금액만 확인함')
  })
  it('본문이 없으면 문구 규칙을 돌리지 않는다', () => {
    expect(analyze({ leaseType: 'monthly', text: '' }).findings).toEqual([])
  })
})

describe('샘플 3종 진단', () => {
  const [toxic, kkangtong, safe] = SAMPLES.map((s) => s.input)

  it('① 독소 특약 원룸 월세: 독소 특약을 위험으로 잡는다', () => {
    for (const id of ['restore', 'deposit-condition', 'deposit-interest', 'landlord-termination', 'renewal'])
      expect(levelOf(toxic, id), id).toBe('danger')
    for (const id of ['repair', 'deduction', 'prior-tenants']) expect(levelOf(toxic, id), id).toBe('warning')
    expect(levelOf(toxic, 'ratio')).toBe('warning')
    expect(analyze(toxic).prescriptions.length).toBeGreaterThanOrEqual(6)
  })

  it('② 깡통전세: 등기부·본문에서 수치를 뽑아 122.9% 위험', () => {
    const r = analyze(kkangtong)
    expect(r.numbers).toMatchObject({ deposit: 25000, marketPrice: 35000, seniorDebt: 18000 })
    expect(levelOf(kkangtong, 'ratio')).toBe('danger')
    expect(levelOf(kkangtong, 'next-day')).toBe('danger')
    expect(levelOf(kkangtong, 'mortgage-cancel')).toBe('warning')
    expect(levelOf(kkangtong, 'agent')).toBe('warning')
    expect(r.findings[0].level).toBe('danger')
  })

  it('③ 안전한 표준 계약서: 위험·주의 0건', () => {
    expect(count(safe, 'danger')).toBe(0)
    expect(count(safe, 'warning')).toBe(0)
    expect(count(safe, 'safe')).toBeGreaterThanOrEqual(5)
    expect(analyze(safe).prescriptions).toEqual([])
  })

  it('종합 판정: 위험 있으면 보류, 안전 샘플도 안전을 보장하지 않는다', () => {
    expect(overallVerdict(analyze(toxic))?.label).toBe('계약 보류 권장')
    expect(overallVerdict(analyze(safe))?.label).toContain('안전 보장 아님')
    expect(overallVerdict(analyze({ leaseType: 'monthly', text: '' }))).toBeNull()
  })

  it('집주인 요청 메시지에 처방 특약이 번호순으로 들어간다', () => {
    const r = analyze(toxic)
    const msg = landlordMessage(r)
    expect(msg).toMatch(/^안녕하세요/)
    expect(msg).toContain(`1. ${r.prescriptions[0].clause}`)
  })

  it('보고서 내보내기에 체크리스트·처방전·면책 문구가 들어간다', () => {
    const r = analyze(toxic)
    const md = buildReport(r, 'md')
    expect(md).toContain('## 안전 특약 처방전')
    expect(md).toContain('- [ ] 🔴 위험')
    expect(md).toContain('법률 자문이 아닌')
    expect(md).toContain('종합 판정: 🔴 계약 보류 권장')
    expect(md).toContain('## 계약 전 필수 확인 서류')
    const txt = buildReport(r, 'txt')
    expect(txt).not.toContain('##')
    expect(txt).toContain(r.prescriptions[0].clause)
  })
})
