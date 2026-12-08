"use client"

import { useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import type { DisplayMode, RoomSettings } from "@/lib/buzzer/types"

type HostSettingsProps = {
  settings: RoomSettings
  disabled?: boolean
  onChange: (partial: Partial<RoomSettings>) => void
}

type BooleanKey = "send_results_to_participants" | "scoring_enabled" | "pass_on_wrong" | "penalty_enabled"

const TOGGLES: { key: BooleanKey; label: string; description: string }[] = [
  { key: "send_results_to_participants", label: "참여자에게 결과 보내기", description: "끄면 참여자 화면에 순위와 결과가 보이지 않습니다" },
  { key: "scoring_enabled", label: "점수 기록", description: "정답 판정 시 1점을 더합니다" },
  { key: "pass_on_wrong", label: "오답 시 다음 사람에게 차례", description: "끄면 오답 후 차례가 비어 있습니다" },
  { key: "penalty_enabled", label: "오답 패널티", description: "오답자는 정해진 시간 동안 부저를 누를 수 없습니다" },
]

/** 숫자 입력: 입력 중에는 자유롭게, 포커스를 떠날 때 범위 안이면 저장한다 */
function NumberSetting({
  id,
  label,
  value,
  min,
  max,
  suffix,
  disabled,
  onCommit,
}: {
  id: string
  label: string
  value: number
  min: number
  max: number
  suffix: string
  disabled?: boolean
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const n = Number(draft)
    setDraft(null)
    if (Number.isInteger(n) && n >= min && n <= max && n !== value) onCommit(n)
  }
  return (
    <div className="flex items-center justify-between gap-4">
      <Label htmlFor={id} className="font-normal">
        {label}
        <span className="ml-1 text-xs text-muted-foreground">
          ({min}~{max})
        </span>
      </Label>
      <div className="flex items-center gap-1">
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={draft ?? String(value)}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          className="h-8 w-20 text-right"
        />
        <span className="text-sm text-muted-foreground">{suffix}</span>
      </div>
    </div>
  )
}

export function HostSettings({ settings, disabled, onChange }: HostSettingsProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <Label className="font-normal">전광판·참여자 표시</Label>
        <Select
          value={settings.display_mode}
          disabled={disabled}
          onValueChange={(v) => onChange({ display_mode: v as DisplayMode })}
        >
          <SelectTrigger className="h-8 w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="full_order">전체 순서</SelectItem>
            <SelectItem value="first_only">1등만</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {TOGGLES.map((t) => (
        <div key={t.key} className="flex items-start justify-between gap-4">
          <Label htmlFor={`setting-${t.key}`} className="flex flex-col items-start gap-0.5 font-normal">
            {t.label}
            <span className="text-xs text-muted-foreground">{t.description}</span>
          </Label>
          <Switch
            id={`setting-${t.key}`}
            checked={settings[t.key]}
            disabled={disabled}
            onCheckedChange={(checked) => onChange({ [t.key]: checked })}
          />
        </div>
      ))}

      {settings.penalty_enabled && (
        <NumberSetting
          id="setting-penalty-seconds"
          label="패널티 시간"
          value={settings.penalty_seconds}
          min={5}
          max={300}
          suffix="초"
          disabled={disabled}
          onCommit={(n) => onChange({ penalty_seconds: n })}
        />
      )}

      <NumberSetting
        id="setting-max-participants"
        label="최대 참여 인원"
        value={settings.max_participants}
        min={1}
        max={50}
        suffix="명"
        disabled={disabled}
        onCommit={(n) => onChange({ max_participants: n })}
      />
    </div>
  )
}
