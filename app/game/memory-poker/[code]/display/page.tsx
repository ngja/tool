"use client"

import { use } from "react"
import { PokerDisplayPage } from "../../_components/poker-display-room"

export default function PokerDisplayRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <PokerDisplayPage code={code} />
}
