// 얼음판 대소동 특수 타일: 눈더미·썰매 경사판·얼음굴 그림(보드와 범례 공용), 이번 라운드 규칙 배지, 타일 범례
// 도형은 동물·목표처럼 0..100 좌표계에 그리고, 윤곽선은 같은 남색(ICE_INK)으로 둘러 빙판 위에 놓인 물건처럼 보이게 한다
import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import type { Slope, Tiles } from "@/lib/game/ice-slide"
import { COLOR_NAMES, rulesOf } from "@/lib/game/ice-slide-online"
import type { IceRound } from "@/lib/game/party/types"
import { ICE_COLORS, ICE_INK } from "./animals"

const SNOW = "#ffffff"
const SNOW_SHADE = "#cfe2f1"
/** 굴 구멍(보드에서 유일하게 어두운 칸) */
const HOLE = "#0d1730"
/** 굴 쌍마다 테두리 색(동물 네 색과 겹치지 않는 보라·분홍)과 모양(동그라미·둥근 네모), 번호 */
const TUNNEL_RIMS = ["#7048e8", "#d6336c"] as const
/** 범례·배지의 작은 그림 바탕(보드 빙판 색) */
const CHIP = "#eaf5fc"

const outline = { stroke: ICE_INK, strokeWidth: 5, strokeLinejoin: "round" as const, strokeLinecap: "round" as const }

/** 눈더미: 칸을 거의 채우는 볼록한 흰 눈 덩이(세 봉우리), 아래쪽은 옅은 그늘 */
export function SnowShape() {
  const mound = "M5 88 Q2 62 20 56 Q20 24 46 20 Q74 16 80 46 Q98 50 95 88 Z"
  return (
    <g>
      <ellipse cx="50" cy="90" rx="46" ry="7" fill={ICE_INK} opacity={0.14} />
      <path d={mound} fill={SNOW} />
      <path d="M7 88 Q8 74 22 72 Q36 80 50 74 Q66 80 80 70 Q94 72 93 88 Z" fill={SNOW_SHADE} />
      <path d="M30 42 Q34 32 46 30" fill="none" stroke={SNOW_SHADE} strokeWidth={6} strokeLinecap="round" />
      <path d={mound} fill="none" {...outline} />
    </g>
  )
}

/** 썰매 경사판: 칸 모서리에서 모서리로 걸친 동물 색 판. kind 의 ／·＼ 방향 그대로 */
export function SlopeShape({ slope }: { slope: Pick<Slope, "color" | "kind"> }) {
  return (
    <g transform={`rotate(${slope.kind === "/" ? -45 : 45} 50 50)`}>
      <rect x="-6" y="35" width="112" height="30" rx="9" fill={ICE_COLORS[slope.color]} {...outline} />
      <path d="M8 44 H92" stroke={SNOW} strokeWidth={5} strokeLinecap="round" opacity={0.75} />
    </g>
  )
}

/** 얼음굴: 색 테두리 안의 어두운 구멍과 쌍 번호. 1번 쌍 = 보라 동그라미, 2번 쌍 = 분홍 둥근 네모 */
export function TunnelShape({ pair }: { pair: number }) {
  const rim = TUNNEL_RIMS[pair % TUNNEL_RIMS.length]
  const label = (
    <text x="50" y="51" textAnchor="middle" dominantBaseline="central" fontSize="44" fontWeight={800} fill={SNOW} fontFamily="ui-sans-serif, system-ui, sans-serif">
      {pair + 1}
    </text>
  )
  if (pair % 2 === 0) {
    return (
      <g>
        <circle cx="50" cy="50" r="43" fill={rim} {...outline} />
        <circle cx="50" cy="50" r="29" fill={HOLE} />
        {label}
      </g>
    )
  }
  return (
    <g>
      <rect x="8" y="8" width="84" height="84" rx="20" fill={rim} {...outline} />
      <rect x="22" y="22" width="56" height="56" rx="10" fill={HOLE} />
      {label}
    </g>
  )
}

/** 0..100 도형을 보드 칸 하나(왼쪽 위 x, y, 한 변 unit)에 맞춰 놓는다 */
function InCell({ x, y, unit, children }: { x: number; y: number; unit: number; children: ReactNode }) {
  return <g transform={`translate(${x + unit * 0.06} ${y + unit * 0.06}) scale(${(unit * 0.88) / 100})`}>{children}</g>
}

/** 보드 위 타일 층(빙판·목표 위, 벽·동물 아래). at(칸) = 칸의 왼쪽 위 좌표 */
export function BoardTiles({ tiles, unit, at }: { tiles: Tiles; unit: number; at: (cell: number) => [number, number] }) {
  if (tiles.snow.length + tiles.slopes.length + tiles.tunnels.length === 0) return null
  return (
    <g aria-hidden>
      {tiles.snow.map((cell) => {
        const [x, y] = at(cell)
        return (
          <InCell key={`s${cell}`} x={x} y={y} unit={unit}>
            <SnowShape />
          </InCell>
        )
      })}
      {tiles.slopes.map((s) => {
        const [x, y] = at(s.cell)
        return (
          <InCell key={`p${s.cell}`} x={x} y={y} unit={unit}>
            <SlopeShape slope={s} />
          </InCell>
        )
      })}
      {tiles.tunnels.flatMap((pair, i) =>
        pair.map((cell) => {
          const [x, y] = at(cell)
          return (
            <InCell key={`t${cell}`} x={x} y={y} unit={unit}>
              <TunnelShape pair={i} />
            </InCell>
          )
        }),
      )}
    </g>
  )
}

