"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, BellRing, Plus, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { buzzerApi, describeError } from "@/lib/buzzer/api"
import { normalizeRoomCode } from "@/lib/buzzer/logic"

export default function BuzzerLobbyPage() {
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState("")
  const [codeInput, setCodeInput] = useState("")
  const [joinError, setJoinError] = useState("")

  const handleCreate = async () => {
    setCreating(true)
    setCreateError("")
    try {
      const room = await buzzerApi("host").createRoom()
      router.push(`/collaboration/buzzer/${room.code}/host`)
    } catch (e) {
      setCreateError(describeError(e))
      setCreating(false)
    }
  }

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault()
    const code = normalizeRoomCode(codeInput)
    if (!code) {
      setJoinError("올바른 방 코드가 아닙니다")
      return
    }
    router.push(`/collaboration/buzzer/${code}`)
  }

  return (
    <div className="container mx-auto flex min-h-[80vh] max-w-4xl flex-col items-center justify-center p-4 md:p-8">
      <div className="mb-12 space-y-4 text-center">
        <div className="mb-6 flex justify-center">
          <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <BellRing className="h-10 w-10" />
          </div>
        </div>
        <h1 className="text-4xl font-bold tracking-tight md:text-5xl">Buzzer</h1>
        <p className="mx-auto max-w-2xl text-xl text-muted-foreground">
          퀴즈와 이벤트를 위한 실시간 온라인 부저. 누가 먼저 눌렀는지 서버 시각으로 공정하게 판정합니다.
        </p>
      </div>

      <div className="grid w-full max-w-3xl grid-cols-1 gap-8 md:grid-cols-2">
        <Card className="flex flex-col border-2 shadow-lg shadow-primary/5 transition-colors hover:border-primary/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-2xl">
              <Plus className="h-6 w-6 text-primary" />
              방 만들기
            </CardTitle>
            <CardDescription className="text-base">진행자로 새 방을 만들고 참여 링크를 공유하세요.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-center py-8">
            <ul className="space-y-3 text-sm text-muted-foreground">
              {["진행자 · 전광판 · 참여자 화면", "정답/오답 판정과 점수 기록", "결과 공개 범위와 오답 패널티 설정"].map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <div className="h-1.5 w-1.5 rounded-full bg-primary/70" />
                  {item}
                </li>
              ))}
            </ul>
            {createError && <p className="mt-4 text-sm text-destructive">{createError}</p>}
          </CardContent>
          <CardFooter>
            <Button className="h-auto w-full py-6 text-lg" size="lg" onClick={handleCreate} disabled={creating}>
              {creating ? "방을 만드는 중..." : "방 만들기"}
            </Button>
          </CardFooter>
        </Card>

        <Card className="flex flex-col border shadow-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-2xl">
              <Users className="h-6 w-6 text-secondary-foreground" />
              방 참여
            </CardTitle>
            <CardDescription className="text-base">진행자에게 받은 방 코드나 링크를 입력하세요.</CardDescription>
          </CardHeader>
          <form onSubmit={handleJoin} className="flex flex-1 flex-col">
            <CardContent className="flex flex-1 flex-col justify-center space-y-2 py-8">
              <Label htmlFor="room-code" className="text-base">
                방 코드 또는 링크
              </Label>
              <Input
                id="room-code"
                placeholder="예: K7P2QX"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value)
                  setJoinError("")
                }}
                autoCapitalize="characters"
                autoComplete="off"
                className="h-auto py-6 font-mono text-lg uppercase"
              />
              {joinError && <p className="text-sm text-destructive">{joinError}</p>}
            </CardContent>
            <CardFooter>
              <Button type="submit" variant="secondary" className="group h-auto w-full py-6 text-lg" disabled={!codeInput.trim()}>
                참여하기
                <ArrowRight className="ml-2 h-5 w-5 transition-transform group-hover:translate-x-1" />
              </Button>
            </CardFooter>
          </form>
        </Card>
      </div>
    </div>
  )
}
