"use client"

import { use } from "react"
import { FlagHostPage } from "../../_components/flag-host-room"

export default function FlagHostRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <FlagHostPage code={code} />
}
