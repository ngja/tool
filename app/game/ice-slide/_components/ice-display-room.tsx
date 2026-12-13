"use client"

// 얼음판 대소동 전광판 화면 래퍼: ?key= 로 전광판 등록, 보드 폴링, 마감 tick, 화면 꺼짐 방지, 오류 문구
import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { usePolling, useWakeLock } from "@/lib/buzzer/hooks"
import { ICE_BASE_PATH } from "@/lib/game/ice-slide-online"
import { describePartyError, partyApi, partyErrorCode } from "@/lib/game/party/api"
import { isFatalPartyError, stopWhenGone } from "@/lib/game/party/logic"
import type { IceBoardView } from "@/lib/game/party/types"
import { IceBigBoard } from "./ice-big-board"
import { useDeadlineTick } from "./use-deadline-tick"

const stopOn = (e: unknown) => stopWhenGone(e) || partyErrorCode(e) === "invalid_game"

function Message({ text }: { text: string }) {
  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-[#0b1220] p-6 text-center text-white">
      <p className="text-2xl">{text}</p>
      <Button asChild variant="secondary">
        <Link href={ICE_BASE_PATH}>얼음판 대소동으로 가기</Link>
      </Button>
    </div>
  )
}

function IceDisplayRoom({ code }: { code: string }) {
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
        router.replace(`${ICE_BASE_PATH}/${code}/display`)
      })
      .catch((e) => !cancelled && setRegisterError(describePartyError(e)))
    return () => {
      cancelled = true
    }
  }, [api, code, key, router])

  // 진행 중 0.7초(시연 이동을 바로 보여 주려고), 그 밖 3초. 바뀐 게 없으면 서버가 버전만 돌려준다
  const fetcher = useCallback((known?: number) => api.getIceBoard(code, known), [api, code])
  const { data: view, error, refresh } = usePolling<IceBoardView>(fetcher, (last) => (last?.board.status === "playing" ? 700 : 3000), registered, stopOn)
  useWakeLock(!!view && !stopOn(error))
  // 진행자 탭이 백그라운드여도 입찰·시연 마감이 지나가게 전광판도 tick 한다
  useDeadlineTick(api, code, view?.board.status === "playing" ? view.board.round : null, refresh)

  const errorCode = partyErrorCode(error)
  if (registerError) return <Message text={registerError} />
  if (errorCode === "not_participant") return <Message text="전광판 링크로 열어 주세요. 진행자 화면의 전광판 링크를 쓰면 돼요." />
  if (errorCode === "invalid_game") return <Message text="다른 게임의 방이에요." />
  if (isFatalPartyError(errorCode)) return <Message text={describePartyError(error)} />
  if (!view) return <Message text="방 정보를 불러오는 중..." />

  return <IceBigBoard board={view.board} code={code} autoReplay joinUrl={origin ? `${origin}${ICE_BASE_PATH}/${code}` : ""} />
}

/** 얼음판 대소동 전광판 */
export function IceDisplayPage({ code }: { code: string }) {
  return (
    <Suspense fallback={<Message text="불러오는 중..." />}>
      <IceDisplayRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
