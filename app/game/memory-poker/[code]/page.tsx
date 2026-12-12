"use client"

import { use } from "react"
import { PokerParticipantPage } from "../_components/poker-participant-room"

export default function PokerParticipantRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <PokerParticipantPage code={code} />
}
