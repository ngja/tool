# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a Next.js 16 application using React 19.3 and TypeScript, using Turbopack (Next 16 default) for enhanced development performance. The project is a developer utility app that provides various tools including JSON formatting, time conversion, and timer functionality. The UI is built with Tailwind CSS v4 and shadcn/ui components.

## Development Commands

- `npm run dev` - Start development server with Turbopack optimization (runs on port 3001)
- `npm run build` - Build production bundle with Turbopack
- `npm start` - Start production server
- `npm test` - Run all Vitest tests. **`tests/buzzer/` and `tests/party/` run against the remote Supabase project and create real data** (anonymous users, rooms); party tests must create rooms with `createPartyRoom` (`tests/party/helpers.ts`), which closes them when the file finishes so they don't show up in the public open-room list
- `npm run test:unit` - Unit tests under `lib/` only (no network)
- `npm run db:push -- --yes` - Apply `supabase/migrations/` to the linked remote Supabase project (wraps `supabase db push --remote`, reads `SUPABASE_DB_PASSWORD` from `.env.local`)
- `npm run lint` - Run ESLint (flat config in `eslint.config.mjs`, `eslint-config-next`). Legacy issues are downgraded to warnings; new code should not add errors

## Architecture

### Project Structure
- **App Router**: Uses Next.js App Router with `app/` directory structure
- **Layout**: Root layout with Geist fonts, dark mode support, and sidebar navigation
- **Tool Pages**: Individual pages for each utility tool under `/time/`, `/json/`, `/string/`, `/random/`, `/computer/`, `/collaboration/`, `/boardgame/`, `/game/` routes
- **Components**: Modular UI components with shadcn/ui system
- **Utilities**: Central utility functions in `lib/utils.ts`
- **Dashboard**: Main landing page (`/`) with tool overview and quick navigation

### Application Features
The application provides developer utility tools across 8 main categories:

#### Time Tools
1. **Timer** (`/time/timer`): Countdown timer with notifications, preset times, and visual feedback
2. **Time Converter** (`/time/converter`): Multi-format time conversion with timezone support
3. **Cron** (`/time/cron`): Cron expression generator and validator

#### JSON Tools
4. **JSON Formatter** (`/json/formatter`): JSON validation, formatting, and error detection with Korean interface
5. **JSON Converter** (`/json/converter`): Convert JSON to various formats

#### String Tools
6. **Case** (`/string/case`): Convert text between different case styles (camelCase, snake_case, etc.)
7. **Newline** (`/string/newline`): Convert line endings and handle newline characters
8. **Regex** (`/string/regex`): Regular expression tester with real-time matching
9. **Manipulator** (`/string/manipulator`): String manipulation tools (trim, reverse, etc.)
10. **Extractor** (`/string/extractor`): Extract specific patterns from text
11. **Unique** (`/string/unique`): Remove duplicates, count occurrences, and display statistics with visual progress bars
12. **Set Operations** (`/string/set-operations`): Perform set operations (union, intersection, difference) on text sets

#### Random Tools
13. **Roulette** (`/random/roulette`): Random selection tool with customizable options
14. **Lotto** (`/random/lotto`): Generate random lottery numbers
15. **Marble Race** (`/random/marble`): Physics marble race draw on a `<canvas>`. Starts empty: the user adds participants, course sections (in order, duplicates allowed, each with its own seed so shuffling only reorders), finish-chute obstacles, and the shape of the last stretch before the finish line (`ChuteKind`: straight/taper/zigzag/fork). Map generator, engine and camera are pure modules in `lib/marble/` (unit-tested); winner is the first or last marble through the narrow finish chute, with a slow-motion close-up just before it. After a race, closing the result returns to setup (no auto-restart). Board themes live in `lib/marble/themes.ts`; "크게 보기" turns the same board wrapper into a full-screen view (the canvas is never remounted; its resolution follows its on-screen size)

