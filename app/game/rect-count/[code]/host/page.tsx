"use client"

import { use } from "react"
import { PartyHostPage } from "../../../_party/host-room"
import { rectAdapter } from "../../_components/adapter"

export default function RectHostPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <PartyHostPage adapter={rectAdapter} code={code} />
}
