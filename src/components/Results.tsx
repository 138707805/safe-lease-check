import { useState, type RefObject } from 'react'
import { formatManwon } from '../lib/engine'
import { buildReport, DOC_CHECKLIST, downloadFile, landlordMessage, LEVEL_LABEL, overallVerdict, prescriptionText } from '../lib/report'
import type { AnalyzeResult, Finding, Level } from '../lib/types'

const STYLE: Record<Level, { card: string; pill: string; icon: string }> = {
  danger: { card: 'border-red-600 bg-red-50', pill: 'bg-red-700 text-white', icon: '⛔' },
  warning: { card: 'border-amber-500 bg-amber-50', pill: 'bg-amber-400 text-amber-950', icon: '⚠️' },
  safe: { card: 'border-emerald-600 bg-emerald-50', pill: 'bg-emerald-700 text-white', icon: '✅' },
}

function FindingCard({ f }: { f: Finding }) {
  const st = STYLE[f.level]
  return (
    <li className={`rounded-xl border-l-8 p-4 ${st.card}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${st.pill}`}>
          <span aria-hidden="true">{st.icon} </span>
          {LEVEL_LABEL[f.level]}
        </span>
        {f.source === 'ai' && <span className="rounded-full border border-violet-700 px-2 py-0.5 text-xs font-semibold text-violet-800">AI 추가 발견</span>}
        <h4 className="font-bold text-slate-900">{f.title}</h4>
      </div>
      <p className="mt-2 text-slate-800"><span className="font-semibold">판정 근거 · </span>{f.reason}</p>
      {f.evidence?.kind === 'quote' && (
        <figure className="mt-2">
          <figcaption className="text-sm font-semibold text-slate-700">계약서 원문</figcaption>
          <blockquote className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900">“{f.evidence.text}”</blockquote>
        </figure>
      )}
      {f.evidence?.kind === 'calc' && (
        <p className="mt-2 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900">
          <span className="font-sans font-semibold">계산 · </span>{f.evidence.text}
        </p>
      )}
      {f.evidence?.kind === 'missing' && <p className="mt-2 text-sm text-slate-700">🔍 {f.evidence.text}</p>}
    </li>
  )
}

const MARK_CLS: Record<Level, string> = {
  danger: 'bg-red-200 text-red-950 decoration-red-700',
  warning: 'bg-amber-200 text-amber-950 decoration-amber-700',
  safe: 'bg-emerald-200 text-emerald-950 decoration-emerald-700',
}

/** 계약서 원문에서 판정된 문장을 색으로 표시 */
function HighlightedText({ text, findings }: { text: string; findings: Finding[] }) {
  const marks = findings
    .flatMap((f) => {
      if (f.evidence?.kind !== 'quote') return []
      const q = f.evidence.text.replace(/…$/, '')
      const start = text.indexOf(q)
      return start < 0 ? [] : [{ start, end: start + q.length, f }]
    })
    .sort((a, b) => a.start - b.start)
  const parts: React.ReactNode[] = []
  let pos = 0
  for (const m of marks) {
    if (m.start < pos) continue // 겹치는 인용은 앞의 것만 표시
    parts.push(text.slice(pos, m.start))
    parts.push(
      <mark key={m.start} title={`${LEVEL_LABEL[m.f.level]}: ${m.f.title}`} className={`rounded px-0.5 underline decoration-2 ${MARK_CLS[m.f.level]}`}>
        <span className="sr-only">[{LEVEL_LABEL[m.f.level]}] </span>
        {text.slice(m.start, m.end)}
      </mark>,
    )
    pos = m.end
  }
  parts.push(text.slice(pos))
  return (
    <details className="rounded-xl border border-slate-300 bg-white p-4">
      <summary className="cursor-pointer font-bold">📝 계약서 원문에서 보기 <span className="font-normal text-slate-700">({marks.length}곳 표시)</span></summary>
      <p className="mt-2 text-sm text-slate-700">빨강=위험, 노랑=주의, 초록=안전. 표시된 문장에 마우스를 올리면 판정 항목이 보여요.</p>
      <div className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-mono text-sm leading-relaxed text-slate-900">{parts}</div>
    </details>
  )
}

