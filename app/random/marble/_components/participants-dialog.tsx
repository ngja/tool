"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { MAX_PLAYERS, MIN_PLAYERS } from "@/lib/marble/engine"

export const MAX_NAME_LENGTH = 12

/** 한 줄에 한 명. 빈 줄은 빼고, 이름은 앞뒤 공백을 지우고 12자까지 */
export function parseNames(text: string) {
  return text
    .split("\n")
    .map((s) => s.trim().slice(0, MAX_NAME_LENGTH))
    .filter(Boolean)
}

export function ParticipantsDialog({ names, onSave, disabled }: { names: string[]; onSave: (names: string[]) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const parsed = parseNames(text)
  const error =
    parsed.length < MIN_PLAYERS
      ? `${MIN_PLAYERS}명 이상 넣어 주세요`
      : parsed.length > MAX_PLAYERS
        ? `${MAX_PLAYERS}명까지 넣을 수 있어요`
        : null

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setText(names.join("\n"))
        setOpen(o)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-7 rounded-full border-dashed" disabled={disabled}>
          {names.length ? "편집" : "참가자 넣기"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>참가자</DialogTitle>
          <DialogDescription>
            한 줄에 한 명씩, {MIN_PLAYERS}~{MAX_PLAYERS}명. 구슬 색은 순서대로 정해져요.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="marble-names">참가자</Label>
          <Textarea id="marble-names" rows={10} value={text} onChange={(e) => setText(e.target.value)} className="resize-none" />
          <span className={error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{error ?? `${parsed.length}명`}</span>
        </div>
        <DialogFooter>
          <Button
            disabled={!!error}
            onClick={() => {
              onSave(parsed)
              setOpen(false)
            }}
          >
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
