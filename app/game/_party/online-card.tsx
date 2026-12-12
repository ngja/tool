"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, Wifi } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { describePartyError, partyApi } from "@/lib/game/party/api"
import { normalizePartyRoomCode } from "@/lib/game/party/logic"
import type { PartyGameId } from "@/lib/game/party/types"
import { RoomLobby } from "./room-lobby"

/** 온라인 방 만들기 / 방 코드로 참여 / 열린 방 목록 */
export function OnlineCard({ game, basePath }: { game: PartyGameId; basePath: string }) {
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState("")
  const [codeInput, setCodeInput] = useState("")
  const [joinError, setJoinError] = useState("")

  const create = async () => {
    setCreating(true)
    setCreateError("")
    try {
      const room = await partyApi("host").createRoom(game)
      router.push(`${basePath}/${room.code}/host`)
    } catch (e) {
      setCreateError(describePartyError(e))
      setCreating(false)
    }
  }

  const join = (e: React.FormEvent) => {
    e.preventDefault()
    const code = normalizePartyRoomCode(codeInput)
    if (!code) {
      setJoinError("올바른 방 코드가 아닙니다")
      return
    }
    router.push(`${basePath}/${code}`)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Wifi className="size-4" />
          온라인으로 함께하기
        </CardTitle>
        <CardDescription>방을 만들면 참가자가 각자 휴대폰으로 접속해 답을 내요</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button className="w-full" onClick={create} disabled={creating}>
          {creating ? "방을 만드는 중..." : "방 만들기 (진행자)"}
        </Button>
        {createError && <p className="text-sm text-destructive">{createError}</p>}
        <form onSubmit={join} className="flex gap-2">
          <Input
            placeholder="방 코드 (예: K7P2QX)"
            value={codeInput}
            onChange={(e) => {
              setCodeInput(e.target.value)
              setJoinError("")
            }}
            autoCapitalize="characters"
            autoComplete="off"
            className="font-mono uppercase"
            aria-label="방 코드 또는 링크"
          />
          <Button type="submit" variant="outline" disabled={!codeInput.trim()}>
            참여
            <ArrowRight />
          </Button>
        </form>
        {joinError && <p className="text-sm text-destructive">{joinError}</p>}
        <RoomLobby game={game} basePath={basePath} />
      </CardContent>
    </Card>
  )
}
