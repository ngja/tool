"use client"

import { useEffect, useState } from "react"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { LocalGame } from "../_party/local-game"
import { cubeAdapter } from "./_components/adapter"
import { CubeStage } from "./_components/cube-stage"

const SPEED_KEY = "game-cube-count-speed"

type Speed = "slow" | "normal" | "fast"
const SPEEDS: Record<Speed, { label: string; value: number }> = {
  slow: { label: "느리게", value: 0.22 },
  normal: { label: "보통", value: 0.4 },
  fast: { label: "빠르게", value: 0.7 },
}

export default function CubeCountPage() {
  const [speed, setSpeed] = useState<Speed>("normal")

  // 서버 렌더와 맞추기 위해 저장된 회전 속도는 마운트 후에 불러온다
  useEffect(() => {
    const saved = localStorage.getItem(SPEED_KEY)
    if (saved && saved in SPEEDS) setSpeed(saved as Speed) // eslint-disable-line react-hooks/set-state-in-effect -- 외부 저장소와의 1회 동기화
  }, [])

  const changeSpeed = (next: Speed) => {
    setSpeed(next)
    localStorage.setItem(SPEED_KEY, next)
  }

  return (
    <LocalGame
      adapter={cubeAdapter}
      storageKey="game-cube-count"
      subtitle="천천히 회전하는 큐브 더미를 보고 큐브가 모두 몇 개인지 맞혀 보세요"
      readyHint="난이도를 고르고 문제를 내면 새로운 큐브 더미가 나타나 천천히 회전해요"
      extraControls={
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">회전</span>
          <ToggleGroup type="single" variant="outline" size="sm" value={speed} onValueChange={(v) => v && changeSpeed(v as Speed)}>
            {(Object.keys(SPEEDS) as Speed[]).map((s) => (
              <ToggleGroupItem key={s} value={s} className="px-2.5">
                {SPEEDS[s].label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      }
      renderBoard={(pile, className, children) => (
        <CubeStage pile={pile} speed={SPEEDS[speed].value} className={className}>
          {children}
        </CubeStage>
      )}
      rules={
        <>
          <li>
            난이도를 고르고 문제를 내면 매번 새로운 모양의 큐브 더미가 나타나 천천히 회전해요. 난이도(하·중·상·최상)가 높을수록 큐브가 많아져요. 최상은 큐브가 아주 많은 대신 대칭으로 쌓여 있어서, 쌓는
            규칙만 알면 생각보다 쉽게 셀 수 있어요.
          </li>
          <li>큐브는 모두 같은 크기이고 바닥이나 다른 큐브 위에만 놓여 있어요. 공중에 뜬 큐브는 없으니, 위에 보이는 큐브 아래는 끝까지 큐브로 채워져 있어요.</li>
          <li>참가자마다 답을 입력하고 정답을 공개하면 맞힌 사람이 1점을 얻어요. 제한 시간이 있으면 시간이 끝나는 순간 자동으로 공개돼요.</li>
          <li>여럿이 한 화면을 볼 때는 &lsquo;크게 보기&rsquo;로 판만 크게 띄우고, 답은 각자 종이에 적어도 좋아요.</li>
        </>
      }
    />
  )
}
