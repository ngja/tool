// 얼음판 대소동: 동물 4종과 목표 아이콘 SVG (이미지 파일 없이 그린다)
// 모든 도형은 0..100 좌표계. 보드 안에서는 *Shape 를 <g> 로 옮겨 그리고, 밖에서는 Animal / TargetIcon 을 쓴다
import { ANIMAL_NAMES, targetLabel } from "@/lib/game/ice-slide-online"
import type { Target } from "@/lib/game/ice-slide"

/** 동물·목표 색: 빨강, 초록, 파랑, 노랑 (인덱스 = 동물 = 목표 색) */
export const ICE_COLORS = ["#e2462f", "#2f9e44", "#1f6fd1", "#f4bf1d"] as const
/** 윤곽선(벽과 같은 남색) */
export const ICE_INK = "#1b2a4a"
const BEAK = "#f08c1a"
const SNOW = "#ffffff"

/**
 * 동물 실루엣(0..100). 아주 작게(칸 약 21px) 그려져도 모양만으로 구별되게 윤곽을 다르게 한다:
 * 여우 = 뾰족한 두 귀와 꼬리, 개구리 = 위로 튀어나온 두 눈과 납작한 몸, 펭귄 = 세로로 긴 몸과 흰 배, 병아리 = 동그란 몸과 부리
 */
export function AnimalShape({ index }: { index: number }) {
  const stroke = { stroke: ICE_INK, strokeWidth: 5, strokeLinejoin: "round" as const, strokeLinecap: "round" as const }
  switch (index) {
    case 0: // 빨강 여우
      return (
        <g>
          <path d="M66 74 Q97 76 95 44 Q90 60 70 60 Z" fill={ICE_COLORS[0]} {...stroke} />
          <path d="M95 44 Q93 54 86 58 Q92 50 90 42 Z" fill={SNOW} />
          <path d="M50 92 L20 62 L12 36 L17 6 L39 27 L61 27 L83 6 L88 36 L80 62 Z" fill={ICE_COLORS[0]} {...stroke} />
          <path d="M22 62 Q36 68 50 58 Q64 68 78 62 L50 90 Z" fill={SNOW} />
          <path d="M50 92 L20 62 L12 36 L17 6 L39 27 L61 27 L83 6 L88 36 L80 62 Z" fill="none" {...stroke} />
          <circle cx="36" cy="48" r="5" fill={ICE_INK} />
          <circle cx="64" cy="48" r="5" fill={ICE_INK} />
          <circle cx="50" cy="84" r="5" fill={ICE_INK} />
        </g>
      )
    case 1: // 초록 개구리
      return (
        <g>
          <circle cx="28" cy="32" r="16" fill={ICE_COLORS[1]} {...stroke} />
          <circle cx="72" cy="32" r="16" fill={ICE_COLORS[1]} {...stroke} />
          <ellipse cx="50" cy="64" rx="44" ry="28" fill={ICE_COLORS[1]} {...stroke} />
          <path d="M14 46 Q28 40 34 32 L66 32 Q72 40 86 46 Z" fill={ICE_COLORS[1]} />
          <circle cx="28" cy="31" r="10" fill={SNOW} />
          <circle cx="72" cy="31" r="10" fill={SNOW} />
          <circle cx="29" cy="32" r="5" fill={ICE_INK} />
          <circle cx="71" cy="32" r="5" fill={ICE_INK} />
          <path d="M28 64 Q50 80 72 64" fill="none" {...stroke} />
        </g>
      )
    case 2: // 파랑 펭귄
      return (
        <g>
          <path d="M14 58 Q8 72 20 78" fill="none" {...stroke} strokeWidth={9} />
          <path d="M86 58 Q92 72 80 78" fill="none" {...stroke} strokeWidth={9} />
          <ellipse cx="50" cy="52" rx="34" ry="44" fill={ICE_COLORS[2]} {...stroke} />
          <path d="M50 30 Q30 18 26 42 Q22 66 30 82 Q50 98 70 82 Q78 66 74 42 Q70 18 50 30 Z" fill={SNOW} />
          <circle cx="40" cy="42" r="5" fill={ICE_INK} />
          <circle cx="60" cy="42" r="5" fill={ICE_INK} />
          <path d="M42 50 L58 50 L50 60 Z" fill={BEAK} {...stroke} strokeWidth={3} />
          <ellipse cx="36" cy="95" rx="9" ry="4" fill={BEAK} />
          <ellipse cx="64" cy="95" rx="9" ry="4" fill={BEAK} />
        </g>
      )
    default: // 노랑 병아리
      return (
        <g>
          <path d="M46 16 Q44 4 54 6 Q48 10 52 16" fill={ICE_COLORS[3]} {...stroke} strokeWidth={4} />
          <circle cx="50" cy="56" r="40" fill={ICE_COLORS[3]} {...stroke} />
          <path d="M18 62 Q26 76 40 72" fill="none" {...stroke} strokeWidth={4} />
          <path d="M82 62 Q74 76 60 72" fill="none" {...stroke} strokeWidth={4} />
          <circle cx="37" cy="46" r="5" fill={ICE_INK} />
          <circle cx="63" cy="46" r="5" fill={ICE_INK} />
          <path d="M40 56 L60 56 L50 68 Z" fill={BEAK} {...stroke} strokeWidth={3} />
        </g>
      )
  }
}

