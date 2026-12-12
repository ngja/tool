"use client"

import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { usePolling, useWakeLock } from "@/lib/buzzer/hooks"
import { MARKET_BASE_PATH } from "@/lib/game/hidden-market-online"
import { describePartyError, partyApi, partyErrorCode } from "@/lib/game/party/api"
import { isFatalPartyError, stopWhenGone } from "@/lib/game/party/logic"
import type { MarketBoardView } from "@/lib/game/party/types"
import { MarketBigBoard } from "./market-big-board"

const stopOn = (e: unknown) => stopWhenGone(e) || partyErrorCode(e) === "invalid_game"

function Message({ text }: { text: string }) {
  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-[#0b1220] p-6 text-center text-white">
      <p className="text-2xl">{text}</p>
      <Button asChild variant="secondary">
        <Link href={MARKET_BASE_PATH}>숨은 규칙 거래소로 가기</Link>
      </Button>
    </div>
  )
}

function MarketDisplayRoom({ code }: { code: string }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const key = searchParams.get("key")
  const api = useMemo(() => partyApi("display"), [])
  const [registered, setRegistered] = useState(!key)
  const [registerError, setRegisterError] = useState("")
  const [origin, setOrigin] = useState("")

  useEffect(() => {
    setOrigin(window.location.origin) // eslint-disable-line react-hooks/set-state-in-effect -- 브라우저 주소는 마운트 후에만 안다
    if (!key) return
    let cancelled = false
    api
      .registerDisplay(code, key)
      .then(() => {
        if (cancelled) return
        setRegistered(true)
        router.replace(`${MARKET_BASE_PATH}/${code}/display`)
      })
      .catch((e) => !cancelled && setRegisterError(describePartyError(e)))
    return () => {
      cancelled = true
    }
  }, [api, code, key, router])

  // 진행 중 1초, 그 밖 3초. 바뀐 게 없으면 서버가 버전만 돌려준다
  const fetcher = useCallback((known?: number) => api.getMarketBoard(code, known), [api, code])
  const { data: view, error } = usePolling<MarketBoardView>(fetcher, (last) => (last?.board.status === "playing" ? 1000 : 3000), registered, stopOn)
  useWakeLock(!!view && !stopOn(error))

  const errorCode = partyErrorCode(error)
  if (registerError) return <Message text={registerError} />
  if (errorCode === "not_participant") return <Message text="전광판 링크로 열어 주세요. 진행자 화면의 전광판 링크를 쓰면 돼요." />
  if (errorCode === "invalid_game") return <Message text="다른 게임의 방이에요." />
  if (isFatalPartyError(errorCode)) return <Message text={describePartyError(error)} />
  if (!view) return <Message text="방 정보를 불러오는 중..." />

  return <MarketBigBoard board={view.board} code={code} joinUrl={origin ? `${origin}${MARKET_BASE_PATH}/${code}` : ""} />
}

/** 숨은 규칙 거래소 전광판 */
export function MarketDisplayPage({ code }: { code: string }) {
  return (
    <Suspense fallback={<Message text="불러오는 중..." />}>
      <MarketDisplayRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
