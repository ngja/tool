"use client"

import { use } from "react"
import { MarketParticipantPage } from "../_components/market-participant-room"

export default function MarketParticipantRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <MarketParticipantPage code={code} />
}
