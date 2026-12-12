"use client"

import { use } from "react"
import { MarketDisplayPage } from "../../_components/market-display-room"

export default function MarketDisplayRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <MarketDisplayPage code={code} />
}
