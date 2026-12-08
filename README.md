# Developer Tools

개발자를 위한 다양한 유틸리티 도구 모음 웹 애플리케이션입니다.

## 기술 스택

- **Framework**: Next.js 16 with App Router
- **UI**: React 19.3, Tailwind CSS v4, shadcn/ui
- **Language**: TypeScript
- **Build Tool**: Turbopack
- **Styling**: Dark/Light 모드 지원
- **Realtime**: Liveblocks (Planning Poker), Supabase (Buzzer: Postgres RPC + Realtime Broadcast + 익명 로그인)

## 시작하기

### 설치

```bash
npm install
```

### 개발 서버 실행

```bash
npm run dev
```

개발 서버는 [http://localhost:3001](http://localhost:3001)에서 실행됩니다.

### 환경 변수

`.env.local`에 설정합니다.

```bash
# Planning Poker (Liveblocks)
NEXT_PUBLIC_LIVEBLOCKS_PUBLIC_KEY=pk_...

# Buzzer (Supabase)
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
# 마이그레이션 적용(npm run db:push)에만 사용
SUPABASE_DB_PASSWORD=...
```

### Supabase 설정 (Buzzer)

1. Supabase 프로젝트를 만들고 CLI로 연결합니다.
   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   ```
2. 마이그레이션(`supabase/migrations/`)을 원격 DB에 적용합니다.
   ```bash
   npm run db:push -- --yes
   ```
3. 대시보드 **Authentication → Sign In / Providers** 에서 **Anonymous sign-ins** 를 켭니다.
4. **Authentication → Rate Limits** 에서 익명 로그인 한도를 시간당 500 으로 올립니다. (한 행사장 와이파이처럼 같은 IP에서 많은 사람이 들어오는 경우 대비)
5. **Realtime → Settings** 에서 **Allow public access** 를 끕니다. 부저는 비공개 채널(`room:<CODE>`)만 쓰므로, 공개 채널로 같은 토픽에 들어오는 경로를 막아 둡니다.

### 테스트

```bash
npm test          # 전체 (tests/buzzer 는 원격 Supabase 에 실제 데이터를 만든다)
npm run test:unit # lib/ 단위 테스트만 (네트워크 없음)
```

### 프로덕션 빌드

```bash
npm run build
npm start
```

## 주요 기능

### ⏰ Time Tools

#### Timer
- 카운트다운 타이머
- 알림 기능 (브라우저 Notification API)
- 프리셋 시간 설정 (1분, 3분, 5분, 10분, 15분, 30분, 1시간)
- 시각적 피드백 (완료 시 애니메이션)
- 일시정지/재개 기능

#### Time Converter
- 다양한 시간 형식 간 변환
- 타임존 지원 (date-fns-tz)
- Unix Timestamp, ISO 8601 등 지원
- 실시간 변환

#### Cron
- Cron 표현식 생성기
- 빠른 설정 프리셋 (매분, 매시간, 매일 자정, 평일 오전 9시 등)
- 분/시/일/월/요일 상세 설정

### 📝 JSON Tools

#### JSON Formatter
- JSON 유효성 검증
- 자동 포맷팅 및 들여쓰기
- 에러 감지 및 표시
- 복사 기능
- 한국어 인터페이스

#### JSON Converter
- XML, CSV, YAML, Java `toString()` 출력을 JSON으로 변환

### 🔤 String Tools

#### Case
- camelCase, PascalCase, kebab-case, snake_case, flatcase 등 케이스 변환

#### Newline
- 텍스트 줄바꿈 처리
- 다양한 줄바꿈 옵션

#### Regex
- 정규표현식 테스트 도구
- 실시간 매칭 결과 표시
- 패턴 검증

#### Manipulator
- 문자열 구분자로 분할
- 각 부분에 접두사/접미사 추가
- 다양한 구분자 지원:
  - 줄바꿈
  - 쉼표 (,)
  - 마침표 (.)
  - 공백
  - 대시 (-)
  - 밑줄 (_)
  - 콜론 (:)
- SQL IN 절, 배열 리터럴 생성에 유용

#### Extractor
- 문자열에서 특정 패턴 추출
- 이메일, URL, 숫자 등 추출
- 커스텀 패턴 지원

#### Set Operations
- 두 텍스트 집합 간 연산
- **합집합 (A ∪ B)**: 두 집합의 모든 요소
- **교집합 (A ∩ B)**: 공통 요소
- **차집합 (A - B)**: A에만 있는 요소
- **차집합 (B - A)**: B에만 있는 요소
- 지원 구분자:
  - 쉼표 (,) - 기본값
  - 띄어쓰기
  - 줄바꿈
  - 세미콜론 (;)
  - 콜론 (:)
  - 대시 (-)
  - 파이프 (|)
- 중복 자동 제거 및 정렬
- 각 결과 개별 복사 기능

#### Unique
- 구분자 기준 중복 제거
- 요소별 등장 횟수 카운트 (진행 막대 시각화)
- 통계 카드 표시

### 🎲 Random Tools

#### Roulette
- 커스텀 룰렛 생성
- 항목 추가/삭제
- 랜덤 선택 애니메이션
- 결과 히스토리

#### Lotto
- 로또 번호 생성기
- 1~45 범위에서 6개 번호 자동 추첨
- 여러 세트 한번에 생성
- 번호 정렬 옵션

### 💻 Computer Tools

#### Sort
- 문자열/숫자/길이 기준 정렬, 오름차순/내림차순
- 입력/출력 구분자 지정

#### Encoding
- Base64, URL, Hex 인코딩/디코딩

#### Base Converter
- 2진법, 8진법, 10진법, 16진법 상호 변환
- 변환 과정 표시

#### CIDR
- CIDR 표기법 기반 서브넷 계산
- 네트워크/브로드캐스트 주소, 서브넷·와일드카드 마스크, 호스트 범위, 사용 가능한 IP 개수
- 자주 쓰는 프리픽스 빠른 선택

### 👥 Collaboration Tools

#### Planning Poker
- Liveblocks 기반 실시간 플래닝 포커 방 (방 코드/URL로 참여)
- 카드 선택 후 동시 공개, 평균값 계산
- 미투표 참여자 재촉(Nudge), 전원 일치 시 축하 효과

#### Buzzer
- 퀴즈·이벤트용 실시간 온라인 부저. 누른 순서는 **서버 시각**으로 판정합니다.
- 화면 세 가지
  - **진행자** (`/collaboration/buzzer/<CODE>/host`): 부저 열기·마감·다음 라운드, 정답/오답 판정, 점수 ±, 패널티 해제, 내보내기, 설정, 참여 QR과 링크
  - **참여자** (`/collaboration/buzzer/<CODE>`): 휴대폰용 큰 버튼, 내 순위·차례·패널티 카운트다운
  - **전광판** (`/collaboration/buzzer/<CODE>/display`): 큰 화면용. 대기 중엔 참여 QR, 라운드 중엔 순서와 정답자, 점수 상위 10명
- 설정: 1등만/전체 순서 표시, 참여자에게 결과 보내기, 점수 기록, 오답 시 다음 사람에게 차례, 오답 패널티(5~300초, 라운드를 넘어 유지), 최대 인원
- 진행자 링크(`?key=`)를 연 기기가 진행자가 됩니다. 다른 기기로 옮기면 이전 기기는 권한을 잃습니다.

##### 행사 전 체크리스트
- Supabase 무료 플랜은 **7일 동안 활동이 없으면 프로젝트가 일시정지**됩니다. 행사 전날과 당일 아침에 방을 하나 만들어 부저가 동작하는지 확인하세요.
- 방 인원 상한은 기본 50명입니다(무료 플랜 동시 접속 200, 초당 메시지 100 기준). 예상 인원이 넘으면 아래처럼 상한을 올리되 **Pro 플랜이 필요**합니다.
  ```sql
  update app_config set value = '100' where key = 'max_participants_per_room';
  ```
- 부하 확인: 진행자 화면에서 방을 만든 뒤 아래를 실행하고 "부저 열기"를 누르면 N명이 동시에 누릅니다.
  ```bash
  node --env-file=.env.local scripts/buzzer-load.mjs --code <CODE> --n 40
  ```

## 프로젝트 구조

```
tool/
├── app/                      # Next.js App Router
│   ├── page.tsx             # 대시보드
│   ├── time/                # 시간 관련 도구
│   │   ├── timer/
│   │   ├── converter/
│   │   └── cron/
│   ├── json/                # JSON 도구
│   │   ├── formatter/
│   │   └── converter/
│   ├── string/              # 문자열 도구
│   │   ├── case/
│   │   ├── newline/
│   │   ├── regex/
│   │   ├── manipulator/
│   │   ├── extractor/
│   │   ├── unique/
│   │   └── set-operations/
│   ├── random/              # 랜덤 도구
│   │   ├── roulette/
│   │   └── lotto/
│   ├── computer/            # 컴퓨터 도구
│   │   ├── sort/
│   │   ├── encoding/
│   │   ├── base-converter/
│   │   └── cidr/
│   └── collaboration/       # 협업 도구
│       ├── planning-poker/
│       └── buzzer/          # 로비, [code]/(참여자), [code]/host, [code]/display
├── components/              # React 컴포넌트
│   ├── ui/                 # shadcn/ui 컴포넌트
│   ├── app-sidebar.tsx     # 사이드바 네비게이션
│   ├── header.tsx          # 헤더 (breadcrumb, 테마 토글)
│   └── search-dialog.tsx   # 도구 검색 (Ctrl/⌘+K)
├── lib/                    # 유틸리티 함수
│   ├── utils.ts           # cn() 함수 등
│   ├── supabase/          # Supabase 클라이언트(역할별 익명 세션)
│   └── buzzer/            # 부저 타입, RPC 래퍼, 훅, 순수 로직
├── supabase/migrations/    # 부저 스키마·RPC·Realtime 권한 (SQL)
├── tests/buzzer/           # 원격 Supabase 대상 통합 테스트
├── scripts/                # db-push, 부저 부하 확인
└── liveblocks.config.ts    # Liveblocks 클라이언트/타입 설정
```

## UI/UX 특징

- **반응형 디자인**: 모바일, 태블릿, 데스크톱 최적화
- **다크 모드**: next-themes를 통한 테마 전환
- **접근성**: Radix UI 프리미티브 사용
- **애니메이션**: 부드러운 전환 효과
- **복사 기능**: 클립보드 API 지원
- **실시간 처리**: 입력 시 즉시 결과 표시
- **디바운싱**: 성능 최적화 (300ms)

## 개발 가이드

### 새로운 도구 추가하기

1. `app/` 디렉토리 내 카테고리 폴더에 새 경로 생성
2. `page.tsx` 파일 작성
3. `components/app-sidebar.tsx`에 메뉴 항목 추가
4. `app/page.tsx` 대시보드와 `components/search-dialog.tsx` 도구 검색에 항목 추가

### 린트

```bash
npm run lint
```

### shadcn/ui 컴포넌트 추가

```bash
npx shadcn@latest add [컴포넌트명]
```

### 스타일 가이드

- Tailwind CSS v4 사용
- `lib/utils.ts`의 `cn()` 함수로 조건부 스타일링
- "new-york" 스타일 일관성 유지
- 디자인 토큰은 `app/globals.css`에 정의

## 라이선스

MIT

## 기여

이슈 및 풀 리퀘스트를 환영합니다.
