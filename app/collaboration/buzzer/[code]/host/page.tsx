"use client"

import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Check, Copy, Lock, Monitor, Play, SkipForward, Users } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { BuzzerError, buzzerApi, describeError, type HostLinks } from "@/lib/buzzer/api"
import { usePolling } from "@/lib/buzzer/hooks"
import { broadcastCooldownLeft, isFatalRoomError, pollInterval } from "@/lib/buzzer/logic"
import type { RoundStatus } from "@/lib/buzzer/types"
import { BuzzList } from "../../_components/buzz-list"
import { HostSettings } from "../../_components/host-settings"
import { JoinQr } from "../../_components/join-qr"
import { Scoreboard } from "../../_components/scoreboard"

const STATUS_LABEL: Record<RoundStatus, string> = { locked: "대기", open: "접수 중", closed: "마감" }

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

function CopyRow({ label, url, icon }: { label: string; url: string; icon: React.ReactNode }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-2">
      <span className="flex w-20 shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
        {icon}
        {label}
      </span>
      <code className="flex-1 truncate rounded bg-muted px-2 py-1 text-xs">{url}</code>
      <Button
        size="icon"
        variant="outline"
        className="h-8 w-8 shrink-0"
        aria-label={`${label} 복사`}
        onClick={async () => {
          await copyText(url)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
      </Button>
    </div>
  )
}

function HostRoom({ code }: { code: string }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const secret = searchParams.get("key")
  const api = useMemo(() => buzzerApi("host"), [])

  const [claimed, setClaimed] = useState(!secret)
  const [claimError, setClaimError] = useState("")
  const [actionError, setActionError] = useState("")
  const [busy, setBusy] = useState(false)
  const [links, setLinks] = useState<HostLinks | null>(null)
  const [origin, setOrigin] = useState("")

  // ?key= 로 들어오면 진행자 권한을 가져온 뒤 주소에서 key 를 지운다
  useEffect(() => {
    if (!secret) return
    let cancelled = false
    api
      .claimHost(code, secret)
      .then(() => {
        if (cancelled) return
        setClaimed(true)
        router.replace(`/collaboration/buzzer/${code}/host`)
      })
      .catch((e) => !cancelled && setClaimError(describeError(e)))
    return () => {
      cancelled = true
    }
  }, [api, code, secret, router])

  const fetcher = useCallback((known?: number) => api.getRoomView(code, known), [api, code])
  const { data: view, error, refresh } = usePolling(fetcher, (last) => pollInterval(last?.round ?? null), claimed)

  const isHost = !!view && !(error instanceof BuzzerError && error.code === "not_host")
  useEffect(() => {
    if (!isHost || links) return
    let cancelled = false
    api
      .getHostLinks(code)
      .then((l) => {
        if (cancelled) return
        setLinks(l)
        setOrigin(window.location.origin)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [api, code, isHost, links])

  // 방 전체 신호(1+N 메시지)를 보내는 조작은 1초 간격을 둔다. 빨리 누르면 기다렸다가 보낸다.
  const lastBroadcastRef = useRef<number | null>(null)
  const run = async (action: () => Promise<unknown>, broadcast = true) => {
    setBusy(true)
    setActionError("")
    try {
      if (broadcast) {
        const wait = broadcastCooldownLeft(lastBroadcastRef.current, Date.now())
        if (wait > 0) await new Promise((r) => setTimeout(r, wait))
        lastBroadcastRef.current = Date.now()
      }
      await action()
    } catch (e) {
      setActionError(describeError(e))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const errorCode = error instanceof BuzzerError ? error.code : null
  if (claimError || isFatalRoomError(errorCode)) {
    const message =
      claimError ||
      (errorCode === "not_host"
        ? "진행자 권한이 없습니다. 다른 기기에서 진행자 링크를 열었다면 그 기기에서 진행해 주세요."
        : describeError(error))
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">{message}</p>
        <Button asChild variant="outline">
          <Link href="/collaboration/buzzer">부저 로비로 가기</Link>
        </Button>
      </div>
    )
  }

  if (!view) {
    return <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">방 정보를 불러오는 중...</div>
  }

  const { round } = view
  const settings = view.room.settings
  const status = round.status
  const joinUrl = `${origin}/collaboration/buzzer/${code}`

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">진행자</h1>
          <Badge variant="outline" className="font-mono text-base">
            {code}
          </Badge>
          <Badge variant={status === "open" ? "default" : "secondary"}>
            라운드 {round.number} · {STATUS_LABEL[status]}
          </Badge>
        </div>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Users className="h-4 w-4" />
          {view.participant_count} / {settings.max_participants}명
        </span>
      </div>

      {(actionError || (!!error && !isFatalRoomError(errorCode))) && (
        <p className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {actionError || "서버와 연결이 불안정합니다. 잠시 후 자동으로 다시 시도합니다."}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Card>
            <CardContent className="grid grid-cols-3 gap-2 pt-6">
              <Button size="lg" className="h-14" disabled={busy || status !== "locked"} onClick={() => run(() => api.openRound(code))}>
                <Play className="h-5 w-5" />
                부저 열기
              </Button>
              <Button size="lg" variant="secondary" className="h-14" disabled={busy || status !== "open"} onClick={() => run(() => api.closeRound(code))}>
                <Lock className="h-5 w-5" />
                접수 마감
              </Button>
              <Button size="lg" variant="outline" className="h-14" disabled={busy || status === "locked"} onClick={() => run(() => api.nextRound(code))}>
                <SkipForward className="h-5 w-5" />
                다음 라운드
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>누른 순서</CardTitle>
              <CardDescription>
                {round.winner_participant_id
                  ? "정답자가 나왔습니다. 다음 라운드로 넘어가세요."
                  : round.finished_at
                    ? "라운드가 끝났습니다."
                    : "차례인 사람의 답을 듣고 정답/오답을 눌러 주세요."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <BuzzList
                buzzes={view.buzzes}
                currentTurnId={round.current_turn_participant_id}
                judgeDisabled={busy || !!round.finished_at}
                onJudge={round.finished_at ? undefined : (b, correct) => run(() => api.judge(b.id, correct))}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>참여자 · 점수</CardTitle>
            </CardHeader>
            <CardContent>
              <Scoreboard
                participants={view.participants}
                showScores={settings.scoring_enabled}
                onAdjust={settings.scoring_enabled ? (p, delta) => run(() => api.adjustScore(p.id, delta), false) : undefined}
                onKick={(p) => run(() => api.kick(p.id))}
                onClearPenalty={(p) => run(() => api.clearPenalty(p.id), false)}
              />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>참여 링크</CardTitle>
              <CardDescription>QR을 찍거나 방 코드 {code} 를 입력해 들어옵니다.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {origin && (
                <div className="flex justify-center">
                  <JoinQr url={joinUrl} size={160} />
                </div>
              )}
              {links && origin && (
                <div className="space-y-2">
                  <CopyRow label="참여자" url={joinUrl} icon={<Users className="h-4 w-4" />} />
                  <CopyRow
                    label="전광판"
                    url={`${origin}/collaboration/buzzer/${code}/display?key=${links.display_key}`}
                    icon={<Monitor className="h-4 w-4" />}
                  />
                  <CopyRow
                    label="진행자"
                    url={`${origin}/collaboration/buzzer/${code}/host?key=${links.host_secret}`}
                    icon={<Lock className="h-4 w-4" />}
                  />
                  <p className="text-xs text-muted-foreground">진행자 링크를 연 기기가 진행자가 됩니다. 다른 사람에게 공유하지 마세요.</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>설정</CardTitle>
            </CardHeader>
            <CardContent>
              <HostSettings
                settings={settings}
                disabled={busy}
                onChange={(partial) => run(() => api.updateSettings(code, partial))}
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

export default function BuzzerHostPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return (
    <Suspense fallback={<div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">불러오는 중...</div>}>
      <HostRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
