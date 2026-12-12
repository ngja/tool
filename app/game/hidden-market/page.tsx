"use client"

import { Lock, Timer, TrendingUp, Trophy } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { MARKET_BASE_PATH } from "@/lib/game/hidden-market-online"
import { OnlineCard } from "../_party/online-card"

const FEATURES = [
  { icon: TrendingUp, title: "숨은 규칙 추리", text: "8개 종목마다 주가가 움직이는 규칙이 하나씩 있어요. 방마다 규칙이 새로 정해져요." },
  { icon: Timer, title: "라운드마다 매매", text: "현재가로 1주 단위로 사고팔아요. 거래는 2초에 한 번, 주가는 라운드가 바뀔 때만 움직여요." },
  { icon: Lock, title: "한 번뿐인 시크릿", text: "한 종목의 가격과 매매 현황을 두 라운드 동안 가릴 수 있어요." },
  { icon: Trophy, title: "자산 순위", text: "마지막에 현금과 주식(최종가)을 합친 자산이 가장 많은 사람이 이겨요." },
]

export default function HiddenMarketPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Hidden Market</h1>
        <p className="text-muted-foreground">숨은 규칙 거래소 · 주가의 숨은 규칙을 추리하며 사고팔아 가장 큰 자산을 만드세요</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <Card key={title}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Icon className="h-4 w-4 text-primary" />
                    {title}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground">{text}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>게임 방법</CardTitle>
              <CardDescription>온라인 방에서 진행자 1명(플레이하지 않음)과 참가자들이 휴대폰으로 해요</CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
                <li>모든 종목은 10,000원에서 시작하고 100원 밑으로는 내려가지 않아요. 각자 현금 100,000원으로 시작해요.</li>
                <li>라운드 수(8·12·16)와 라운드 시간(1~3분)은 진행자가 정해요. 12라운드 × 2분이면 30~40분쯤 걸려요.</li>
                <li>라운드 중에는 언제든 사고팔 수 있어요(2초에 한 번). 같은 주식을 사고팔기를 반복하면 매수량·매도량이 모두 늘어나요.</li>
                <li>라운드가 끝나면 규칙대로 주가가 바뀌고, 종목별 매수·매도량, 보유 총량, 각자의 자산과 순위가 공개돼요.</li>
                <li>규칙은 처음에 대부분 빈칸이고 정해진 라운드마다 채워져요. 빈칸은 글자 수만큼 네모 칸으로 보여서 글자 수로 추리할 수 있어요. 주황색 칸은 다음에 열릴 부분이에요.</li>
                <li>시크릿은 한 게임에 한 번, 한 종목에 써요. 다음 두 라운드 동안 그 종목의 가격·매매 현황·보유 총량이 가려지고, 그동안 자산 금액도 가려져요(순위는 보여요). 마지막 라운드에는 쓸 수 없어요.</li>
                <li>마지막 라운드가 끝나면 현금 + 보유 주식 × 최종가로 순위를 정하고, 모든 규칙을 공개해요.</li>
              </ol>
            </CardContent>
          </Card>
        </div>

        <OnlineCard game="stock" basePath={MARKET_BASE_PATH} />
      </div>
    </div>
  )
}
