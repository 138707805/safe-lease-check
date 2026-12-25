import type { AnalyzeInput, AnalyzeResult, Finding, LeaseType, Level } from './types'

/* ───────────── 금액 파싱/표시 ───────────── */

const HANGUL_DIGITS = '영일이삼사오육칠팔구'

function parseSmall(s: string): number | null {
  if (s === '') return 0
  const m = s.match(/^(?:(\d*)천)?(?:(\d*)백)?(?:(\d*)십)?(\d*)$/)
  if (!m) return null
  const unit = (d: string | undefined, u: number) => (d === undefined ? 0 : (d === '' ? 1 : Number(d)) * u)
  return unit(m[1], 1000) + unit(m[2], 100) + unit(m[3], 10) + (m[4] ? Number(m[4]) : 0)
}

/** "2억 5,000만원", "250,000,000원", "금 이억오천만원정" → 원 단위 숫자 */
export function parseKoreanAmount(raw: string): number | null {
  let s = raw.replace(/[,\s]/g, '').replace(/^(일금|금)/, '').replace(/(원정|원|정)$/, '')
  s = s.replace(/[영일이삼사오육칠팔구]/g, (c) => String(HANGUL_DIGITS.indexOf(c)))
  const m = s.match(/^(?:([\d천백십]*)억)?(?:([\d천백십]*)만)?([\d천백십]*)$/)
  if (!m || s === '') return null
  const eok = m[1] === undefined ? 0 : m[1] === '' ? 1 : parseSmall(m[1])
  const man = m[2] === undefined ? 0 : m[2] === '' ? 1 : parseSmall(m[2])
  const rest = parseSmall(m[3])
  if (eok === null || man === null || rest === null) return null
  return eok * 1e8 + man * 1e4 + rest
}

/** 만원 단위 → "2억 5,000만원" */
export function formatManwon(n: number): string {
  const v = Math.round(n)
  const eok = Math.floor(v / 10000)
  const man = v % 10000
  if (eok && man) return `${eok.toLocaleString('ko-KR')}억 ${man.toLocaleString('ko-KR')}만원`
  if (eok) return `${eok.toLocaleString('ko-KR')}억원`
  if (!man) return '0원'
  return `${man.toLocaleString('ko-KR')}만원`
}

// 한글 숫자 금액은 붙여 쓴 경우만, 숫자 금액은 "2억 5,000만"처럼 띄어 쓴 경우도 인식
const AMOUNT = '([0-9영일이삼사오육칠팔구][0-9영일이삼사오육칠팔구십백천만억,]*(?:\\s+\\d[0-9천백십만억,]*)*)\\s*원?'

/** 라벨 뒤 금액(만원)을 모두 찾는다. 100만원 미만은 오인식으로 보고 버린다. */
function findAmounts(text: string, label: string): number[] {
  const re = new RegExp(`${label}\\s*[:：]?\\s*(?:은|는|이|가)?\\s*(?:\\([^)\\n]{0,10}\\)\\s*)?(?:일금|금)?\\s*${AMOUNT}`, 'g')
  const out: number[] = []
  for (const m of text.matchAll(re)) {
    const won = parseKoreanAmount(m[1])
    if (won !== null && won >= 1_000_000) out.push(Math.round(won / 10000))
  }
  return out
}

/* ───────────── 입력 검증 (서버·클라이언트 공용) ───────────── */

export const MAX_TEXT = 30000
const MAX_MANWON = 10_000_000 // 1,000억

export function validateInput(body: unknown): AnalyzeInput | string {
  if (!body || typeof body !== 'object') return '요청 본문이 비어 있어요.'
  const b = body as Record<string, unknown>
  const leaseType: LeaseType = b.leaseType === 'monthly' ? 'monthly' : 'jeonse'
  const text = typeof b.text === 'string' ? b.text : ''
  if (text.length > MAX_TEXT) return `문구는 ${MAX_TEXT.toLocaleString()}자 이하로 넣어 주세요.`
  const out: AnalyzeInput = { leaseType, text }
  for (const k of ['deposit', 'marketPrice', 'seniorDebt'] as const) {
    const v = b[k]
    if (v === undefined || v === null || v === '') continue
    const n = typeof v === 'number' ? v : Number(v)
    if (!Number.isFinite(n) || n < 0 || n > MAX_MANWON) return '금액은 0 이상 1,000억 이하(만원 단위)로 넣어 주세요.'
    out[k] = n
  }
  return out
}

/* ───────────── 문장 도구 ───────────── */

