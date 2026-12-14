"use client"

import { Footprints, Shuffle, Snowflake, Smartphone, Sparkles, Timer, Trophy } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SOLVE_MAX_DEPTH } from "@/lib/game/ice-slide"
import { ICE_BASE_PATH } from "@/lib/game/ice-slide-online"
import { OnlineCard } from "../_party/online-card"

const FEATURES = [
  { icon: Snowflake, title: "미끄러지는 이동", text: "동물은 벽이나 다른 동물에 부딪힐 때까지 멈추지 못해요. 목표 칸에 멈춰야 도착이에요." },
  { icon: Timer, title: "1분 입찰", text: "몇 번 만에 갈 수 있는지 외쳐요. 더 적은 수가 나오면 타이머가 다시 60초로 돌아가요." },
  { icon: Smartphone, title: "내 폰으로 시연", text: "가장 적게 부른 사람이 자기 휴대폰으로 직접 움직여 보여 줘요. 되돌리기도 돼요." },
  { icon: Trophy, title: "최단 해 공개", text: "더 짧은 해가 있었으면 결과 화면에서 경로를 재생해 알려 줘요." },
  { icon: Shuffle, title: "특수 타일", text: "진행자가 라운드마다 눈더미·썰매 경사판·얼음굴을 켜면 새 자리에 놓여 길이 달라져요." },
  { icon: Sparkles, title: "최단 해 보너스", text: "보너스 라운드에서 최단 해와 같은 횟수로 성공하면 1점을 더 받아요." },
]

export default function IceSlidePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Ice Slide</h1>
        <p className="text-muted-foreground">얼음판 대소동 · 빙판 위 동물들을 가장 적은 횟수로 목표까지 미끄러뜨리세요</p>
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
              <CardTitle className="flex items-center gap-2">
                <Footprints className="h-4 w-4" />
                게임 방법
              </CardTitle>
              <CardDescription>온라인 방에서 진행자 1명(플레이하지 않음)과 참가자들이 휴대폰으로 해요</CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
                <li>16×16 빙판에 여우, 개구리, 펭귄, 병아리 4마리가 있어요. 동물을 한 방향으로 움직이면 벽, 가운데 이글루, 다른 동물에 막힐 때까지 미끄러져요. 목표가 아닌 동물을 움직여도 횟수에 들어가요.</li>
                <li>라운드마다 목표(색과 모양)가 하나 공개돼요. 그 색 동물(무지개 목표는 아무 동물)이 목표 칸에 멈추면 도착이에요. 지나가기만 하면 아니에요.</li>
                <li>모두 머릿속으로 풀어 보고 &quot;N번 만에 갈 수 있다&quot;를 입찰해요. 첫 입찰부터 60초 타이머가 돌고, 더 적은 수가 나오면 다시 60초로 돌아가요. 입찰은 낮추기만 할 수 있어요.</li>
                <li>타이머가 끝나면 가장 적게 부른 사람(같으면 먼저 부른 사람)이 3초 준비 뒤 60초 안에 자기 휴대폰으로 시연해요. 입찰한 횟수 안에 도착하면 그 순간 성공이에요. 되돌리기는 마지막 이동을 하나씩 취소해요.</li>
                <li>시간이 끝나거나 포기하면 동물이 라운드 시작 위치로 돌아가고 다음 입찰자가 시연해요. 성공하면 그 목표를 얻어요. 아무도 성공하지 못하면 목표는 버려지고, {SOLVE_MAX_DEPTH}번 안에 풀리는 해답이 있으면 그 최적해를 보여 줘요.</li>
                <li>진행자는 입찰 중 &quot;입찰 마감&quot;으로 바로 시연으로 넘길 수 있어요. 위치 모드는 이어가기(앞 라운드가 끝난 위치에서 시작) 또는 매 라운드 무작위 중에서 골라요.</li>
                <li>
                  진행자는 라운드마다 특수 타일 개수(눈더미 최대 4개, 썰매 경사판 최대 3개, 얼음굴 최대 2쌍)를 정할 수 있고, 켜진 라운드마다 새 자리에 놓여요. 눈더미에 들어가면 거기서
                  멈춰요. 경사판에서는 판 모양(／·＼)대로 90° 꺾여 계속 미끄러지고, 꺾인 앞이 막혀 있으면 판 앞 칸에서 멈춰요. 판과 같은 색 동물에게는 그냥 얼음이에요. 얼음굴에
                  들어가면 같은 번호 굴로 나와 같은 방향으로 계속 가요(반대쪽 굴에 동물이 있으면 굴 앞 칸에서 멈춤). 타일 칸에서 출발할 때는 그냥 미끄러져요.
                </li>
                <li>최단 해 보너스가 켜진 라운드에서 최단 해와 같은 횟수로 성공하면 1점을 더 받아요({SOLVE_MAX_DEPTH}번 안에 해답이 없는 라운드는 보너스 없음).</li>
                <li>정한 목표 수만큼 라운드를 하면 끝나요. 점수(얻은 목표 수 + 보너스)가 가장 높은 사람이 이겨요. 게임 중에도 새로 들어올 수 있어요.</li>
              </ol>
            </CardContent>
          </Card>
        </div>

        <OnlineCard game="ice" basePath={ICE_BASE_PATH} />
      </div>
    </div>
  )
}
