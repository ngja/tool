"use client"

import { use } from "react"
import { IceHostPage } from "../../_components/ice-host-room"

export default function IceHostRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <IceHostPage code={code} />
}