export function splitSentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.。!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1)
}

const find = (sentences: string[], ...res: RegExp[]) => sentences.find((s) => res.every((r) => r.test(s)))
const quote = (s: string) => ({ kind: 'quote' as const, text: s.length > 220 ? s.slice(0, 217) + '…' : s })
const missing = (what: string) => ({ kind: 'missing' as const, text: `계약서에서 ${what} 취지의 특약을 찾지 못했어요.` })

/* ───────────── 안전 특약 문구 ───────────── */

export const CLAUSES = {
  nextDay:
    '임대인은 잔금 지급일 다음 날까지 저당권 등 담보권을 설정하거나 소유권을 이전하지 않는다. 이를 위반하여 임차인에게 손해가 발생한 경우 임차인은 계약을 해제할 수 있으며, 임대인은 지급받은 금원 전액을 즉시 반환하고 손해를 배상한다.',
  restore:
    '임차인의 원상복구 의무는 임차인의 고의·과실로 인한 훼손에 한하며, 통상의 사용에 따른 자연 마모·노후(도배·장판 변색, 못 자국 등)는 원상복구 대상에서 제외한다.',
  depositInterest:
    '임대인은 계약 종료일에 보증금을 반환하며, 반환이 지연되는 경우 지연일수에 대하여 법정 지연손해금을 지급한다.',
  depositNoCondition:
    '보증금 반환은 신규 임차인의 입주 여부와 관계없이 계약 종료일에 이루어진다.',
  penalty: '계약 해제·해지에 따른 손해배상 예정액은 계약금 상당액을 넘지 않는 것으로 하며, 보증금을 몰수하지 않는다.',
  landlordTermination: '임대인은 주택임대차보호법이 정한 사유 외에는 계약기간 중 일방적으로 계약을 해지하거나 퇴거를 요구할 수 없다.',
  rentIncrease:
    '계약기간 중 차임·보증금 증액은 주택임대차보호법 제7조에 따라 약정액의 5% 이내로 하며, 계약일 또는 직전 증액일로부터 1년 이내에는 증액하지 않는다.',
  moveIn: '임차인은 잔금 지급일에 전입신고 및 확정일자를 받을 수 있으며, 임대인은 이에 협조한다.',
  repair:
    '보일러·배관·누수·전기 등 주요 설비의 고장 및 노후로 인한 수선은 임대인이 부담하고, 임차인의 고의·과실로 인한 경우에 한하여 임차인이 부담한다.',
  guarantee:
    '임대인은 임차인의 전세보증금반환보증(HUG·HF·SGI 등) 가입에 협조하며, 임대인의 사유로 가입이 거절될 경우 임차인은 계약을 해제할 수 있고 임대인은 지급받은 금원 전액을 즉시 반환한다.',
  loan: '임차인의 전세자금대출이 임대인 또는 주택의 사유로 승인되지 않을 경우 본 계약은 무효로 하며, 임대인은 지급받은 계약금 전액을 즉시 반환한다.',
  tax: '임대인은 계약 체결 시 국세·지방세 완납증명서를 임차인에게 제시하며, 잔금 지급일 전 체납 사실이 확인되면 임차인은 계약을 해제하고 지급한 금원 전액을 반환받는다.',
  mortgageCancel:
    '임대인은 잔금 지급과 동시에 기존 근저당권을 말소(또는 약정한 금액 이하로 감액 등기)하며, 이를 이행하지 않을 경우 임차인은 계약을 해제할 수 있고 임대인은 지급받은 금원 전액을 즉시 반환한다.',
  renewal: '임차인의 계약갱신요구권(주택임대차보호법 제6조의3)은 이 계약의 어떠한 특약으로도 제한되지 않는다.',
  longTermRepair:
    '장기수선충당금은 소유자인 임대인이 부담하며, 임차인이 관리비와 함께 납부한 금액은 계약 종료 시 임대인이 정산하여 반환한다.',
  deduction:
    '보증금에서 공제할 수 있는 금액은 미납 차임·관리비와 임차인의 고의·과실로 인한 손해 중 영수증 등으로 확인된 금액에 한하며, 퇴실 청소비는 ○○원으로 정액 기재한다.',
  building: '임대인은 해당 주택이 건축물대장상 위반건축물이 아님을 보증하며, 위반건축물로 확인되어 전세자금대출·보증보험이 거절되는 경우 임차인은 계약을 해제하고 지급한 금원 전액을 즉시 반환받는다.',
  priorTenants:
    '임대인은 계약 체결 전 선순위 임대차 정보(확정일자 부여현황 및 다른 임차인의 보증금 총액)를 임차인에게 제시하며, 제시한 내용이 사실과 다른 경우 임차인은 계약을 해제하고 지급한 금원 전액을 즉시 반환받는다.',
  agent: '본 계약은 임대인의 대리인이 체결하며, 대리인은 임대인의 위임장과 인감증명서를 첨부한다. 계약금·잔금은 등기부상 소유자 명의 계좌로만 지급한다.',
  registry: '임대인은 잔금 지급일까지 신탁·압류·가압류·가처분·경매 등 임차권에 앞서는 권리 하자를 모두 해소하며, 해소하지 못할 경우 임차인은 계약을 해제하고 지급한 금원 전액을 즉시 반환받는다.',
}

