"use client"

import { use } from "react"
import { IceParticipantPage } from "../_components/ice-participant-room"

export default function IceParticipantRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <IceParticipantPage code={code} />
}
