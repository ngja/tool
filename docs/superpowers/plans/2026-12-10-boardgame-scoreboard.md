# Board Game 범용 점수판 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 플레이어(열) × 항목(행) 점수판, 합계·순위, 합계 가리기/공개, localStorage 저장.

**Architecture:** 순수 상태 로직은 `lib/boardgame/scoreboard.ts`(불변 업데이트 함수 + 합산/순위), UI 는 `app/boardgame/scoreboard/page.tsx` 클라이언트 컴포넌트. 사이드바·대시보드·검색에 "Board Game" 카테고리 등록.

**Tech Stack:** Next.js 16, React 19, shadcn/ui, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-boardgame-scoreboard-design.md`

## Global Constraints
- 사용자 문구는 한국어, shadcn/ui new-york 컴포넌트 사용
- 경로 `/boardgame/scoreboard`, 카테고리명 "Board Game"
- 플레이어/항목 최소 1개 유지

## Review Focus
- 입력 중인 값(`-`, `1.`, 빈칸)은 그대로 보이고 합계에서는 0 으로 취급
- 소수 합산 오차(0.1+0.2)가 표시되지 않아야 함
- 동점은 같은 순위(1,1,3), 낮은 점수 승리 규칙에서도 동일
- 손상되거나 옛 형식인 localStorage 값이면 기본 점수판으로 시작
- 서버 렌더와 첫 클라이언트 렌더가 같아야 함(결정적 기본 id)

---

### Task 1: 점수판 로직

**Files:** Create `lib/boardgame/scoreboard.ts`, Test `lib/boardgame/scoreboard.test.ts`

**Interfaces (Produces):**
- `type Scoreboard = { players: {id,name}[]; items: {id,name}[]; scores: Record<itemId, Record<playerId, string>>; winRule: "high"|"low"; hideMode: boolean; revealed: boolean; seq: number }`
- `createBoard()`, `addPlayer/removePlayer/renamePlayer`, `addItem/removeItem/renameItem`, `setScore(b, itemId, playerId, raw)`, `clearScores(b)`, `setHideMode(b, on)`, `setRevealed(b, on)`, `setWinRule(b, rule)`
- `parseScore(raw): number | null`, `computeTotals(b): Record<string, number>`, `computeRanks(b, totals): Record<string, number>`, `countFilled(b): {filled, total}`, `loadBoard(raw: string | null): Scoreboard`

- [ ] 테스트 작성(기본 2명·3항목, 추가/삭제/최소 1개, 파싱, 합산·소수 오차, 동점 순위 high/low, 삭제 시 점수 정리, clearScores, hideMode 켜면 revealed=false, loadBoard 손상 입력) → 실패 확인
- [ ] 구현 → `npx vitest run lib/boardgame` 통과
- [ ] 커밋

### Task 2: 페이지와 등록

**Files:** Create `app/boardgame/scoreboard/page.tsx`; Modify `components/app-sidebar.tsx`, `app/page.tsx`, `components/search-dialog.tsx`, `CLAUDE.md`

- [ ] 표(가로 스크롤), 플레이어/항목 이름 입력·삭제·추가, 숫자 칸(`inputMode="decimal"`), 합계 행 + 순위 뱃지
- [ ] 설정: 승리 기준, 합계 가리기 스위치, 입력 진행률, 결과 공개/다시 가리기(공개 시 confetti), 점수 초기화·전체 초기화(Dialog 확인)
- [ ] 마운트 후 localStorage 로드, 이후 변경 시 저장
- [ ] 사이드바/대시보드/검색 등록, CLAUDE.md 도구 목록 갱신
- [ ] `npm run lint`, `npx tsc --noEmit`, `npm run build` 확인 후 커밋
