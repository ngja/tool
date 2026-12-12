"use client"

import { use } from "react"
import { PartyHostPage } from "../../../_party/host-room"
import { cubeAdapter } from "../../_components/adapter"

export default function CubeHostPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <PartyHostPage adapter={cubeAdapter} code={code} />
}
