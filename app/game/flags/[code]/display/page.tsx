"use client"

import { use } from "react"
import { FlagDisplayPage } from "../../_components/flag-display-room"

export default function FlagDisplayRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <FlagDisplayPage code={code} />
}