/* ───────────── 규칙 엔진 ───────────── */

type Rule = (ctx: { s: string[]; text: string; input: AnalyzeInput }) => Omit<Finding, 'source'> | null

const NEGATED = /(없음|없다|없는|없을|아니|아님|않)/

/* ── 원상복구 특약: 안전한 제한 문구와 포괄 부과 문구를 구분 ── */
const RESTORE_HIT = /원상\s*(복구|회복)/
// 임차인 책임에서 빼야 할 대상(자연 마모·노후·통상 손모)
const RESTORE_WEAR = /(통상|자연|일상|정상)(?:의)?\s*(?:사용(?:에\s*따른)?\s*)?(?:손모|마모|노후)|(?:손모|마모|노후)/
// 제외·면제 표현
const RESTORE_EXCLUDE = /(?:제외|제하지|제하고|면제|부담하지|책임지지|의무가?\s*없|대상(?:이|에서)\s*(?:아니|빠)|공제하지|빼고|뺀\s*나머지)/
// 범위를 좁히는 표현: "~외의", "~초과", "~에 한하여/한정", "국한", "~에만"
const RESTORE_SCOPE = /(?:외의|이외|초과(?:하는|한|할)?|에\s*한(?:하여|해|하며|정|하는|한다|하다|함)|한해|한정|국한|에만|만을|만\s*(?:원상|복구|회복|한다|하며|부담|책임|적용|대상))/
// 임차인의 고의·과실 또는 임차인이 설치·변경한 부분
const RESTORE_CAUSE = /(?:고의|과실|임차인[의가]?\s*(?:설치|변경|증축|가한|부속)|임차인이\s*(?:설치|변경|증축|시공|반입|가한))/
// "포함·관계없이·불문"처럼 제한을 무력화하는 표현
const RESTORE_WAIVE = /(?:포함|까지|불문|막론|관계\s*없)/

function isLimitedRestore(sentence: string): boolean {
  if (!RESTORE_HIT.test(sentence)) return false
  const wear = RESTORE_WEAR.test(sentence)
  const exclude = RESTORE_EXCLUDE.test(sentence)
  const scope = RESTORE_SCOPE.test(sentence)
  const cause = RESTORE_CAUSE.test(sentence)
  const waived = RESTORE_WAIVE.test(sentence)
  if (waived) return false
  if (exclude && (wear || cause)) return true
  if (wear && scope) return true
  if (cause && scope) return true
  return false
}

