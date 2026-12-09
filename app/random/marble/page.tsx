"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Maximize2, Play, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { MIN_PLAYERS, PALETTE, type CameraMode, type Criterion, type Player } from "@/lib/marble/engine"
import { CHUTE_LABELS, FINISH_LABELS, generateMap, SECTION_LABELS, type MapOptions } from "@/lib/marble/map"
import { THEME_BY_ID, THEMES, type ThemeId } from "@/lib/marble/themes"
import { MapPanel } from "./_components/map-panel"
import { ParticipantsDialog } from "./_components/participants-dialog"
import { RaceBoard } from "./_components/race-board"
import { RankingPanel } from "./_components/ranking-panel"
import { isRunning, useMarbleRace, VIEW_H, VIEW_W } from "./_components/use-marble-race"

/** 크게 보기에서 판 너비: 화면 높이(위 막대 56px + 여백)에 맞추되 화면 폭을 넘지 않는다 */
const FOCUS_BOARD_WIDTH = `min(100%, calc((100dvh - 96px) * ${VIEW_W / VIEW_H} + 20px))`

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const el = document.createElement("textarea")
    el.value = text
    document.body.appendChild(el)
    el.select()
    document.execCommand("copy")
    document.body.removeChild(el)
  }
}

export default function MarbleRacePage() {
  const [names, setNames] = useState<string[]>([])
  const [criterion, setCriterion] = useState<Criterion>("last")
  const [cameraMode, setCameraMode] = useState<CameraMode>("lead")
  const [mapOptions, setMapOptions] = useState<MapOptions>({ sections: [], finish: [], chute: "straight", density: 50, chaos: 40 })
  const [copied, setCopied] = useState(false)
  const [themeId, setThemeId] = useState<ThemeId>("wood")
  const [focus, setFocus] = useState(false)
  const theme = THEME_BY_ID[themeId]

  // 크게 보기는 Esc 로 닫는다
  useEffect(() => {
    if (!focus) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFocus(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [focus])

  const players = useMemo<Player[]>(() => names.map((name, i) => ({ name, color: PALETTE[i % PALETTE.length] })), [names])
  const map = useMemo(() => generateMap(mapOptions), [mapOptions])

  const boardRef = useRef<HTMLCanvasElement>(null)
  const minimapRef = useRef<HTMLCanvasElement>(null)
  const { status, countdown, closeup, snapshot, result, start, reset } = useMarbleRace({
    map,
    players,
    criterion,
    cameraMode,
    theme,
    boardRef,
    minimapRef,
  })
  const running = isRunning(status)
  const enough = players.length >= MIN_PLAYERS

  const copyResult = async () => {
    if (!result) return
    const course = mapOptions.sections.map((s) => SECTION_LABELS[s.kind]).join(" → ") || "없음"
    const finish = mapOptions.finish.map((f) => FINISH_LABELS[f.kind].name).join(", ") || "없음"
    await copyText([result.lines[0], `맵: ${course} / 결승 방해물: ${finish} / 결승선 앞: ${CHUTE_LABELS[mapOptions.chute ?? "straight"].name}`, ...result.lines.slice(1)].join("\n"))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Marble Race</h1>
        <p className="text-muted-foreground">참가자마다 구슬 하나 · 판을 끝까지 굴러 들어온 순서로 당첨자를 정해요</p>
      </div>

      <div className="flex flex-wrap items-center gap-4 rounded-xl border px-4 py-3">
        <div className="flex min-w-0 flex-[1_1_420px] flex-wrap items-center gap-1.5">
          {players.length === 0 && <span className="text-sm text-muted-foreground">참가자가 없어요</span>}
          {players.map((p, i) => (
            <span key={i} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-muted px-2.5 text-sm font-medium">
              <span className="size-2.5 rounded-full" style={{ background: p.color }} />
              {p.name}
            </span>
          ))}
          <ParticipantsDialog names={names} onSave={setNames} disabled={running} />
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">당첨</span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={criterion}
            onValueChange={(v) => v && setCriterion(v as Criterion)}
            disabled={running}
          >
            <ToggleGroupItem value="first">1등</ToggleGroupItem>
            <ToggleGroupItem value="last">꼴등</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">카메라</span>
          <ToggleGroup type="single" variant="outline" size="sm" value={cameraMode} onValueChange={(v) => v && setCameraMode(v as CameraMode)}>
            <ToggleGroupItem value="lead">선두</ToggleGroupItem>
            <ToggleGroupItem value="last">꼴찌</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">테마</span>
          <Select value={themeId} onValueChange={(v) => setThemeId(v as ThemeId)}>
            <SelectTrigger size="sm" className="w-28" aria-label="판 테마">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {THEMES.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  <span className="size-3 rounded-sm border" style={{ background: t.board, borderColor: t.frame }} />
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="lg" onClick={() => setFocus(true)}>
            <Maximize2 />
            크게 보기
          </Button>
          <Button size="lg" onClick={start} disabled={running || !enough}>
            <Play />
            {running ? "레이스 진행 중…" : "레이스 시작"}
          </Button>
        </div>
      </div>

      <div className="grid justify-center gap-4 xl:grid-cols-[232px_minmax(0,656px)_200px] xl:items-start">
        <MapPanel
          className="order-2 xl:order-1"
          theme={theme}
          options={mapOptions}
          onChange={setMapOptions}
          minimapRef={minimapRef}
          section={snapshot.section}
          disabled={running}
        />
        {/* 크게 보기에서도 같은 판(캔버스)을 그대로 쓰도록, 감싸는 상자만 화면 전체로 바꾼다 */}
        <div
          className={cn(focus ? "fixed inset-0 z-[60] flex flex-col text-white" : "order-1 flex justify-center xl:order-2")}
          style={focus ? { background: theme.stage } : undefined}
          role={focus ? "dialog" : undefined}
          aria-modal={focus ? true : undefined}
          aria-label={focus ? "구슬 레이스 크게 보기" : undefined}
        >
          {focus && (
            <div className="flex h-14 shrink-0 items-center gap-4 px-4">
              <span className="font-semibold">Marble Race</span>
              <span className="font-mono text-lg tabular-nums">{snapshot.timer}</span>
              <span className="hidden text-sm text-white/60 sm:inline">{criterion === "first" ? "1등이 당첨" : "꼴등이 당첨"}</span>
              <div className="ml-auto flex items-center gap-2">
                <div className="hidden items-center rounded-md bg-white/10 p-0.5 text-sm sm:flex" role="group" aria-label="카메라">
                  {(["lead", "last"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={cameraMode === m}
                      onClick={() => setCameraMode(m)}
                      className={cn("h-8 rounded px-3", cameraMode === m ? "bg-white text-black" : "text-white/70 hover:text-white")}
                    >
                      {m === "lead" ? "선두" : "꼴찌"}
                    </button>
                  ))}
                </div>
                <Button variant="secondary" onClick={start} disabled={running || !enough}>
                  <Play />
                  {running ? "진행 중…" : "레이스 시작"}
                </Button>
                <Button variant="ghost" size="icon" className="text-white hover:bg-white/10 hover:text-white" onClick={() => setFocus(false)} aria-label="크게 보기 닫기">
                  <X />
                </Button>
              </div>
            </div>
          )}
          <div className={focus ? "relative flex min-h-0 flex-1 items-center justify-center px-4 pb-4" : "contents"}>
            <RaceBoard
              className={focus ? "max-w-none" : undefined}
              style={focus ? { width: FOCUS_BOARD_WIDTH } : undefined}
              theme={theme}
              canvasRef={boardRef}
              status={status}
              countdown={countdown}
              closeup={closeup}
              criterion={criterion}
              result={result}
              emptyHint={enough ? null : `참가자를 ${MIN_PLAYERS}명 이상 넣어 주세요`}
              onClose={reset}
              onCopy={copyResult}
              copied={copied}
            />
            {focus && (
              <RankingPanel
                className="absolute top-0 right-4 hidden w-56 bg-card/95 text-card-foreground xl:flex"
                snapshot={snapshot}
                criterion={criterion}
              />
            )}
          </div>
        </div>
        <RankingPanel className="order-3" snapshot={snapshot} criterion={criterion} />
      </div>
      <p className="sr-only" aria-live="polite">
        {status === "finished" && result ? `${criterion === "first" ? "1등" : "꼴등"} 당첨: ${result.name}` : ""}
      </p>
    </div>
  )
}
