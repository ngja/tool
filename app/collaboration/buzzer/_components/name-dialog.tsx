"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

export const BUZZER_NAME_KEY = "buzzer-name"

type NameDialogProps = {
  open: boolean
  defaultName: string
  error: string
  pending: boolean
  onSubmit: (name: string) => void
}

/** 참여자 이름 입력 (닫기 버튼 없음: 이름을 정해야 입장할 수 있다) */
export function NameDialog({ open, defaultName, error, pending, onSubmit }: NameDialogProps) {
  const [name, setName] = useState(defaultName)

  return (
    <Dialog open={open}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>부저 방에 입장</DialogTitle>
          <DialogDescription>진행자와 전광판에 표시될 이름을 입력하세요. (1~20자)</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) onSubmit(name.trim())
          }}
          className="space-y-2"
        >
          <div className="flex items-center gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="이름"
              maxLength={20}
              autoFocus
              className="h-12 text-lg"
            />
            <Button type="submit" size="lg" className="h-12" disabled={!name.trim() || pending}>
              {pending ? "입장 중..." : "입장"}
            </Button>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </form>
      </DialogContent>
    </Dialog>
  )
}
