"use client"

import type { ReactNode, RefObject } from "react"
import { Plus, Shuffle, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import { cn } from "@/lib/utils"
import {
  CHUTE_KINDS,
  CHUTE_LABELS,
  FINISH_KINDS,
  FINISH_LABELS,
  makeItem,
  MAX_FINISH,
  MAX_SECTIONS,
  SECTION_KINDS,
  SECTION_LABELS,
  shuffleOrder,
  type MapOptions,
} from "@/lib/marble/map"
import type { BoardTheme } from "@/lib/marble/themes"
import { MINIMAP_H, MINIMAP_W } from "./use-marble-race"

type Props = {
  options: MapOptions
  onChange: (next: MapOptions) => void
  minimapRef: RefObject<HTMLCanvasElement | null>
  /** 카메라가 비추는 구간(맵 구분선 순서). 구간 수와 같으면 결승 통로 */
  section: number
  disabled: boolean
  theme: BoardTheme
  className?: string
}

const level = (v: number) => (v < 34 ? "낮음" : v < 67 ? "보통" : "높음")

/** 글자 길이만큼만 차지하고 줄이 넘치면 다음 줄로 내려가는 작은 버튼 */
const CHIP = "h-7 gap-1 px-2 text-xs has-[>svg]:px-2 [&_svg:not([class*='size-'])]:size-3.5"

export function MapPanel({ options, onChange, minimapRef, section, disabled, theme, className }: Props) {
  const { sections, finish } = options
  const chute = options.chute ?? "straight"
  const canShuffle = sections.length > 1 || finish.length > 1

  const shuffle = () => onChange({ ...options, sections: shuffleOrder(sections), finish: shuffleOrder(finish) })

  return (
    <Card className={cn("gap-3 py-4", className)}>
      <CardHeader className="flex flex-row items-center justify-between px-4">
        <CardTitle className="text-base">맵</CardTitle>
        <Button variant="outline" size="sm" onClick={shuffle} disabled={disabled || !canShuffle}>
          <Shuffle />
          순서 섞기
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 px-4">
        {/* 높이를 고정해, 장치를 넣어 맵이 길어져도 아래 버튼들이 움직이지 않게 한다 */}
        <div className="flex gap-3" style={{ height: MINIMAP_H }}>
          <div className="flex shrink-0 justify-center" style={{ width: MINIMAP_W }}>
            <canvas ref={minimapRef} className="block self-start rounded-sm outline-3" style={{ outlineColor: theme.frame }} aria-label="맵 미리보기" role="img" />
          </div>
          <div className="flex h-full min-w-0 flex-1 flex-col gap-1 overflow-y-auto text-sm">
            {sections.length === 0 && <p className="text-xs leading-relaxed text-muted-foreground">아래에서 장치를 넣으면 위에서부터 차례로 놓여요</p>}
            {sections.map((s, i) => (
              <ItemRow
                key={s.id}
                no={String(i + 1).padStart(2, "0")}
                name={SECTION_LABELS[s.kind]}
                active={i === section}
                disabled={disabled}
                onRemove={() => onChange({ ...options, sections: sections.filter((x) => x.id !== s.id) })}
              />
            ))}
            <div className={cn("mt-1 flex items-baseline gap-2", section === sections.length ? "font-bold" : "text-muted-foreground")}>
              <span className="font-mono text-[11px] font-normal text-muted-foreground/70">F</span>
              <span className="min-w-0 truncate">결승 통로</span>
            </div>
            {finish.map((f, i) => (
              <ItemRow
                key={f.id}
                no={`F${i + 1}`}
                name={FINISH_LABELS[f.kind].name}
                active={false}
                indent
                disabled={disabled}
                onRemove={() => onChange({ ...options, finish: finish.filter((x) => x.id !== f.id) })}
              />
            ))}
            <div className="flex items-baseline gap-2 pl-3 text-muted-foreground">
              <span className="font-mono text-[11px] text-muted-foreground/70">끝</span>
              <span className="min-w-0 truncate">{CHUTE_LABELS[chute].name}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">
            구간 넣기 <span className="font-normal text-muted-foreground">{sections.length}/{MAX_SECTIONS}</span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {SECTION_KINDS.map((k) => (
              <Button
                key={k}
                variant="outline"
                size="sm"
                className={CHIP}
                disabled={disabled || sections.length >= MAX_SECTIONS}
                onClick={() => onChange({ ...options, sections: [...sections, makeItem(k)] })}
              >
                <Plus />
                {SECTION_LABELS[k]}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">
            결승 방해물 넣기 <span className="font-normal text-muted-foreground">{finish.length}/{MAX_FINISH}</span>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {FINISH_KINDS.map((k) => (
              <Button
                key={k}
                variant="outline"
                size="sm"
                className={CHIP}
                title={FINISH_LABELS[k].hint}
                disabled={disabled || finish.length >= MAX_FINISH}
                onClick={() => onChange({ ...options, finish: [...finish, makeItem(k)] })}
              >
                <Plus />
                {FINISH_LABELS[k].name}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">결승 통로 안에 넣은 순서대로 놓여요</p>
        </div>

        <Field title="결승선 앞 통로">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="결승선 앞 통로 모양">
            {CHUTE_KINDS.map((k) => (
              <Button
                key={k}
                role="radio"
                aria-checked={chute === k}
                variant={chute === k ? "default" : "outline"}
                size="sm"
                className={CHIP}
                title={CHUTE_LABELS[k].hint}
                disabled={disabled}
                onClick={() => onChange({ ...options, chute: k })}
              >
                {CHUTE_LABELS[k].name}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{CHUTE_LABELS[chute].hint}</p>
        </Field>

        <div className="flex flex-col gap-2">
          <div className="flex justify-between text-sm">
            <Label htmlFor="marble-density">장애물 밀도</Label>
            <span className="text-muted-foreground">{level(options.density)}</span>
          </div>
          <Slider
            id="marble-density"
            min={0}
            max={100}
            step={1}
            value={[options.density]}
            onValueChange={([v]) => onChange({ ...options, density: v })}
            disabled={disabled}
          />
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex justify-between text-sm">
            <Label htmlFor="marble-chaos">변수</Label>
            <span className="text-muted-foreground">{level(options.chaos)}</span>
          </div>
          <Slider
            id="marble-chaos"
            min={0}
            max={100}
            step={1}
            value={[options.chaos]}
            onValueChange={([v]) => onChange({ ...options, chaos: v })}
            disabled={disabled}
          />
          <p className="text-xs text-muted-foreground">높을수록 날개·방해물이 빨리 움직이고 범퍼가 세게 튕겨요</p>
        </div>
      </CardContent>
    </Card>
  )
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{title}</span>
      {children}
    </div>
  )
}

function ItemRow({
  no,
  name,
  active,
  indent,
  disabled,
  onRemove,
}: {
  no: string
  name: string
  active: boolean
  indent?: boolean
  disabled: boolean
  onRemove: () => void
}) {
  return (
    <div className={cn("group flex items-center gap-2", indent && "pl-3", active ? "font-bold" : "text-muted-foreground")}>
      <span className="font-mono text-[11px] font-normal text-muted-foreground/70">{no}</span>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label={`${no} ${name} 빼기`}
        className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
      >
        <X className="size-3.5" />
      </button>
    </div>
  )
}
