# 안심계약 체크 (SafeLease) — 자취·전월세 계약 함정 판독기

자취·전월세 계약서의 독소 특약과 깡통전세 위험을 3단(위험·주의·안전)으로 판독하고,
집주인·공인중개사에게 그대로 보낼 수 있는 **안전 특약 처방전**을 만들어 주는 무료 웹 도구입니다.

**라이브 주소**: https://safe-lease-check.pages.dev — 로그인·결제·API 키 없이 누구나 즉시 체험할 수 있습니다. (Cloudflare Pages · Workers AI `[ai]` 바인딩 연결, 2026-12-20 확인)

- **로그인·결제·API 키 입력 없이** 누구나 즉시 체험할 수 있습니다.
- **법률 자문이 아닌 사전 점검 참고 도구**입니다. (화면에 면책 안내 표시)

## 핵심 기능

1. **즉시 체험 샘플 3종** — 버튼 1클릭으로 10초 내 진단 결과 체험
   - ① 독소 특약이 숨어 있는 원룸 월세 계약서
   - ② 근저당 과다·깡통전세 위험 전세 건
   - ③ 보호 특약을 갖춘 표준 계약서
2. **직접 입력 / PDF·텍스트 진단** — 특약 문구, 보증금/시세/근저당 수치, 등기부등본·계약서 텍스트/PDF(`pdfjs-dist`)를 넣으면 즉시 분석
3. **3단 위험 판정 & 근거 안내** — 위험(빨강) / 주의(노랑) / 안전(초록) 항목별 분류 + 근거
   - 예: 임차인의 원상복구 의무 포괄 부과, 보증금 반환 지연 이자 면제,
     선순위 채권 + 보증금 합계가 시세 70% 초과(깡통전세 위험),
     전입신고·확정일자 익일 효력 공백 방어 특약 누락
4. **복사 가능한 안전 특약 처방전** — 맞춤 안전 특약 문구 원클릭 복사 + 체크리스트 내보내기
5. **면책 안내** — 법률 자문이 아닌 사전 점검 참고 도구임을 명시

## 기술 스택

- Vite + React + TypeScript + Tailwind CSS
- Cloudflare Pages + Pages Functions
  - `[ai] binding = "AI"` Workers AI 실호출
  - 한도 초과·오류 시 규칙 엔진 자동 폴백 (로그인·결제·API 키 없이 동작)
- PDF 텍스트 추출: `pdfjs-dist`
- 테스트: Vitest

## 실행 방법

```bash
npm install
```

```bash
npm run dev
```

- `npm run dev`는 Vite만 띄웁니다. `/api/analyze`가 없으므로 **브라우저 안의 규칙 엔진으로 자동 폴백**해 바로 체험할 수 있습니다.
- Pages Function + Workers AI까지 로컬에서 돌리려면 Cloudflare 로그인 후 실행하세요. Workers AI 바인딩은 로컬에서도 원격(내 계정)으로 호출되며, 사용량이 계정 한도에 포함됩니다.

```bash
npx wrangler login
```

```bash
npm run pages:dev
```

| 명령 | 설명 |
| --- | --- |
| `npm test` | Vitest (규칙 엔진·금액 파싱·샘플 3종·AI 폴백·Pages Function·클라이언트 폴백) |
| `npm run typecheck` | TypeScript 타입 검사 |
| `npm run build` | 타입 검사 + `dist/` 빌드 (pdf.js 한글 CMap을 `public/pdfjs/cmaps`로 복사) |

## 동작 구조

```
브라우저 ──POST /api/analyze──▶ Pages Function (functions/api/analyze.ts)
   │                                ├─ 규칙 엔진 (src/lib/engine.ts) — 항상 실행
   │                                └─ Workers AI (env.AI, @cf/meta/llama-3.3-70b-instruct-fp8-fast, JSON 모드)
   │                                     · 규칙 엔진이 놓친 특약·요약만 추가
   │                                     · 원문에 없는 인용은 버림(환각 방지)
   │                                     · 바인딩 없음 / 한도 초과(4006·429) / 오류 / 20초 초과 → 규칙 결과만 반환
   └─ 서버 미연결·오류·23초 초과 → 브라우저에서 같은 규칙 엔진으로 분석
```

- 규칙 엔진 판정 예: 원상복구 포괄 부과, 보증금 반환 지연 이자 면제, 새 임차인 입주 조건부 반환, 임대인 일방 해지,
  계약갱신요구권 포기, 전입신고 금지, 신탁·압류·경매 등기, 위반건축물, 5% 초과 인상, 수리비 일괄 전가,
  장기수선충당금 전가, 금액 없는 보증금 공제,
  (선순위 채권 + 보증금) ÷ 시세 > 70%(위험) / 60~70%(주의),
  보호 특약 누락(익일 효력 공백, 반환보증 협조, 대출 불가 시 무효, 세금 체납 확인, 근저당 말소,
  다가구 선순위 임대차 정보, 대리 계약 위임장).
- 결과 화면: 종합 판정(계약 보류 권장 / 보완 후 진행 / 금액만 확인함 / 찾은 위험 없음), 계약서 원문 하이라이트,
  안전 특약 처방전(문구별·전체 복사, 집주인 요청 메시지로 복사), 체크리스트 Markdown/텍스트 다운로드,
  인쇄·PDF 저장, 계약 전 필수 확인 서류 체크리스트.
- 보안: `public/_headers`로 CSP·X-Frame-Options 등 적용, `/api/analyze` 요청 크기 제한(413).
  입력 내용은 저장하지 않습니다.
- 보증금·시세·근저당을 비워 두면 본문에서 `보증금`, `시세`, `채권최고액` 금액(예: `2억 5,000만원`, `금 이억오천만원정`, `180,000,000원`)을 찾아 계산합니다.
- PDF는 브라우저에서 `pdfjs-dist`로 텍스트만 추출하며 파일은 서버로 올라가지 않습니다. 스캔 이미지 PDF는 텍스트가 없어 직접 붙여넣어야 합니다.

## 배포 (Cloudflare Pages)

`wrangler.toml`에 설정이 들어 있습니다.

```toml
name = "safe-lease-check"
pages_build_output_dir = "dist"
compatibility_date = "2026-12-01"

[ai]
binding = "AI"
```

**CLI로 배포**

```bash
npx wrangler login
```

```bash
npx wrangler pages project create safe-lease-check --production-branch main
```

```bash
npm run pages:deploy
```

**Git 연동으로 배포** (Cloudflare 대시보드 → Workers & Pages → Create → Pages → Git 연결)

- Build command: `npm run build`
- Build output directory: `dist`
- 저장소 루트의 `wrangler.toml`이 `[ai] binding = "AI"`를 적용합니다. 대시보드에서 직접 설정하려면
  Settings → Bindings → Add → Workers AI, 변수 이름 `AI`로 추가한 뒤 재배포하세요.

바인딩이 없거나 Workers AI 무료 한도를 넘어도 앱은 규칙 엔진으로 계속 동작합니다(화면에 분석 방식과 폴백 사유 표시).

- 현재 배포: https://safe-lease-check.pages.dev (프로젝트 `safe-lease-check`, production 브랜치 `main`)
- 2026-12-20 라이브 확인: 샘플 3종 모두 `POST /api/analyze` → `mode: "ai"` (Workers AI + 규칙 엔진), 폴백 없음.

## 개발 문서

작업 스펙과 규칙은 `docs/SPEC.md`를 참고하세요.