#### Computer Tools
16. **Sort** (`/computer/sort`): Sort algorithms visualizer and tool
17. **Encoding** (`/computer/encoding`): Encode/decode text in various formats (Base64, URL, etc.)
18. **Base Converter** (`/computer/base-converter`): Convert numbers between different bases (binary, decimal, hex, etc.)
19. **CIDR** (`/computer/cidr`): CIDR notation calculator for network subnetting

#### Collaboration Tools
20. **Planning Poker** (`/collaboration/planning-poker`): Real-time planning poker rooms (`/collaboration/planning-poker/[roomId]`) built on Liveblocks
21. **Buzzer** (`/collaboration/buzzer`): Real-time quiz buzzer on Supabase. Participant `/collaboration/buzzer/[code]`, host `[code]/host`, big-screen display `[code]/display`. Ordering uses server time; all writes go through security-definer RPCs (tables have RLS with no policies); participants get state signals over a private Realtime Broadcast channel `room:{CODE}` and read their own view via `get_my_view`; host/display poll `get_room_view` with a version shortcut

#### Board Game Tools
22. **Scoreboard** (`/boardgame/scoreboard`): Generic board game score sheet. Columns are players, rows are scoring items (both addable/renamable/removable, min 1), bottom row shows per-player totals and ranks (ties share a rank; high or low score wins). "합계 가리기" hides totals until "결과 공개". State (raw cell strings, so partial input like `-` survives) and pure logic live in `lib/boardgame/scoreboard.ts` (unit-tested); saved to localStorage key `boardgame-scoreboard`, loaded after mount

