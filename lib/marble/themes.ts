// 판 테마: 평면 색만 쓰고 빛번짐·그라디언트는 쓰지 않는다

export type ThemeId = "wood" | "felt" | "notebook" | "blueprint" | "night"

export type BoardTheme = {
  id: ThemeId
  name: string
  /** 판 테두리 */
  frame: string
  /** 크게 보기에서 판 바깥 배경, 클로즈업 띠 색 */
  stage: string
  board: string
  /** 판 무늬: 공책 줄, 모눈 */
  pattern: { kind: "none" } | { kind: "lines"; gap: number; color: string; margin?: string } | { kind: "grid"; gap: number; color: string }
  rail: string
  shadow: string
  peg: string
  /** 미니맵의 핀 점 */
  pegDot: string
  paddle: string
  hub: string
  rubber: string
  bumperFace: string
  hole: string
  holeRim: string
  air: string
  airLine: string
  shutter: [string, string]
  slider: string
  finish: [string, string]
  /** 결승 글자, 카운트다운 숫자, 당첨 후보 테두리 */
  ink: string
  label: string
  divider: string
  tag: { bg: string; fg: string; border: string }
  candidateTag: { bg: string; fg: string }
}

export const THEMES: BoardTheme[] = [
  {
    id: "wood",
    name: "나무 판",
    frame: "#7a5634",
    stage: "#1c1917",
    board: "#e7d7b9",
    pattern: { kind: "none" },
    rail: "#6b4a2f",
    shadow: "rgba(0,0,0,.2)",
    peg: "#a88445",
    pegDot: "#8a6a35",
    paddle: "#c4472f",
    hub: "#a88445",
    rubber: "#2b2b2b",
    bumperFace: "#efe4d0",
    hole: "#2a1f16",
    holeRim: "#8a6a35",
    air: "rgba(58,110,165,.14)",
    airLine: "rgba(58,110,165,.55)",
    shutter: ["#fafaf9", "#c4472f"],
    slider: "#2b2b2b",
    finish: ["#fafaf9", "#1c1917"],
    ink: "#1c1917",
    label: "rgba(90,60,30,.55)",
    divider: "rgba(90,60,30,.3)",
    tag: { bg: "#ffffff", fg: "#1c1917", border: "rgba(28,25,23,.18)" },
    candidateTag: { bg: "#1c1917", fg: "#fafaf9" },
  },
  {
    id: "felt",
    name: "당구대",
    frame: "#4a3020",
    stage: "#12100e",
    board: "#2f6b4f",
    pattern: { kind: "none" },
    rail: "#7a5634",
    shadow: "rgba(0,0,0,.3)",
    peg: "#e9e3d3",
    pegDot: "#e9e3d3",
    paddle: "#e9c46a",
    hub: "#e9e3d3",
    rubber: "#1d1d1d",
    bumperFace: "#3a7a5c",
    hole: "#0f2219",
    holeRim: "#1d1d1d",
    air: "rgba(255,255,255,.1)",
    airLine: "rgba(255,255,255,.55)",
    shutter: ["#f4f1ea", "#b23a3a"],
    slider: "#1d1d1d",
    finish: ["#f4f1ea", "#1d1d1d"],
    ink: "#f4f1ea",
    label: "rgba(244,241,234,.6)",
    divider: "rgba(244,241,234,.25)",
    tag: { bg: "#f4f1ea", fg: "#1d1d1d", border: "rgba(0,0,0,.25)" },
    candidateTag: { bg: "#1d1d1d", fg: "#f4f1ea" },
  },
  {
    id: "notebook",
    name: "공책",
    frame: "#c9c2b4",
    stage: "#2b2a28",
    board: "#fbfaf6",
    pattern: { kind: "lines", gap: 28, color: "rgba(80,130,200,.2)", margin: "rgba(210,80,80,.35)" },
    rail: "#3d3d3d",
    shadow: "rgba(0,0,0,.08)",
    peg: "#3d3d3d",
    pegDot: "#555555",
    paddle: "#d1495b",
    hub: "#3d3d3d",
    rubber: "#3d3d3d",
    bumperFace: "#fbfaf6",
    hole: "#222222",
    holeRim: "#3d3d3d",
    air: "rgba(80,130,200,.12)",
    airLine: "rgba(80,130,200,.6)",
    shutter: ["#fbfaf6", "#d1495b"],
    slider: "#3d3d3d",
    finish: ["#fbfaf6", "#222222"],
    ink: "#222222",
    label: "rgba(40,40,40,.5)",
    divider: "rgba(40,40,40,.25)",
    tag: { bg: "#ffffff", fg: "#222222", border: "rgba(0,0,0,.2)" },
    candidateTag: { bg: "#222222", fg: "#ffffff" },
  },
  {
    id: "blueprint",
    name: "청사진",
    frame: "#12304f",
    stage: "#0a1a2b",
    board: "#1e4a7a",
    pattern: { kind: "grid", gap: 40, color: "rgba(255,255,255,.08)" },
    rail: "#e8eef5",
    shadow: "rgba(0,0,0,.25)",
    peg: "#cfe0f1",
    pegDot: "#cfe0f1",
    paddle: "#f2c14e",
    hub: "#e8eef5",
    rubber: "#e8eef5",
    bumperFace: "#1e4a7a",
    hole: "#0a1a2b",
    holeRim: "#e8eef5",
    air: "rgba(255,255,255,.1)",
    airLine: "rgba(255,255,255,.6)",
    shutter: ["#1e4a7a", "#f2c14e"],
    slider: "#e8eef5",
    finish: ["#f2f6fa", "#0a1a2b"],
    ink: "#f2f6fa",
    label: "rgba(242,246,250,.6)",
    divider: "rgba(242,246,250,.35)",
    tag: { bg: "#f2f6fa", fg: "#0a1a2b", border: "rgba(0,0,0,.25)" },
    candidateTag: { bg: "#f2c14e", fg: "#0a1a2b" },
  },
  {
    id: "night",
    name: "밤",
    frame: "#0f1115",
    stage: "#08090b",
    board: "#1c1f26",
    pattern: { kind: "none" },
    rail: "#4a5160",
    shadow: "rgba(0,0,0,.35)",
    peg: "#8b93a3",
    pegDot: "#8b93a3",
    paddle: "#c8553d",
    hub: "#8b93a3",
    rubber: "#aab2c0",
    bumperFace: "#252a33",
    hole: "#08090b",
    holeRim: "#4a5160",
    air: "rgba(140,170,220,.1)",
    airLine: "rgba(140,170,220,.5)",
    shutter: ["#e6e8ec", "#c8553d"],
    slider: "#aab2c0",
    finish: ["#e6e8ec", "#1c1f26"],
    ink: "#e6e8ec",
    label: "rgba(230,232,236,.45)",
    divider: "rgba(230,232,236,.18)",
    tag: { bg: "#e6e8ec", fg: "#1c1f26", border: "rgba(0,0,0,.3)" },
    candidateTag: { bg: "#c8553d", fg: "#ffffff" },
  },
]

export const THEME_BY_ID = Object.fromEntries(THEMES.map((t) => [t.id, t])) as Record<ThemeId, BoardTheme>
