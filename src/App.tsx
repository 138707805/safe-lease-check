import { useRef, useState } from 'react'
import { requestAnalysis } from './lib/api'
import { MAX_TEXT, validateInput } from './lib/engine'
import { extractPdfText } from './lib/pdf'
import { DISCLAIMER } from './lib/report'
import { SAMPLES } from './lib/samples'
import type { AnalyzeInput, AnalyzeResult, LeaseType } from './lib/types'
import Results from './components/Results'

interface Form {
  leaseType: LeaseType
  text: string
  deposit: string
  marketPrice: string
  seniorDebt: string
}

const EMPTY: Form = { leaseType: 'jeonse', text: '', deposit: '', marketPrice: '', seniorDebt: '' }
const toForm = (i: AnalyzeInput): Form => ({
  leaseType: i.leaseType,
  text: i.text,
  deposit: i.deposit?.toString() ?? '',
  marketPrice: i.marketPrice?.toString() ?? '',
  seniorDebt: i.seniorDebt?.toString() ?? '',
})

const inputCls =
  'mt-1 w-full rounded-lg border border-slate-400 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-500 focus:border-blue-700'

export default function App() {
  const [form, setForm] = useState<Form>(EMPTY)
  const [result, setResult] = useState<{ data: AnalyzeResult; text: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [sampleId, setSampleId] = useState<string | null>(null)
  const resultsRef = useRef<HTMLHeadingElement>(null)

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))

  async function run(f: Form) {
    const input = validateInput(f)
    if (typeof input === 'string') return setMessage(input)
    if (!input.text.trim() && input.deposit === undefined && input.marketPrice === undefined)
      return setMessage('특약 문구·계약서 텍스트를 넣거나 보증금·시세를 입력해 주세요.')
    setMessage('')
    setLoading(true)
    try {
      setResult({ data: await requestAnalysis(input), text: input.text })
      requestAnimationFrame(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        resultsRef.current?.focus({ preventScroll: true })
      })
    } finally {
      setLoading(false)
    }
  }

  function runSample(id: string) {
    const s = SAMPLES.find((x) => x.id === id)!
    const f = toForm(s.input)
    setSampleId(id)
    setForm(f)
    void run(f)
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > 15 * 1024 * 1024) return setMessage('15MB 이하 파일만 올릴 수 있어요.')
    setMessage(`'${file.name}' 읽는 중…`)
    try {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
      const text = isPdf ? await extractPdfText(file) : await file.text()
      if (!text.trim()) return setMessage('텍스트를 찾지 못했어요. 스캔 이미지 PDF일 수 있으니 내용을 직접 붙여넣어 주세요.')
      setForm((f) => ({ ...f, text: ((f.text ? f.text + '\n\n' : '') + text).slice(0, MAX_TEXT) }))
      setSampleId(null)
      setMessage(`'${file.name}'에서 ${text.length.toLocaleString()}자를 불러왔어요. '진단하기'를 눌러 주세요.`)
    } catch {
      setMessage('파일을 읽지 못했어요. 암호가 걸린 PDF인지 확인하거나 텍스트를 직접 붙여넣어 주세요.')
    }
  }

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:bg-white focus:p-2">
        본문으로 건너뛰기
      </a>
      <header className="bg-blue-800 text-white">
        <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8">
          <p className="text-sm font-semibold tracking-wide text-blue-100">SafeLease</p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl">🏠 안심계약 체크</h1>
          <p className="mt-2 text-blue-50">자취·전월세 계약 함정 판독기 — 독소 특약과 깡통전세 위험을 3단으로 판독하고 안전 특약 처방전을 만들어 드려요.</p>
          <p className="mt-1 text-sm text-blue-100">로그인·결제·API 키 없이 바로 써 보세요.</p>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-5xl space-y-8 px-4 py-6">
        <div role="note" className="rounded-xl border-2 border-amber-500 bg-amber-50 p-4 text-amber-950">
          <strong className="font-bold">⚖️ 면책 안내 · </strong>
          {DISCLAIMER}
        </div>

        <section aria-labelledby="samples-h" className="print:hidden">
          <h2 id="samples-h" className="text-xl font-bold">1클릭 샘플 체험</h2>
          <p className="mt-1 text-slate-700">버튼을 누르면 샘플 계약서를 바로 진단해요.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {SAMPLES.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => runSample(s.id)}
                disabled={loading}
                aria-pressed={sampleId === s.id}
                className="rounded-xl border-2 border-slate-300 bg-white p-4 text-left shadow-sm hover:border-blue-700 disabled:opacity-60 aria-pressed:border-blue-700 aria-pressed:bg-blue-50"
              >
                <span className="text-2xl" aria-hidden="true">{s.emoji}</span>
                <span className="mt-1 block font-bold">{s.title}</span>
                <span className="mt-1 block text-sm text-slate-700">{s.desc}</span>
              </button>
            ))}
          </div>
        </section>

        <section aria-labelledby="form-h" className="print:hidden rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-6">
          <h2 id="form-h" className="text-xl font-bold">직접 진단하기</h2>
          <form
            className="mt-4 space-y-5"
            onSubmit={(e) => {
              e.preventDefault()
              setSampleId(null)
              void run(form)
            }}
          >
            <fieldset>
              <legend className="font-semibold">계약 유형</legend>
              <div className="mt-2 flex gap-3">
                {(['jeonse', 'monthly'] as const).map((t) => (
                  <label key={t} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-400 px-4 py-2 has-checked:border-blue-700 has-checked:bg-blue-50">
                    <input type="radio" name="leaseType" value={t} checked={form.leaseType === t} onChange={() => set('leaseType', t)} className="size-4 accent-blue-700" />
                    {t === 'jeonse' ? '전세' : '월세(반전세)'}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-3">
              {(
                [
                  ['deposit', '보증금', '예: 25000 (= 2억 5천만원)'],
                  ['marketPrice', '집 시세(매매가)', '예: 35000'],
                  ['seniorDebt', '선순위 채권 합계', '채권최고액 + 다가구 선순위 보증금'],
                ] as const
              ).map(([k, label, hint]) => (
                <div key={k}>
                  <label htmlFor={k} className="font-semibold">
                    {label} <span className="font-normal text-slate-600">(만원)</span>
                  </label>
                  <input id={k} type="number" inputMode="numeric" min={0} step="any" value={form[k]} onChange={(e) => set(k, e.target.value)} placeholder={hint} className={inputCls} aria-describedby="num-help" />
                </div>
              ))}
              <p id="num-help" className="text-sm text-slate-600 sm:col-span-3">
                비워 두면 계약서·등기부 텍스트에서 '보증금', '시세', '채권최고액' 금액을 찾아 계산해요.
              </p>
            </div>

            <div>
              <label htmlFor="text" className="font-semibold">특약 문구 / 계약서·등기부등본 텍스트</label>
              <textarea
                id="text"
                rows={9}
                maxLength={MAX_TEXT}
                value={form.text}
                onChange={(e) => set('text', e.target.value)}
                placeholder={'예) 임차인은 퇴거 시 실내 일체를 원상복구한다.\n보증금은 새로운 임차인이 입주한 후 반환한다.'}
                className={inputCls + ' font-mono text-sm'}
                aria-describedby="text-count"
              />
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
                <span id="text-count">{form.text.length.toLocaleString()} / {MAX_TEXT.toLocaleString()}자</span>
                <label className="cursor-pointer rounded-lg border border-slate-400 bg-slate-50 px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-100 focus-within:outline-3 focus-within:outline-blue-700">
                  📄 PDF·텍스트 파일 불러오기
                  <input type="file" accept=".pdf,.txt,application/pdf,text/plain" onChange={onFile} className="sr-only" />
                </label>
              </div>
            </div>

            <p aria-live="polite" className="min-h-6 text-sm font-medium text-blue-900">{message}</p>

            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={loading} className="rounded-lg bg-blue-700 px-6 py-3 font-bold text-white hover:bg-blue-800 disabled:opacity-60">
                {loading ? '진단 중…' : '진단하기'}
              </button>
              <button type="button" onClick={() => { setForm(EMPTY); setResult(null); setSampleId(null); setMessage('') }} className="rounded-lg border border-slate-400 px-6 py-3 font-semibold text-slate-800 hover:bg-slate-100">
                초기화
              </button>
            </div>
          </form>
        </section>

        <div aria-live="polite" aria-busy={loading}>
          {loading && <p className="text-center font-semibold text-slate-700">🔎 계약서를 판독하고 있어요… AI 분석은 20초 정도 걸릴 수 있어요.</p>}
          {result && !loading && <Results result={result.data} text={result.text} headingRef={resultsRef} />}
        </div>
      </main>

      <footer className="mt-8 border-t border-slate-300 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-6 text-sm text-slate-700">
          <p>{DISCLAIMER}</p>
          <p className="mt-2">입력한 내용은 저장하지 않으며, 분석에만 사용됩니다.</p>
        </div>
      </footer>
    </div>
  )
}
