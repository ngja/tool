"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { DoorClosed } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { describePartyError } from "@/lib/game/party/api"

/** 진행자 방 설정: 게임 페이지의 열린 방 목록에 공개할지 */
export function ListedSwitch({ listed, disabled, onChange }: { listed: boolean; disabled?: boolean; onChange: (listed: boolean) => void }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="room-listed">열린 방 목록에 공개</Label>
        <Switch id="room-listed" checked={listed} disabled={disabled} onCheckedChange={onChange} />
      </div>
      <p className="text-xs text-muted-foreground">
        {listed ? "게임 페이지의 열린 방 목록에 보여서 누구나 들어올 수 있어요." : "목록에 보이지 않아요. 방 코드나 QR을 받은 사람만 들어와요."}
      </p>
    </div>
  )
}

/** 진행자 방 설정: 방 닫기(확인 뒤 닫고 게임 페이지로) */
export function CloseRoomButton({ code, basePath, onClose }: { code: string; basePath: string; onClose: () => Promise<unknown> }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")

  const close = async () => {
    setPending(true)
    setError("")
    try {
      await onClose()
      router.push(basePath)
    } catch (e) {
      setError(describePartyError(e))
      setPending(false)
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => setOpen(true)}>
        <DoorClosed />
        방 닫기
      </Button>
      <Dialog open={open} onOpenChange={(v) => !pending && setOpen(v)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>방 닫기</DialogTitle>
            <DialogDescription>{code} 방을 닫을까요? 참가자 화면에 방이 닫혔다고 나오고, 다시 열 수 없어요.</DialogDescription>
          </DialogHeader>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              취소
            </Button>
            <Button variant="destructive" onClick={close} disabled={pending}>
              {pending ? "닫는 중..." : "닫기"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
