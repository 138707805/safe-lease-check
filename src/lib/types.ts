export type Level = 'danger' | 'warning' | 'safe'
export type LeaseType = 'jeonse' | 'monthly'

/** 금액은 모두 만원 단위 */
export interface AnalyzeInput {
  leaseType: LeaseType
  text: string
  deposit?: number
  marketPrice?: number
  /** 선순위 채권 합계(근저당 채권최고액 등) */
  seniorDebt?: number
}

export interface Evidence {
  kind: 'quote' | 'calc' | 'missing'
  text: string
}

export interface Finding {
  id: string
  level: Level
  title: string
  reason: string
  evidence?: Evidence
  /** 이 항목을 막기 위한 안전 특약 문구 */
  clause?: string
  source: 'rules' | 'ai'
}

export interface Prescription {
  id: string
  title: string
  clause: string
}

export interface AnalyzeResult {
  findings: Finding[]
  prescriptions: Prescription[]
  mode: 'ai' | 'rules'
  fallbackReason?: string
  aiSummary?: string
  numbers: {
    deposit?: number
    marketPrice?: number
    seniorDebt?: number
    ratio?: number
    /** 수치를 본문 텍스트에서 뽑았는지 여부 */
    extracted: ('deposit' | 'marketPrice' | 'seniorDebt')[]
  }
}
