"use client"

import { useState, type ReactNode } from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"

export async function copyText(text: string) {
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

/** 이름 · 주소 · 복사 버튼 한 줄 */
export function CopyRow({ label, url, icon }: { label: string; url: string; icon?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-2">
      <span className="flex w-20 shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
        {icon}
        {label}
      </span>
      <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 text-xs" title={url}>
        {url}
      </code>
      <Button
        size="icon"
        variant="outline"
        className="size-8 shrink-0"
        aria-label={`${label} 링크 복사`}
        onClick={async () => {
          await copyText(url)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? <Check className="size-4 text-emerald-500" /> : <Copy className="size-4" />}
      </Button>
    </div>
  )
}
