"use client"

import { use } from "react"
import { PartyDisplayPage } from "../../../_party/display-room"
import { cubeAdapter } from "../../_components/adapter"

export default function CubeDisplayPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <PartyDisplayPage adapter={cubeAdapter} code={code} />
}
