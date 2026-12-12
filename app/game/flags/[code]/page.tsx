"use client"

import { use } from "react"
import { FlagParticipantPage } from "../_components/flag-participant-room"

export default function FlagParticipantRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <FlagParticipantPage code={code} />
}