const RULES: Rule[] = [
  // 원상복구 의무 포괄 부과
  ({ s }) => {
    const hit = s.filter((x) => RESTORE_HIT.test(x))
    const limited = hit.find((x) => isLimitedRestore(x))
    if (limited)
      return {
        id: 'restore', level: 'safe', title: '원상복구 범위가 임차인 귀책·통상 손모 기준으로 제한됨',
        reason: '고의·과실로 인한 훼손이나 일부 손상만 원상복구 대상으로 정해 두어, 자연 마모·노후까지 과다 공제될 위험이 낮습니다.', evidence: quote(limited),
      }
    const broad = hit.find((x) => /(일체|모든|전부|전체|전액|불문|막론|자연\s*(마모|손모|노후)|통상(의)?\s*(손모|마모|사용)|노후|도배|장판|신품|새\s*것|원상\s*(복구|회복)\s*(비용|공사))/.test(x))
    if (broad)
      return {
        id: 'restore', level: 'danger', title: '임차인에게 원상복구 의무를 포괄적으로 부과',
        reason: '원상회복은 임차인이 부속시킨 물건과 고의·과실 훼손에 한정되는 것이 원칙이며(민법 제654조·제615조), 판례·실무상 통상의 사용으로 생긴 손모는 임대인 부담으로 봅니다. 포괄 조항은 보증금 과다 공제의 근거로 쓰일 수 있어요.',
        evidence: quote(broad), clause: CLAUSES.restore,
      }
    return null
  },
  // 보증금 반환 지연 이자 면제
  ({ s }) => {
    const x = find(s, /보증금/, /(이자|지연\s*손해금|지연이자)/, /(면제|청구하지|청구할\s*수\s*없|없는\s*것으로|않는다|않기로|포기)/)
    return !x ? null : {
      id: 'deposit-interest', level: 'danger', title: '보증금 반환 지연 이자(지연손해금) 면제',
      reason: '계약 종료 시 보증금 반환과 집 인도는 동시이행 관계입니다. 지연손해금 청구권을 미리 포기하면 집주인이 반환을 미뤄도 압박할 수단이 사라집니다.',
      evidence: quote(x), clause: CLAUSES.depositInterest,
    }
  },
  // 새 임차인 입주 조건부 반환
  ({ s }) => {
    const x = find(s, /보증금/, /(새로운|신규|다음|후속|새)\s*(임차인|세입자)/, /(반환|돌려)/)
    return !x ? null : {
      id: 'deposit-condition', level: 'danger', title: '보증금 반환을 새 임차인 입주에 연동',
      reason: '보증금 반환 시점은 계약 종료일입니다. 새 세입자를 구할 때까지 반환을 미루는 조항은 반환 지연을 정당화하는 데 쓰일 수 있어요.',
      evidence: quote(x), clause: CLAUSES.depositNoCondition,
    }
  },
  // 보증금 몰수·과다 위약금
  ({ s }) => {
    const x = find(s, /보증금/, /(몰수|귀속)/) ?? s.find((y) => /위약금/.test(y) && Number(y.match(/(\d+)\s*%/)?.[1] ?? 0) > 10)
    return x ? {
      id: 'penalty', level: 'danger', title: '중도 해지 시 보증금 몰수·과다 위약금',
      reason: '과도한 손해배상 예정액은 법원이 감액할 수 있지만(민법 제398조), 소송 전까지는 보증금을 돌려받지 못하는 근거로 쓰입니다.',
      evidence: quote(x), clause: CLAUSES.penalty,
    } : null
  },
  // 임대인 일방 해지
  ({ s }) => {
    const x = find(s, /임대인/, /(언제든지|언제든|임의로|일방적으로|필요\s*시)/, /(해지|해제|퇴거|명도|비워)/)
    return !x ? null : {
      id: 'landlord-termination', level: 'danger', title: '임대인의 일방적 계약 해지·퇴거 요구 허용',
      reason: '주택임대차보호법은 최소 2년의 계약기간을 보장하며(제4조), 이 법에 위반되어 임차인에게 불리한 약정은 효력이 없습니다(제10조).',
      evidence: quote(x), clause: CLAUSES.landlordTermination,
    }
  },
  // 전입신고·확정일자 금지
  ({ s }) => {
    const x = s.find((y) => /(전입\s*신고|확정\s*일자|주민등록)\s*(를|을|는|은)?\s*(받지|하지|할\s*수\s*없|금지|불가|못)/.test(y))
    return x ? {
      id: 'move-in-ban', level: 'danger', title: '전입신고·확정일자를 막는 특약',
      reason: '전입신고(주민등록)와 입주로 대항력이, 확정일자로 우선변제권이 생깁니다(주택임대차보호법 제3조·제3조의2). 이를 막으면 집이 경매로 넘어갈 때 보증금을 보호받기 어렵습니다.',
      evidence: quote(x), clause: CLAUSES.moveIn,
    } : null
  },
  // 등기부 위험 권리
  ({ s }) => {
    const x = s.find((y) => /(신탁(등기|원부|회사|재산)|수탁자|가압류|압류|가처분|경매\s*개시|임의\s*경매|강제\s*경매)/.test(y) && !NEGATED.test(y))
    return x ? {
      id: 'registry', level: 'danger', title: '등기부에 신탁·압류·경매 등 위험 권리 기재',
      reason: '신탁 주택은 수탁자(신탁사) 동의 없는 임대차가 보호받지 못할 수 있고, 압류·가압류·경매가 진행 중이면 보증금 회수가 매우 불확실합니다.',
      evidence: quote(x), clause: CLAUSES.registry,
    } : null
  },
  // 계약갱신요구권 포기
  ({ s }) => {
    const x = s.find((y) => /(임차인|세입자)/.test(y) && /갱신\s*(요구|청구)|계약\s*갱신/.test(y) &&
      /(포기|하지\s*(않|아니)|할\s*수\s*없|요구하지|청구하지|불가)/.test(y) && !/임대인[은는이가]?[^.]{0,20}거절/.test(y))
    return x ? {
      id: 'renewal', level: 'danger', title: '계약갱신요구권 포기·제한 특약',
      reason: '임차인은 1회에 한해 2년 계약 갱신을 요구할 수 있고(주택임대차보호법 제6조의3), 이를 미리 포기시키는 약정은 임차인에게 불리하여 효력이 없습니다(제10조). 그래도 분쟁 소지가 되니 빼는 것이 좋습니다.',
      evidence: quote(x), clause: CLAUSES.renewal,
    } : null
  },
  // 장기수선충당금 전가
  ({ s }) => {
    const x = find(s, /장기\s*수선\s*충당금/, /(임차인|세입자)/, /(부담|납부)/)
    return x && !/(반환|돌려|정산|임대인이\s*부담|소유자가\s*부담)/.test(x) ? {
      id: 'long-term-repair', level: 'warning', title: '장기수선충당금을 임차인에게 최종 부담',
      reason: '장기수선충당금은 공동주택관리법상 소유자가 부담합니다. 임차인이 관리비와 함께 냈다면 계약 종료 시 돌려받을 수 있어야 합니다.',
      evidence: quote(x), clause: CLAUSES.longTermRepair,
    } : null
  },
  // 보증금 임의 공제
  ({ s }) => {
    const x = s.find((y) => /보증금/.test(y) && /(공제|차감|제하고|빼고)/.test(y) && !/(원상|이자)/.test(y) &&
      /(임대인이\s*정한|임대인\s*임의|임의로|기타\s*비용|명목|일체|청소비)/.test(y) && !/\d[\d,]*\s*원/.test(y))
    return x ? {
      id: 'deduction', level: 'warning', title: '금액이 정해지지 않은 보증금 공제 조항',
      reason: '청소비·기타 비용을 임대인이 정하는 대로 보증금에서 빼는 조항은 퇴거 때 과다 공제 분쟁으로 이어지기 쉽습니다. 공제 항목과 금액을 미리 정해 두세요.',
      evidence: quote(x), clause: CLAUSES.deduction,
    } : null
  },
  // 위반건축물
  ({ s, input }) => {
    const x = s.find((y) => /위반\s*건축물/.test(y) && !NEGATED.test(y))
    return x ? {
      id: 'building', level: input.leaseType === 'jeonse' ? 'danger' : 'warning', title: '위반건축물 기재',
      reason: '위반건축물은 전세자금대출·전세보증금반환보증이 거절될 수 있고, 불법 개조된 공간(예: 근린생활시설 주거 사용)은 보호에 공백이 생길 수 있습니다.',
      evidence: quote(x), clause: CLAUSES.building,
    } : null
  },
  // 차임 인상
  ({ s }) => {
    const x = s.find((y) => /(차임|월세|보증금)/.test(y) && /(인상|증액|올릴|올린)/.test(y) &&
      (/(임의|언제든|일방)/.test(y) || Number(y.match(/(\d+)\s*%/)?.[1] ?? 0) > 5))
    return x ? {
      id: 'rent-increase', level: 'warning', title: '법정 상한을 넘는 차임·보증금 인상 조항',
      reason: '계약기간 중 증액 청구는 약정액의 5%를 넘을 수 없고, 계약 후 1년 이내에는 할 수 없습니다(주택임대차보호법 제7조).',
      evidence: quote(x), clause: CLAUSES.rentIncrease,
    } : null
  },
  // 수리비 전가
  ({ s }) => {
    const x = s.find((y) => !/원상/.test(y) && /(수리|수선|보수|교체)/.test(y) && /(일체|모든|전부|전액)/.test(y) && /(임차인|세입자)/.test(y) && /(부담|책임)/.test(y))
    return x ? {
      id: 'repair', level: 'warning', title: '수리·수선 비용을 임차인에게 일괄 전가',
      reason: '임대인은 계약기간 동안 집을 사용·수익에 필요한 상태로 유지할 의무가 있습니다(민법 제623조). 보일러·누수 같은 주요 설비까지 임차인 부담으로 돌리는 조항은 주의가 필요합니다.',
      evidence: quote(x), clause: CLAUSES.repair,
    } : null
  },
]

