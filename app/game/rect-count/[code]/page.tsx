"use client"

import { use } from "react"
import { PartyParticipantPage } from "../../_party/participant-room"
import { rectAdapter } from "../_components/adapter"

export default function RectParticipantPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <PartyParticipantPage adapter={rectAdapter} code={code} />
}
