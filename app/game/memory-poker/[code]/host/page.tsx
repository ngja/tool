"use client"

import { use } from "react"
import { PokerHostPage } from "../../_components/poker-host-room"

export default function PokerHostRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <PokerHostPage code={code} />
}
