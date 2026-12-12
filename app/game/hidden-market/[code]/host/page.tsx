"use client"

import { use } from "react"
import { MarketHostPage } from "../../_components/market-host-room"

export default function MarketHostRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <MarketHostPage code={code} />
}