// "~하지 않을 경우 해제"처럼 조건으로 쓰인 부정은 임차인을 보호하는 문구이므로 제외
const REFUSED = '[^.,]{0,10}(?:않|없|못|거부|아니)(?!을|아|으면|는\\s*경우|하는\\s*경우|할|될)'
const refuses = (verbs: string) => new RegExp(`(?:${verbs})${REFUSED}`)

/**
 * 보호 내용(ok)이 확인될 때만 안전으로 판정한다.
 * 같은 주제를 다루지만 반대로 적힌 문구(against)는 위험, 둘 다 아니면 누락으로 본다.
 */
const PROTECTIONS: {
  id: string
  only?: LeaseType
  when?: (c: { seniorDebt: number; text: string }) => boolean
  present: RegExp[]
  ok: RegExp
  against: RegExp
  missingLevel: (t: LeaseType) => Level
  safeTitle: string
  missingTitle: string
  missingWhat: string
  reason: string
  clause: string
}[] = [
  {
    id: 'next-day', present: [/(익일|다음\s*날)/, /(근저당|저당|담보|권리|대출)/],
    ok: /(설정|이전|변경|변동|제공|처분|대출|받)(?:을|를|은|는|이)?\s*(?:하지|되지|시키지|지|할\s*수)?\s*(?:않|아니|못|금지|없)/,
    against: /(설정|제공|처분|대출)(?:을|를)?\s*(?:할|받을)\s*수\s*있|임차인[^.]*이의[^.,]{0,10}(?:않|없|못)/,
    missingLevel: (t) => (t === 'jeonse' ? 'danger' : 'warning'),
    safeTitle: '전입신고 익일 효력 공백 방어 특약 있음',
    missingTitle: '전입신고·확정일자 익일 효력 공백 방어 특약 누락',
    missingWhat: "'잔금일 다음 날까지 근저당 등 담보권 설정 금지'",
    reason: '전입신고로 생기는 대항력은 다음 날 0시부터 효력이 생깁니다(주택임대차보호법 제3조 제1항). 잔금일 당일 집주인이 대출(근저당)을 받으면 그 근저당이 세입자보다 앞서게 됩니다.',
    clause: CLAUSES.nextDay,
  },
  {
    id: 'guarantee', only: 'jeonse', present: [/(보증\s*보험|반환\s*보증|HUG|주택도시보증공사|SGI|서울보증|HF|주택금융공사)/],
    ok: /(협조|동의|해제|무효|가입(?:을|에)?\s*(?:할\s*수\s*있|가능))/,
    against: new RegExp(`${refuses('협조|동의|책임').source}|포기|가입[^.,]{0,10}(?:할\\s*수\\s*없|하지\\s*(?:않는다|않기로|아니한다|못한다)|불가(?!\\s*(?:시|능?\\s*(?:할|한|하면|해|시|일))))`),
    missingLevel: () => 'warning',
    safeTitle: '전세보증금반환보증 가입 협조 특약 있음',
    missingTitle: '전세보증금반환보증 가입 협조 특약 누락',
    missingWhat: "'보증보험(반환보증) 가입 협조'",
    reason: '반환보증에 가입하면 집주인이 보증금을 돌려주지 못해도 보증기관에서 받을 수 있습니다. 가입 거절 시 해제할 수 있게 해 두면 위험한 집을 걸러낼 수 있어요.',
    clause: CLAUSES.guarantee,
  },
  {
    id: 'loan', only: 'jeonse', present: [/대출/, /(불가|거절|안\s*될|않을|승인되지|실행되지|부결)/, /(무효|해제|반환)/],
    ok: /(무효|해제|반환)/,
    against: new RegExp(`${refuses('반환|해제|무효').source}|몰수|위약금(?!\\s*없이)`),
    missingLevel: () => 'warning',
    safeTitle: '전세자금대출 불가 시 계약 무효 특약 있음',
    missingTitle: '전세자금대출 불가 시 계약 무효 특약 누락',
    missingWhat: "'대출 불가 시 계약 무효·계약금 반환'",
    reason: '주택 사정(위반건축물, 선순위 권리 등)으로 대출이 거절되면 잔금을 못 내 계약금을 잃을 수 있습니다.',
    clause: CLAUSES.loan,
  },
  {
    id: 'tax', present: [/(국세|지방세|체납|완납|납세)/],
    ok: /(제시|제출|교부|첨부|완납|확인|해제|열람|체납[^.,]{0,10}없)/,
    against: new RegExp(`체납[^.,]{0,12}있(?:으며|음|고|다|지만|으나)|${refuses('제시|제출|교부|첨부|열람|고지|설명|확인').source}`),
    missingLevel: () => 'warning',
    safeTitle: '임대인 세금 체납 확인 특약 있음',
    missingTitle: '임대인 국세·지방세 체납 확인 특약 누락',
    missingWhat: "'국세·지방세 완납증명 제시'",
    reason: '집주인의 세금 체납이 있으면 경매 시 조세채권이 보증금보다 먼저 배당될 수 있습니다.',
    clause: CLAUSES.tax,
  },
  {
    id: 'mortgage-cancel', only: 'jeonse', when: (c) => c.seniorDebt > 0, present: [/(말소|감액)/],
    ok: /(말소|감액)(?:등기)?(?:을|를)?\s*(?:하|한|해|조건|완료|등기)/,
    against: refuses('말소|감액'),
    missingLevel: () => 'warning',
    safeTitle: '기존 근저당 말소·감액 조건 특약 있음',
    missingTitle: '기존 근저당 말소·감액 조건 특약 누락',
    missingWhat: "'잔금일에 기존 근저당 말소(감액)'",
    reason: '근저당이 있는 집은 경매 시 근저당권자가 보증금보다 먼저 배당받습니다. 말소·감액을 잔금 조건으로 걸어 두어야 합니다.',
    clause: CLAUSES.mortgageCancel,
  },
  {
    id: 'prior-tenants', when: (c) => /다가구/.test(c.text),
    present: [/(선순위\s*(임대차|임차|보증금)|확정일자\s*부여\s*현황|임대차\s*정보|다른\s*임차인)/],
    ok: /(제시|제출|제공|교부|첨부|고지|확인|열람)/,
    against: refuses('제시|제출|제공|교부|첨부|고지|설명|확인|열람'),
    missingLevel: (t) => (t === 'jeonse' ? 'danger' : 'warning'),
    safeTitle: '다가구 선순위 임대차 정보 확인 특약 있음',
    missingTitle: '다가구주택 선순위 임차인 보증금 확인 특약 누락',
    missingWhat: "'선순위 임대차 정보(확정일자 부여현황) 제시'",
    reason: '다가구주택은 한 건물에 여러 세입자가 있어, 먼저 확정일자를 받은 세입자들의 보증금이 내 보증금보다 먼저 배당됩니다. 임대인에게 선순위 임대차 정보 제시를 요구할 수 있습니다(주택임대차보호법 제3조의7).',
    clause: CLAUSES.priorTenants,
  },
  {
    id: 'agent', when: (c) => /(대리인|대리\s*계약|위임을\s*받)/.test(c.text), present: [/(위임장|인감\s*증명)/],
    ok: /(첨부|제시|제출|교부|확인|지참)/,
    against: new RegExp(`(?:위임장|인감\\s*증명서?)[^.,]{0,8}(?:없이|생략)|${refuses('첨부|제시|제출|교부|확인|지참').source}`),
    missingLevel: () => 'warning',
    safeTitle: '대리 계약 위임장·인감증명 확인 있음',
    missingTitle: '대리인 계약인데 위임장·인감증명 확인 특약 누락',
    missingWhat: "'위임장·인감증명서 첨부, 소유자 명의 계좌 입금'",
    reason: '소유자가 아닌 대리인과 계약하면 대리권이 없을 때 계약 효력을 다투기 어렵습니다. 위임장·인감증명서를 받고 돈은 반드시 소유자 명의 계좌로 보내세요.',
    clause: CLAUSES.agent,
  },
]