/** 범례·배지용 작은 그림: 보드 빙판 색 칩 위에 그려 어두운 화면에서도 보드와 똑같이 보인다 */
export function TileChip({ size, label, children }: { size: number; label?: string; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-8 -8 116 116"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className="inline-block shrink-0"
    >
      <rect x="-8" y="-8" width="116" height="116" rx="18" fill={CHIP} />
      {children}
    </svg>
  )
}

/** 이번 라운드에 켜진 규칙(타일 개수, 최단 해 보너스). 하나도 없으면 그리지 않는다. large = 큰 화면용 */
export function RuleBadges({ round, large = false, className }: { round: IceRound | null; large?: boolean; className?: string }) {
  const { counts, bonus } = rulesOf(round)
  const items: { key: string; icon: ReactNode; text: string }[] = []
  if (counts.snow > 0) items.push({ key: "snow", icon: <SnowShape />, text: `눈더미 ${counts.snow}` })
  if (counts.slope > 0) items.push({ key: "slope", icon: <SlopeShape slope={{ color: 2, kind: "/" }} />, text: `썰매 경사판 ${counts.slope}` })
  if (counts.tunnel > 0) items.push({ key: "tunnel", icon: <TunnelShape pair={0} />, text: `얼음굴 ${counts.tunnel}쌍` })
  if (items.length === 0 && !bonus) return null
  return (
    <ul className={cn("flex flex-wrap gap-1.5", className)} aria-label="이번 라운드 규칙">
      {items.map((it) => (
        <li key={it.key}>
          <Badge variant="secondary" className={cn("gap-1.5 py-1 pl-1", large && "pr-3 text-lg")}>
            <TileChip size={large ? 28 : 18}>{it.icon}</TileChip>
            {it.text}
          </Badge>
        </li>
      ))}
      {bonus && (
        <li>
          <Badge className={cn("h-full border-transparent bg-amber-400 py-1 text-amber-950", large && "px-3 text-lg")}>최단 해 보너스</Badge>
        </li>
      )}
    </ul>
  )
}

/** 있는 타일만 한 줄씩: 그 라운드의 실제 그림(경사판은 색·방향, 굴은 쌍 번호)과 짧은 규칙 */
export function TileLegend({ tiles, className, iconSize = 28 }: { tiles: Tiles; className?: string; iconSize?: number }) {
  const rows: { key: string; icons: ReactNode; title: string; text: string }[] = []
  if (tiles.snow.length > 0) {
    rows.push({
      key: "snow",
      icons: (
        <TileChip size={iconSize} label="눈더미">
          <SnowShape />
        </TileChip>
      ),
      title: "눈더미",
      text: "들어가면 그 칸에서 멈춰요.",
    })
  }
  if (tiles.slopes.length > 0) {
    rows.push({
      key: "slope",
      icons: tiles.slopes.map((s) => (
        <TileChip key={s.cell} size={iconSize} label={`${COLOR_NAMES[s.color]} ${s.kind === "/" ? "／" : "＼"} 경사판`}>
          <SlopeShape slope={s} />
        </TileChip>
      )),
      title: "썰매 경사판",
      text: "판 모양대로 90° 꺾여 계속 미끄러져요. 꺾인 앞이 막혀 있으면 판 앞 칸에서 멈춰요. 판과 같은 색 동물에게는 그냥 얼음이에요.",
    })
  }
  if (tiles.tunnels.length > 0) {
    rows.push({
      key: "tunnel",
      icons: tiles.tunnels.map((_, i) => (
        <TileChip key={i} size={iconSize} label={`${i + 1}번 얼음굴`}>
          <TunnelShape pair={i} />
        </TileChip>
      )),
      title: "얼음굴",
      text: "들어가면 같은 번호 굴로 나와 같은 방향으로 계속 미끄러져요. 반대쪽 굴에 동물이 있으면 굴 앞 칸에서 멈춰요.",
    })
  }
  if (rows.length === 0) return null
  return (
    <ul className={cn("space-y-2", className)} aria-label="특수 타일">
      {rows.map((r) => (
        <li key={r.key} className="flex items-start gap-2.5">
          <span className="flex shrink-0 gap-1">{r.icons}</span>
          <p className="min-w-0 leading-snug">
            <span className="font-semibold">{r.title}</span> <span className="opacity-75">{r.text}</span>
          </p>
        </li>
      ))}
    </ul>
  )
}
