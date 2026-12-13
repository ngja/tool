"use client"

import { use } from "react"
import { IceDisplayPage } from "../../_components/ice-display-room"

export default function IceDisplayRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <IceDisplayPage code={code} />
}
