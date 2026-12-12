"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { pileKey, type CubePile } from "@/lib/game/cube-count"
import { drawPile } from "@/lib/game/cube-render"

type Props = {
  pile: CubePile | null
  /** 초당 회전 각도(라디안). 0 이면 멈춘다 */
  speed: number
  className?: string
  /** 판 위에 겹쳐 띄울 내용(라운드, 남은 시간, 정답 등) */
  children?: ReactNode
}

const deviceRatio = () => Math.min(2, window.devicePixelRatio || 1)

/** 큐브 더미를 천천히 돌리며 그리는 판. 해상도는 화면에 보이는 크기를 따른다 */
export function CubeStage({ pile, speed, className, children }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const angleRef = useRef(0)
  const speedRef = useRef(speed)
  const pileRef = useRef(pile)

  useEffect(() => {
    speedRef.current = speed
  }, [speed])

  useEffect(() => {
    pileRef.current = pile
  }, [pile])

  // 새 문제는 매번 다른 방향에서 보이기 시작한다. 같은 모양을 다시 받아도(조회 갱신) 회전은 이어진다
  const key = pile ? pileKey(pile) : ""
  useEffect(() => {
    if (key) angleRef.current = Math.random() * Math.PI * 2
  }, [key])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    let cssW = 0
    let cssH = 0
    const fit = () => {
      const rect = canvas.getBoundingClientRect()
      cssW = rect.width
      cssH = rect.height
      const dpr = deviceRatio()
      canvas.width = Math.max(1, Math.round(cssW * dpr))
      canvas.height = Math.max(1, Math.round(cssH * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(canvas)

    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      angleRef.current = (angleRef.current + dt * speedRef.current) % (Math.PI * 2)
      const current = pileRef.current
      if (current && cssW > 0 && cssH > 0) drawPile(ctx, current, { width: cssW, height: cssH, angle: angleRef.current })
      else ctx.clearRect(0, 0, cssW, cssH)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [])

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1220_70%)] text-white",
        className,
      )}
    >
      <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" role="img" aria-label="회전하는 큐브 더미" />
      {children}
    </div>
  )
}