export default function Results({ result, text, headingRef }: { result: AnalyzeResult; text: string; headingRef: RefObject<HTMLHeadingElement | null> }) {
  const [copied, setCopied] = useState('')
  const verdict = overallVerdict(result)
  const count = (l: Level) => result.findings.filter((f) => f.level === l).length
  const n = result.numbers

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(`${label} 복사했어요. 집주인·공인중개사에게 그대로 붙여넣어 보내세요.`)
    } catch {
      setCopied('복사하지 못했어요. 문구를 직접 선택해 복사해 주세요.')
    }
  }

  return (
    <section aria-labelledby="result-h" className="space-y-6">
      <h2 id="result-h" ref={headingRef} tabIndex={-1} className="scroll-mt-4 text-xl font-bold">진단 결과</h2>

      {verdict && (
        <div className={`rounded-xl border-2 p-4 ${STYLE[verdict.level].card}`}>
          <p className="text-lg font-bold text-slate-900">
            <span aria-hidden="true">{STYLE[verdict.level].icon} </span>종합 판정: {verdict.label}
          </p>
          <p className="mt-1 text-slate-800">{verdict.text}</p>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        {(['danger', 'warning', 'safe'] as const).map((l) => (
          <div key={l} className={`rounded-xl border-2 p-3 text-center ${STYLE[l].card}`}>
            <div className="text-sm font-semibold text-slate-800"><span aria-hidden="true">{STYLE[l].icon} </span>{LEVEL_LABEL[l]}</div>
            <div className="text-3xl font-bold text-slate-900">{count(l)}<span className="text-base font-semibold">건</span></div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-300 bg-white p-4 text-sm text-slate-800">
        <p>
          <span className="font-semibold">분석 방식 · </span>
          {result.mode === 'ai' ? '🤖 Workers AI + 규칙 엔진' : '📐 규칙 엔진'}
          {result.fallbackReason && <span className="text-slate-700"> — {result.fallbackReason}</span>}
        </p>
        {n.ratio !== undefined && (
          <p className="mt-1">
            <span className="font-semibold">사용한 수치 · </span>
            보증금 {formatManwon(n.deposit ?? 0)} / 시세 {formatManwon(n.marketPrice ?? 0)} / 선순위 채권 {formatManwon(n.seniorDebt ?? 0)}
            {n.extracted.length > 0 && ' (일부는 본문 텍스트에서 자동 추출)'}
          </p>
        )}
        {result.aiSummary && <p className="mt-1"><span className="font-semibold">AI 요약 · </span>{result.aiSummary}</p>}
      </div>

      <div>
        <h3 className="text-lg font-bold">항목별 판정</h3>
        {result.findings.length ? (
          <ul className="mt-3 space-y-3">{result.findings.map((f) => <FindingCard key={f.id} f={f} />)}</ul>
        ) : (
          <p className="mt-2 text-slate-700">판정할 항목을 찾지 못했어요. 특약 문구나 보증금·시세를 더 넣어 주세요.</p>
        )}
      </div>

      {text.trim() && <HighlightedText text={text} findings={result.findings} />}

      <div className="rounded-2xl border-2 border-blue-700 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold">💊 안전 특약 처방전</h3>
          {result.prescriptions.length > 0 && (
            <div className="flex flex-wrap gap-2 print:hidden">
              <button type="button" onClick={() => copy(prescriptionText(result), '처방전 전체를')} className="rounded-lg bg-blue-700 px-4 py-2 font-bold text-white hover:bg-blue-800">
                전체 복사
              </button>
              <button type="button" onClick={() => copy(landlordMessage(result), '요청 메시지를')} className="rounded-lg border-2 border-blue-700 px-4 py-2 font-bold text-blue-800 hover:bg-blue-50">
                요청 메시지로 복사
              </button>
            </div>
          )}
        </div>
        {result.prescriptions.length ? (
          <ol className="mt-3 space-y-3">
            {result.prescriptions.map((p, i) => (
              <li key={p.id} className="rounded-lg border border-slate-300 bg-slate-50 p-3">
                <p className="text-sm font-semibold text-slate-700">{i + 1}. {p.title} 대비</p>
                <p className="mt-1 text-slate-900">{p.clause}</p>
                <button type="button" onClick={() => copy(p.clause, `${i + 1}번 특약을`)} className="print:hidden mt-2 rounded-md border border-blue-700 px-3 py-1 text-sm font-semibold text-blue-800 hover:bg-blue-50">
                  이 문구 복사
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-slate-700">추가로 요청할 특약이 없어요. 그래도 잔금 전 등기부등본을 다시 떼어 권리 변동을 확인하세요.</p>
        )}
        <p aria-live="polite" className="mt-3 min-h-6 text-sm font-medium text-blue-900">{copied}</p>
        <div className="mt-2 flex flex-wrap gap-2 print:hidden">
          <button type="button" onClick={() => downloadFile('safelease-checklist.md', buildReport(result, 'md'), 'text/markdown')} className="rounded-lg border border-slate-500 px-4 py-2 font-semibold text-slate-800 hover:bg-slate-100">
            ⬇️ 체크리스트 Markdown
          </button>
          <button type="button" onClick={() => downloadFile('safelease-checklist.txt', buildReport(result, 'txt'), 'text/plain')} className="rounded-lg border border-slate-500 px-4 py-2 font-semibold text-slate-800 hover:bg-slate-100">
            ⬇️ 체크리스트 텍스트
          </button>
          <button type="button" onClick={() => window.print()} className="rounded-lg border border-slate-500 px-4 py-2 font-semibold text-slate-800 hover:bg-slate-100">
            🖨️ 인쇄·PDF 저장
          </button>
        </div>
      </div>

      <fieldset className="rounded-2xl border border-slate-300 bg-white p-4 sm:p-6">
        <legend className="px-1 text-lg font-bold">🗂️ 계약 전 필수 확인 서류</legend>
        <ul className="mt-1 space-y-2">
          {DOC_CHECKLIST.map((d, i) => (
            <li key={d}>
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" id={`doc-${i}`} className="mt-1 size-5 shrink-0 accent-blue-700" />
                <span className="text-slate-900">{d}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
    </section>
  )
}
