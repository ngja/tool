"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { DoorClosed, Lock, Users } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { describePartyError, listPartyRooms, partyApi } from "@/lib/game/party/api"
import { formatAgo, lobbyStatus } from "@/lib/game/party/lobby"
import type { PartyGameId, PartyLobbyRoom } from "@/lib/game/party/types"

const REFRESH_MS = 5000

/** 게임 페이지의 열린 방 목록: 누구나 참여, 내 방은 진행자로 열기·닫기 */
export function RoomLobby({ game, basePath }: { game: PartyGameId; basePath: string }) {
  const [rooms, setRooms] = useState<PartyLobbyRoom[] | null>(null)
  const [error, setError] = useState("")
  const [now, setNow] = useState(() => Date.now())
  const [closeTarget, setCloseTarget] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)

  const load = useCallback(async () => {
    try {
      setRooms(await listPartyRooms(game))
      setError("")
    } catch (e) {
      setError(describePartyError(e))
    } finally {
      setNow(Date.now())
    }
  }, [game])

  // 5초마다 새로 불러온다. 탭이 안 보이면 건너뛰고, 다시 보이면 바로 한 번
  useEffect(() => {
    void load() // eslint-disable-line react-hooks/set-state-in-effect -- 외부(서버) 목록을 불러와 맞춘다
    const id = setInterval(() => {
      if (document.visibilityState !== "hidden") void load()
    }, REFRESH_MS)
    const onVisible = () => document.visibilityState === "visible" && void load()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [load])

  const close = async () => {
    if (!closeTarget) return
    setClosing(true)
    try {
      await partyApi("host").closeRoom(closeTarget)
      setCloseTarget(null)
      await load()
    } catch (e) {
      setError(describePartyError(e))
      setCloseTarget(null)
    } finally {
      setClosing(false)
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">열린 방</p>
      {rooms === null ? (
        <p className="py-3 text-center text-sm text-muted-foreground">{error ? error : "불러오는 중..."}</p>
      ) : rooms.length === 0 ? (
        <p className="rounded-md border border-dashed py-4 text-center text-sm text-muted-foreground">열린 방이 없어요. 방을 만들어 보세요</p>
      ) : (
        <ul className="max-h-80 space-y-1.5 overflow-auto">
          {rooms.map((r) => {
            const full = r.participant_count >= r.max_participants
            return (
              <li key={r.code} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border px-3 py-2", r.mine && "border-primary/40 bg-primary/5")}>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-semibold tracking-wider">{r.code}</span>
                    {r.mine && <Badge variant="secondary">내 방</Badge>}
                    {r.mine && !r.listed && (
                      <Badge variant="outline" className="gap-1">
                        <Lock className="size-3" />
                        비공개
                      </Badge>
                    )}
                  </div>
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <span>{lobbyStatus(r)}</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Users className="size-3" />
                      {full ? "가득 참" : `${r.participant_count}명`}
                    </span>
                    <span>{formatAgo(r.last_active_at, now)}</span>
                  </p>
                </div>
                {r.mine ? (
                  <div className="flex gap-1.5">
                    <Button asChild size="sm" variant="outline">
                      <Link href={`${basePath}/${r.code}/host`}>진행자로 열기</Link>
                    </Button>
                    <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setCloseTarget(r.code)}>
                      <DoorClosed />
                      닫기
                    </Button>
                  </div>
                ) : full ? (
                  <Button size="sm" variant="outline" disabled>
                    참여
                  </Button>
                ) : (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`${basePath}/${r.code}`}>참여</Link>
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {rooms !== null && error && <p className="text-xs text-destructive">{error} · 잠시 후 다시 불러와요</p>}

      <Dialog open={!!closeTarget} onOpenChange={(open) => !open && !closing && setCloseTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>방 닫기</DialogTitle>
            <DialogDescription>
              {closeTarget} 방을 닫을까요? 참가자 화면에 방이 닫혔다고 나오고, 다시 열 수 없어요.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseTarget(null)} disabled={closing}>
              취소
            </Button>
            <Button variant="destructive" onClick={close} disabled={closing}>
              {closing ? "닫는 중..." : "닫기"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