#### Game Tools
23. **Cube Count** (`/game/cube-count`): 큐브 세기 party game (from 데블스플랜 시즌3). A new connected cube pile is generated per question and slowly rotates on a `<canvas>`; players type the total count. Difficulty 하/중/상/최상 is defined by the total-count range (plus board size / max height) in `DIFFICULTIES`; 최상 (`expert`, `symmetric: true`) builds a left-right (sometimes four-way) mirrored pile whose heights never increase moving away from the center, so the large count stays countable by layers/halves. Cubes never float (pile = per-cell heights), and the generator only accepts piles whose every column top is visible at some angle during a turn, so the count is always deducible. Generator/visibility logic in `lib/game/cube-count.ts` (unit-tested), renderer (orthographic, painter's order by cube-center depth) in `lib/game/cube-render.ts`. Local mode is the shared `LocalGame` (see below) plus a rotation-speed control; players/settings saved to localStorage key `game-cube-count`. Adapter: `app/game/cube-count/_components/adapter.tsx` (puzzle `{ heights }`; sent as heights, not a seed, because the visibility check uses floating-point trig)
24. **Rect Count** (`/game/rect-count`): 네모세기 party game (데블스플랜 시즌3 1화). A board of digits 1–9 and a target number; players count the axis-aligned sub-rectangles whose sum equals the target. Board layout varies per question (`generateBoard`, `RECT_LAYOUTS`): about 35% `box` = a rectangle with blank cells (value `0`, drawn like any other cell but without a number) laid out in a `RECT_SHAPES` pattern (none, L, T, plus, ring, U, Z, stairs, scatter); the rest are shaped boards whose outside is off-board (`null`, not drawn): geometric (pyramid with 1–2-row steps, diamond, hourglass, right-triangle stairs) or corridors (日/田 frame, H/工, thick 十, ㄹ snake, ladder, E comb), sometimes with 1–2 blanks. All layouts are randomly rotated/flipped, connected, ≤ 8×8, cell count within `minCells`–`maxCells`. Blanks count as 0 and may be inside a rectangle (extending over blanks keeps the sum, which creates overlapping answers); rectangles touching an off-board cell don't count (server `_rect_count` from migration `…0011` handles both). Digits are not random: each board is filled by a regular pattern (`RECT_PATTERNS`: row/column stripes, checker, diagonal repeat, 2-cell blocks, mirror, same-number background with a few accents, `steps` = +1 per row/column, `gradient` = +1 along a diagonal) using small values (max 4 / 5 / 6); repeating patterns get 0–3 rule-breaking cells (`noise`) so shifted copies differ. Difficulty 하/중/상 = plain board 3×4 / 4×5 / 5×6 (shape boxes 4 / 5 / 6) with answer ranges 3–5 / 4–8 / 6–12 (`RECT_DIFFICULTIES`); the generator only accepts targets whose answer rectangles mostly overlap each other (`minOverlap`, `overlapRatio`) and are not repeats of the same number combination (`compositionStats`: `minDistinct`, `minDistinctRatio`, `maxSameShare`), weighted toward higher overlap and more distinct shapes/combinations; if nothing passes it falls back to a puzzle that meets only the count/overlap conditions. Logic in `lib/game/rect-count.ts` (unit-tested); SVG board and per-rectangle solution thumbnails in `app/game/rect-count/_components/`. localStorage key `game-rect-count`
25. **Flag Memory** (`/game/flags`): 만국기 memory game (데블스플랜). Flags flash one at a time (1 s each, same order 3 times back to back, no pause between laps), then after a 3 s wait a larger grid appears that contains only N of the shown flags (N = picks); each player marks up to N flags; 1 point per correct flag. Difficulty 하/중/상 = 5 flags → 4×4 grid, 3 of them on the grid / 10 → 5×5, 5 (broadcast rules) / 12 → 6×6, 6 (`FLAG_DIFFICULTIES`). 3 regular rounds; lowest total is eliminated, ties play overtime rounds among the tied players (`nextStage`). Local mode (same screen): players pick in turn behind a hand-off screen, pick order rotates per round; no players = solo practice. Online rooms (`[code]/`, `[code]/host`, `[code]/display`, components in `app/game/flags/_components/`) use the party tables with game `flag` (migrations `…0012`, `…0013` = no lap gap, 3 s wait, grid holds exactly `picks_n` shown flags): the host opens a round with `party_open_flag_round` (shown + grid codes, overtime participants); everyone runs the same server-timed timeline (`flagTimeline`/`flagPhaseAt`: 5 s intro, laps, 3 s wait, then picking), phones get the shown flags only while memorizing and only if `show_puzzle`, and the grid only from `pick_at`; picks via `party_submit_picks`, score = correct picks, only regular rounds add to `score`; the host's client decides the next round/overtime from the room `history` with `nextStage`; 새 경기 (`party_reset_scores`) bumps `match_no`. Flags never repeat within a match (shown flags too; the online host remembers shown flags that weren't on the grid in localStorage `game-flags-host-shown`, since room history keeps only grids). Look-alike flags (`LOOKALIKE_GROUPS`) never appear in the same round by default (shown flags and grid together); the "헷갈리는 국기 넣기" option (local setting, or host toggle online, client-side only) instead picks `confusers` (2/3/4) groups and puts one shown flag plus a look-alike decoy from each, never an `IDENTICAL_PAIRS` pair (Indonesia/Monaco, Chad/Romania). Flag data: `lib/game/flags.ts` (197 = UN members + VA/PS/TW/XK, Korean names), images `public/flags/{code}.svg` (flag-icons 4x3, MIT, license in `public/flags/LICENSE`), preloaded before each round. Logic in `lib/game/flag-memory.ts` (unit-tested). localStorage key `game-flags`