const STAR = "M50 6 L61 37 L94 37 L67 57 L77 90 L50 70 L23 90 L33 57 L6 37 L39 37 Z"

/** 목표 모양(0..100): ★●▲◆ 를 목표 색으로, 무지개는 네 색으로 나눈 원 */
export function TargetShape({ target }: { target: Pick<Target, "color" | "shape"> }) {
  const stroke = { stroke: ICE_INK, strokeWidth: 6, strokeLinejoin: "round" as const }
  if (target.color === null || target.shape === null) {
    const wedges = ["M50 50 L50 10 A40 40 0 0 1 90 50 Z", "M50 50 L90 50 A40 40 0 0 1 50 90 Z", "M50 50 L50 90 A40 40 0 0 1 10 50 Z", "M50 50 L10 50 A40 40 0 0 1 50 10 Z"]
    return (
      <g>
        {wedges.map((d, i) => (
          <path key={i} d={d} fill={ICE_COLORS[i]} />
        ))}
        <circle cx="50" cy="50" r="40" fill="none" {...stroke} />
        <circle cx="50" cy="50" r="12" fill={SNOW} {...stroke} strokeWidth={4} />
      </g>
    )
  }
  const fill = ICE_COLORS[target.color]
  switch (target.shape) {
    case 0:
      return <path d={STAR} fill={fill} {...stroke} />
    case 1:
      return <circle cx="50" cy="50" r="36" fill={fill} {...stroke} />
    case 2:
      return <path d="M50 10 L92 86 L8 86 Z" fill={fill} {...stroke} />
    default:
      return <path d="M50 6 L90 50 L50 94 L10 50 Z" fill={fill} {...stroke} />
  }
}

/** 동물 한 마리(인덱스 0..3 = 여우, 개구리, 펭귄, 병아리) */
export function Animal({ index, size }: { index: number; size: number }) {
  return (
    <svg width={size} height={size} viewBox="-4 -4 108 108" role="img" aria-label={ANIMAL_NAMES[index]} className="inline-block shrink-0">
      <AnimalShape index={index} />
    </svg>
  )
}

/** 목표 아이콘 */
export function TargetIcon({ target, size }: { target: Pick<Target, "color" | "shape">; size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-4 -4 108 108"
      role="img"
      aria-label={targetLabel({ cell: 0, color: target.color, shape: target.shape })}
      className="inline-block shrink-0"
    >
      <TargetShape target={target} />
    </svg>
  )
}
