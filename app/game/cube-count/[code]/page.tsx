"use client"

import { use } from "react"
import { PartyParticipantPage } from "../../_party/participant-room"
import { cubeAdapter } from "../_components/adapter"

export default function CubeParticipantPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <PartyParticipantPage adapter={cubeAdapter} code={code} />
}