26. **Memory Poker** (`/game/memory-poker`): 기억 포커 (데블스플랜). 16 of 52 cards are shown face up on a 4×4 board for 20 s, then flipped in place; 3 shared cards (from the other 36) are revealed and each player picks two face-down seats; the 2 picked cards + 3 shared make a Hold'em hand (standard ranks, wheel straight allowed, suits never compared so exact ties happen). Every round the highest hand scores 1 point, all tied players score; unlimited rounds, no difficulty. A round with a single player uses the practice rule (1 point only for matching the best possible hand from the 16). Local mode: players pick in turn behind a hand-off screen (order rotates per round), no players = solo practice; reveal shows each hand and the best possible two seats. Logic (deck, `evaluateHand` with `value = category·16⁵ + ranks in base 16`, `bestPicks`, `roundWinners`, `pokerPhaseAt`) in `lib/game/memory-poker.ts` (unit-tested); cards are drawn by `app/game/memory-poker/_components/playing-card.tsx` (no image assets). localStorage key `game-memory-poker`. Online rooms (`[code]/`, `[code]/host`, `[code]/display`) use the party tables with game `poker` (migration `…0014`): the host sends a generated `{board, shared}` via `party_open_poker_round`; timeline 5 s intro → 20 s memorize → `pick_at` (`pokerPhaseAt`, server-timed via `app/game/_party/round-clock.ts`); phones get the 16 cards only during the 20 s memorize window (not the 5 s intro; phones refetch when memorizing starts) and only if `show_puzzle`, the shared cards from `pick_at`; picks are two seat numbers as strings via `party_submit_picks`; `party_reveal` scores with SQL `_poker_hand_value` (same formula as the TS evaluator), single-participant rooms use the practice rule (`_poker_best_value`); the server tells poker rounds apart by the room's game, not the puzzle shape (migration `…0018`)

27. **Hidden Market** (`/game/hidden-market`): 숨은 규칙 거래소, an online-only stock trading game inspired by 데블스플랜 데드 어게인's <미스터리 거래소> (own title and company names; the show's rules are generalized, not copied). 8 stocks (`STOCK_COUNT`; the big board shows them in two rows of four, with rules, standings and last-round stats in large type below) start at 10,000원 (floor 100원, prices in 10원 steps, cap 10억), each player starts with 100,000원; rounds 8 / 12 / 16 × 60 / 90 / 120 / 180 s, chosen by the host, who does not play. Players trade whole shares at the current price, any amount within their cash/holdings, at most once every 2 s each (only successful trades count); buy/sell volumes count every traded share, so churning is allowed. Each stock has one hidden rule picked per room from 13 templates (`RuleKind`: breadth, follow, holdChange, pattern, secret, buyCompare, holdRange, sellPressure, priceBand, priceRank, chase, noSell, volume), grouped into families (`RULE_FAMILY`: move, volume, holdings, price, time, secret) with at most 2 per family in a room, and rules that watch another stock each watch a different one (a random derangement); at round end all new prices are computed at once from that round's data (`nextPrices`, `RoundInput`: previous move, buy/sell volume, total holdings, whether a stock will be secret-hidden next round). Rule texts are slot pieces (`ruleSource`) whose slots open in stages 0..4 (`assignStages`, `ruleTextsByStage`; unopened slots carry no text, only their word lengths, drawn as one box per letter so players can guess from the length; the next-to-open ones are amber). Early on almost every rule is blank: each rule's key slot (`core`: the direction, target stock or threshold the deduction is about) opens only at the final reveal (stage 4), template words (`word` slots: 오른, 매수량, …) are blank at stage 0 and open at stage 1 for a third of the rules that have them (rounded down), at stage 2 for another third and at stage 3 for the rest, a rule with two or more minor slots shows one of them from the start with probability `START_HINT_CHANCE` (0.1; about 1 rule in 20), the remaining minor slots never open at stage 1 and are spread over stages 2 / 3 / 4 as 1/8 / 1/8 / 3/4 (`MINOR_STAGES`), except that a rule with no template words and no starting hint opens one at stage 3; on average about 1% / 8% / 21% / 45% of blanks are open at round 1 and after the 1st / 2nd / 3rd reveal; sign-mirrored values (`link`) open together; stage rounds per round count in `REVEAL_ROUNDS` (12 → 3·6·9·10). Secret: once per player, used in round r it hides that stock's price/trades/holdings in rounds r+1 and r+2 (hidden in t = a secret on it in t−1 or t−2, so stacking extends it); during a hidden round asset amounts (also your own) are hidden and only ranks show; hidden history stays hidden until the game ends; not allowed in the last round. Final assets = cash + holdings × final price. Engine (generation, rules, staged text) in `lib/game/hidden-market.ts`, online helpers (`runSettlement`, `changeOf`, `cooldownLeft`) in `lib/game/hidden-market-online.ts` (both unit-tested); screens in `app/game/hidden-market/_components/` (`market-big-board.tsx` is shared by the display and the host's 크게 보기). Server (migration `…0019`, game id `stock`; `…0020` makes the stock count follow each game's company list instead of a fixed 7, so older 7-stock games stay valid; `…0021` adds `prev_rank` (rank at the previous settle, null until two settles) to standings, which the big board shows as ▲n / ▼n / -; `…0022` adds `stock_accounts.cost`, the per-stock purchase cost (buys add the paid amount, sells remove the sold share of it, i.e. average-price basis), returned by `stock_trade` and `stock_get_my_view` so the phone shows each holding's profit and return (`holdingReturn`) and average price): `stock_*` tables (game state with the host-only rule objects and the per-stage texts, prices per round, accounts, trades, per-round stats, asset snapshots); the host's browser generates the market (`stock_start`), and at each deadline (or "지금 넘기기") runs `stock_close_round` → `stock_get_settle_input` → `nextPrices` → `stock_settle_round` (duplicate settles of a round are ignored, so reopening the host page just continues); `stock_trade`/`stock_use_secret` return `{ok, reason}` and never bump `state_version` or broadcast; `stock_get_board_view` (display/participants, masked, version shortcut), `stock_get_host_view` (unmasked, polled every 2 s), `stock_get_my_view`. A trigger rejects new participants once the game has started (`game_started`). No local mode, no localStorage

