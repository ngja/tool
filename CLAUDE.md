# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a Next.js 16 application using React 19.3 and TypeScript, using Turbopack (Next 16 default) for enhanced development performance. The project is a developer utility app that provides various tools including JSON formatting, time conversion, and timer functionality. The UI is built with Tailwind CSS v4 and shadcn/ui components.

## Development Commands

- `npm run dev` - Start development server with Turbopack optimization (runs on port 3001)
- `npm run build` - Build production bundle with Turbopack
- `npm start` - Start production server
- `npm test` - Run all Vitest tests. **`tests/buzzer/` and `tests/cube/` run against the remote Supabase project and create real data** (anonymous users, rooms)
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
23. **Cube Count** (`/game/cube-count`): 큐브 세기 party game (from 데블스플랜 시즌3). A new connected cube pile is generated per question and slowly rotates on a `<canvas>`; players type the total count. Difficulty 하/중/상/최상 is defined by the total-count range (plus board size / max height) in `DIFFICULTIES`; 최상 (`expert`, `symmetric: true`) builds a left-right (sometimes four-way) mirrored pile whose heights never increase moving away from the center, so the large count stays countable by layers/halves. Cubes never float (pile = per-cell heights), and the generator only accepts piles whose every column top is visible at some angle during a turn, so the count is always deducible. Generator/visibility logic in `lib/game/cube-count.ts` (unit-tested), renderer (orthographic, painter's order by cube-center depth) in `lib/game/cube-render.ts`. Optional players with per-round scoring, time limit with auto-reveal, top-view solution after reveal, "크게 보기" full-screen (same canvas), page-URL QR card (`qrcode.react`) plus a QR toggle overlaid on the full-screen board. Players/settings saved to localStorage key `game-cube-count`
    - **Online rooms** (Supabase, same pattern as Buzzer but separate `cube_*` tables, `cube_*` RPCs and private Broadcast channel `cube:{CODE}`; migration `supabase/migrations/20261212000008_cube_count.sql`): host `/game/cube-count/[code]/host` (generates the pile locally and sends `heights`, not a seed, because the visibility check uses floating-point trig; the server computes `total` itself), participant `/game/cube-count/[code]` (answer pad, editable until the server-time deadline), big screen `[code]/display`. Room setting `show_pile` chooses whether participants' phones also get the rotating pile (otherwise `heights` is withheld until reveal). `total` and others' answers are only returned after `cube_reveal`; the host may reveal any time, other room members only after the deadline (fallback when the host is away). Client code in `lib/game/cube-online/` (`useRoomEvents` from `lib/buzzer/hooks.ts` takes a topic prefix)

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