const ORDER: Record<Level, number> = { danger: 0, warning: 1, safe: 2 }

export function analyze(input: AnalyzeInput): AnalyzeResult {
  const text = input.text ?? ''
  const s = splitSentences(text)
  const findings: Finding[] = []

  // 1) 수치: 입력값 우선, 없으면 본문에서 추출
  const extracted: AnalyzeResult['numbers']['extracted'] = []
  const pick = (key: 'deposit' | 'marketPrice' | 'seniorDebt', label: string, sum = false) => {
    if (input[key] !== undefined) return input[key]
    const found = findAmounts(text, label)
    if (!found.length) return undefined
    extracted.push(key)
    return sum ? found.reduce((a, b) => a + b, 0) : found[0]
  }
  const deposit = pick('deposit', '(?:임대차\\s*)?보증금')
  const marketPrice = pick('marketPrice', '(?:KB\\s*)?(?:시세|매매가|매매\\s*시세|감정가)')
  const seniorDebt = pick('seniorDebt', '채권\\s*최고액', true)
  let ratio: number | undefined

  if (deposit !== undefined && marketPrice) {
    const debt = seniorDebt ?? 0
    const debtUnknown = seniorDebt === undefined
    ratio = (debt + deposit) / marketPrice
    const pct = (ratio * 100).toFixed(1)
    const calc = `(선순위 채권 ${formatManwon(debt)} + 보증금 ${formatManwon(deposit)}) ÷ 시세 ${formatManwon(marketPrice)} = ${pct}% (기준 70%)` +
      (debtUnknown ? ' · 근저당 정보가 없어 0원으로 계산' : '') +
      (extracted.includes('seniorDebt') ? ' · 등기부 채권최고액 합계(말소된 건이 섞였는지 확인하세요)' : '')
    // 근저당을 모르면 비율이 낮아도 안전으로 판정하지 않는다
    const level: Level = ratio > 0.7 ? 'danger' : ratio > 0.6 || debtUnknown ? 'warning' : 'safe'
    findings.push({
      id: 'ratio', level, source: 'rules', evidence: { kind: 'calc', text: calc },
      title: level === 'danger' ? `깡통전세 위험: 선순위 채권+보증금이 시세의 ${pct}%`
        : ratio <= 0.6 && debtUnknown ? `근저당을 확인하지 않은 계산값: 보증금만 시세의 ${pct}%`
        : level === 'warning' ? `선순위 채권+보증금이 시세의 ${pct}% — 70% 기준에 근접`
        : `선순위 채권+보증금이 시세의 ${pct}%로 70% 기준 이하`,
      reason: '경매 낙찰가는 보통 시세보다 낮아서, 선순위 채권과 보증금의 합이 시세의 70%를 넘으면 보증금을 다 돌려받지 못할 위험이 커집니다(흔히 깡통전세 신호로 봅니다).',
      clause: ratio > 0.6 ? CLAUSES.mortgageCancel : undefined,
    })
  } else if (input.leaseType === 'jeonse') {
    findings.push({
      id: 'ratio', level: 'warning', source: 'rules', title: '시세·보증금 정보가 없어 깡통전세 위험을 계산하지 못함',
      reason: '보증금·시세·근저당(채권최고액)을 넣으면 선순위 채권+보증금이 시세의 몇 %인지 계산해 드려요. 전세는 반드시 확인해야 하는 항목입니다.',
      evidence: { kind: 'missing', text: `확인된 값: 보증금 ${deposit === undefined ? '없음' : formatManwon(deposit)}, 시세 ${marketPrice ? formatManwon(marketPrice) : '없음'}` },
    })
  }

  // 2) 계약서 문구 규칙 (본문이 있을 때만)
  if (s.length) {
    for (const rule of RULES) {
      const f = rule({ s, text, input })
      if (f) findings.push({ ...f, source: 'rules' })
    }
    for (const p of PROTECTIONS) {
      if (p.only && p.only !== input.leaseType) continue
      if (p.when && !p.when({ seniorDebt: seniorDebt ?? 0, text })) continue
      const topic = s.filter((x) => p.present.every((r) => r.test(x)))
      const against = topic.find((x) => p.against.test(x))
      if (against) {
        findings.push({ id: p.id, level: 'danger', title: `임차인 보호와 반대로 적힌 문구 (${p.safeTitle.replace(/ (특약 )?있음$/, '')})`, reason: p.reason, evidence: quote(against), clause: p.clause, source: 'rules' })
        continue
      }
      const hit = topic.find((x) => p.ok.test(x))
      findings.push(hit
        ? { id: p.id, level: 'safe', title: p.safeTitle, reason: p.reason, evidence: quote(hit), source: 'rules' }
        : { id: p.id, level: p.missingLevel(input.leaseType), title: p.missingTitle, reason: p.reason, evidence: missing(p.missingWhat), clause: p.clause, source: 'rules' })
    }
  }

  findings.sort((a, b) => ORDER[a.level] - ORDER[b.level])
  return {
    findings,
    prescriptions: buildPrescriptions(findings),
    mode: 'rules',
    numbers: { deposit, marketPrice, seniorDebt, ratio, extracted },
  }
}

export function buildPrescriptions(findings: Finding[]) {
  return findings
    .filter((f, i) => f.level !== 'safe' && f.clause && findings.findIndex((g) => g.clause === f.clause) === i)
    .map((f) => ({ id: f.id, title: f.title, clause: f.clause! }))
}
