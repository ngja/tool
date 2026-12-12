"use client"

import { use } from "react"
import { PartyDisplayPage } from "../../../_party/display-room"
import { rectAdapter } from "../../_components/adapter"

export default function RectDisplayPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return <PartyDisplayPage adapter={rectAdapter} code={code} />
}