28. **Ice Slide** (`/game/ice-slide`): 얼음판 대소동, an online-only Ricochet Robots style puzzle (own title, art and generated boards; game id `ice`). 16×16 SVG board (cell `y*16+x`, centre 2×2 blocked `[119,120,135,136]`, walls as 4 bits per cell 1 up / 2 right / 4 down / 8 left, directions 0 up / 1 right / 2 down / 3 left), 4 animals (0 red fox, 1 green frog, 2 blue penguin, 3 yellow chick; distinct silhouettes for colour-blind players) and 17 targets (4 colours × ★●▲◆ at corner-wall cells, plus one rainbow target that any animal can take); the host picks 8 / 12 / 17 targets and the position mode `carry` (default: next round starts where the last one ended; after a failed round at the end of the optimal solution) or `random`. A move slides one animal until a wall, the blocked centre or another animal stops it (non-moves are rejected and not counted; moving a non-target animal counts); the target animal (any, for rainbow) must stop on the target. Round: `thinking` (no deadline until the first bid) → `bidding` (first bid starts 60 s, a strictly lower bid resets to 60 s, bids 1–30 only go down, order by value then bid time, higher bids stay as fallbacks) → `demo` (3 s ready, then 60 s on the demonstrator's own phone, moves capped at the bid, one-step undo, success the moment the target animal stops on the target) → `result`. Failure (time out, 포기, host skip, kicking the demonstrator via a `party_participants.kicked` trigger) resets animals to the round start and moves to the next bidder; nobody left or no bids = result `none`, target discarded, positions = end of the optimal solution. Winners get the target; ranking by targets won; late joiners are allowed. Host's browser generates the board (`generateBoard`), plans each round (`planRound`/`nextRoundPlan`: never a target an animal already stands on or reaches in one move; if every unused target is already stood on, positions are re-randomized even in carry mode) and solves in a Web Worker (`lib/game/ice-slide.worker.ts` → `lib/game/ice-slide-solver.ts` BFS, depth cap 12 / 3M states, shown as "12번 넘게"; `use-solver.ts`); the server re-verifies the solution path on `ice_open_round`. Engine (slide, board generation, targets) in `lib/game/ice-slide.ts`, display helpers and `ICE_BASE_PATH` in `lib/game/ice-slide-online.ts` (unit-tested); screens in `app/game/ice-slide/_components/` (`ice-board.tsx` SVG board with slide animation and path replay, `animals.tsx`, `ice-big-board.tsx` shared by the display and the host's 크게 보기, which auto-replays the optimal path on result). Server (migrations `…0023` tables `ice_games`/`ice_rounds`/`ice_bids`, `ice_configure`, `ice_start`, `ice_open_round`, `ice_skip`, views; `…0024` `ice_bid`, `ice_tick`, `ice_close_bidding`, `ice_move`, `ice_undo`, `ice_give_up`, kick trigger): the server owns bidding order/timers, slide computation (no RPC accepts animal positions from clients except the host's round-start placement), undo, success and score; `ice_tick` may be called by any member (so a backgrounded host tab does not stall the game), `ice_close_bidding` is the host's "입찰 마감"; `ice_get_board_view` (display/participants, version shortcut) never contains the optimal solution, which only `ice_get_host_view` returns before the result; `ice_get_my_view` gives the caller's own bid. Duplicate `ice_open_round` calls for the same round number are ignored. No local mode, no localStorage

#### Shared party-game infrastructure
- Games of the form "show a puzzle → everyone answers a number → reveal → score" plug in via a `PartyGameAdapter` (`app/game/_party/adapter.ts`: difficulties, time limits, `generate`/`answerOf`/`serialize`/`parse`, `Board`, `Solution`). Shared screens in `app/game/_party/`: `LocalGame` (same-screen play: players, answers, timer, reveal, solution, 크게 보기, page QR, online card), `PartyHostPage`, `PartyParticipantPage`, `PartyDisplayPage`; each game's `[code]/`, `[code]/host`, `[code]/display` routes are thin wrappers passing its adapter
- Online rooms (Supabase, Buzzer-style: security-definer RPCs only, RLS with no policies, private Broadcast channel `party:{CODE}`) in migration `supabase/migrations/20261212000010_party_rooms.sql`: `party_*` tables with a `game` column (`cube` | `rect` | `flag` | `poker` | `stock` | `ice`; `stock` (migration `…0019`) keeps its own state in `stock_*` tables, see Hidden Market; `ice` (migrations `…0023`/`…0024`) keeps its own state in `ice_*` tables, see Ice Slide; `flag` added by migration `…0012` with flag rounds/picks, see Flag Memory; `poker` by `…0014`, see Memory Poker); the host generates the puzzle locally and sends it as jsonb, and the server validates it and computes the answer itself (`_party_answer` → `_cube_total` / `_rect_count`). Room setting `show_puzzle` decides whether participants' phones get the puzzle before reveal; the answer and others' answers are only returned after `party_reveal` (host any time, other members only after the server-time deadline). Client in `lib/game/party/` (`useRoomEvents` from `lib/buzzer/hooks.ts` takes a topic prefix). Host and display screens show a live submission panel (`app/game/_party/submission-board.tsx`, row logic in `lib/game/party/submission.ts`): submit order, seconds to the first submit (large) and, if the answer was changed, edit count and seconds to the last submit (small), plus a per-game result badge after reveal; `party_get_room_view` participants carry `first_ms`/`last_ms`/`edits`, measured on the server from `coalesce(pick_at, opened_at)` (migration `…0016`: `party_answers.first_submitted_at`/`edits` kept by a BEFORE UPDATE trigger; resubmitting the same answer changes nothing, reveal updates don't touch them). Each game page's online card lists the game's open rooms (`app/game/_party/room-lobby.tsx`, refreshed every 5 s, paused while the tab is hidden): `party_list_rooms(game)` returns rooms that are not closed, active in the last 2 hours (`last_active_at`, updated by `_party_bump`) and `listed` or the caller's own; anyone can join from the list, and the host's own rooms (from the browser's existing host session; the list is fetched without signing in, so viewing creates no anonymous user) can be opened as host or closed. The host screen has a "열린 방 목록에 공개" switch (`listed`, on for new rooms; rooms that existed before migration `…0017` stay unlisted) and "방 닫기" (`party_close_room`, host only, idempotent, sends a `closed` event); a closed room raises `room_closed` from `_party_room_by_code`, from a `party_answers` trigger (round-id submits) and from `party_kick`, and every screen shows "방이 닫혔어요" (shared host controls in `app/game/_party/room-admin.tsx`). The older `cube_*` tables/RPCs from migrations `…0008`/`…0009` are no longer used by the app

### Styling System
- **Tailwind CSS v4**: Uses new CSS-first approach with `@import "tailwindcss"`
- **Design Tokens**: Comprehensive CSS variables for light/dark theming with OKLCH color space
- **Dark Mode**: Configured with `next-themes` and `.dark` class switching
- **Component Library**: shadcn/ui "new-york" style with Lucide icons
- **Custom Animations**: Includes shake animation for timer completion

### Navigation & Layout
- **Sidebar Navigation**: Collapsible sidebar with categorized tool navigation using Radix UI (max-height increased to 500px to accommodate all menu items)
- **Header**: Breadcrumb navigation with theme toggle
- **Responsive**: Mobile-friendly layout with proper responsive grid systems
- **Dashboard**: Category-based tool overview with stats and quick access cards

### Key Dependencies
- **UI Components**: Radix UI primitives, shadcn/ui components, Lucide React icons
- **Date/Time**: date-fns and date-fns-tz for time manipulation and timezone handling
- **Styling**: Tailwind CSS v4, clsx, tailwind-merge for conditional styling
- **Theme**: next-themes for dark/light mode switching
- **Realtime**: Liveblocks (`@liveblocks/client`, `@liveblocks/react`) for Planning Poker; room types and hooks in `liveblocks.config.ts`, requires `NEXT_PUBLIC_LIVEBLOCKS_PUBLIC_KEY` in `.env.local`
- **Supabase**: `@supabase/supabase-js` for Buzzer (anonymous auth per role: `lib/supabase/client.ts`; API/hooks/logic in `lib/buzzer/`; SQL in `supabase/migrations/`). Requires `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (and `SUPABASE_DB_PASSWORD` for `db:push`) in `.env.local`. Free plan: 50 participants per room cap (`app_config.max_participants_per_room`), project pauses after 7 days idle
- **Testing**: Vitest (`vitest.config.ts` loads `.env.local`)

### TypeScript Configuration
- Strict mode enabled with path aliases (`@/*` maps to root directory)
- Next.js plugin configured for optimal development experience
- Target ES2020 with modern module resolution

### Path Aliases
As defined in `components.json`:
- `@/components` - UI components directory
- `@/lib` - Utility functions and shared logic
- `@/hooks` - React hooks
- `@/components/ui` - shadcn/ui components

## Key Files

- `app/globals.css` - Tailwind imports, comprehensive design tokens, and shake animation keyframes
- `lib/utils.ts` - Exports `cn()` function for conditional class merging
- `components/app-sidebar.tsx` - Main navigation with collapsible tool categories
- `components/header.tsx` - Header with breadcrumbs and theme toggle
- `components.json` - shadcn/ui configuration with aliases and style preferences

## Development Notes

- **Turbopack**: Used for both development and production builds for faster compilation
- **Internationalization**: Interface uses Korean text for user-facing elements
- **Client Components**: All tool pages use "use client" directive for interactivity
- **Notifications**: Timer uses browser Notification API with permission handling
- **Clipboard API**: Copy functionality with fallback for older browsers
- **Debouncing**: Input validation uses 300ms debounce for performance
- **Visual Feedback**: Tools like Unique feature progress bars and statistics cards for better UX
- **Real-time Processing**: Most tools process input in real-time with useEffect hooks

## CSS 컴포넌트 규칙

- CSS 컴포넌트가 필요하면 Shadcn 의 컴포넌트를 사용한다
- 컴포넌트를 추가하는 방법은 `npx shadcn@latest add 컴포넌트명` 으로 추가한다
- 기존 컴포넌트 스타일과 일관성을 유지하고 "new-york" 스타일을 따른다

## 작업 시 챙길 부분

- npm run dev 커맨드를 사용해서 확인해볼 필요 없음
- 새로운 페이지가 추가 될 경우 Dashboard 와 도구 검색에도 반영 시키기 