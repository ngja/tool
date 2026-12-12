"use client"

import { RECT_DIFFICULTIES } from "@/lib/game/rect-count"
import { LocalGame } from "../_party/local-game"
import { rectAdapter } from "./_components/adapter"

const size = (d: keyof typeof RECT_DIFFICULTIES) => `${RECT_DIFFICULTIES[d].rows}×${RECT_DIFFICULTIES[d].cols}`

export default function RectCountPage() {
  return (
    <LocalGame
      adapter={rectAdapter}
      storageKey="game-rect-count"
      subtitle="숫자판에서 칸들의 합이 타깃 넘버가 되는 직사각형이 몇 개인지 맞혀 보세요"
      readyHint="난이도를 고르고 문제를 내면 새로운 숫자판과 타깃 넘버가 나와요"
      rules={
        <>
          <li>숫자판과 타깃 넘버가 나와요. 가로·세로로 붙어 있는 칸들을 직사각형으로 묶었을 때, 칸 숫자의 합이 타깃 넘버와 같은 직사각형이 몇 개인지 세요.</li>
          <li>한 칸, 한 줄, 정사각형도 모두 직사각형이에요. 위치가 다르면 모양이 같아도 따로 세요.</li>
          <li>
            판 모양은 문제마다 달라요. 꽉 찬 직사각형 판도 있지만, 피라미드·다이아몬드·모래시계·계단 같은 도형이나 日·田 틀, H, 十, ㄹ, 사다리처럼 통로로 이어진 판도 나와요. 판 바깥(칸이 없는 곳)에
            걸치는 직사각형은 셀 수 없어요.
          </li>
          <li>
            숫자가 없는 빈칸도 판의 한 칸이에요. 빈칸은 0으로 쳐서 직사각형에 넣어도 돼요. 빈칸 쪽으로 넓혀도 합이 그대로라 같은 숫자를 감싸는 직사각형이 여러 개 나올 수 있어요.
          </li>
          <li>
            숫자는 줄무늬, 바둑판, 대각선 반복, 덩어리, 좌우 대칭처럼 규칙을 따라 놓여 있고, 정답 직사각형들은 서로 겹치는 경우가 많아요. 무늬를 찾으면 하나를 찾은 뒤 옆으로 한 칸씩 밀어 보며 나머지를
            빨리 찾을 수 있어요.
          </li>
          <li>
            난이도(하·중·상)가 높을수록 판이 커지고 찾을 직사각형도 많아져요 (직사각형 판 기준 하 {size("easy")}, 중 {size("normal")}, 상 {size("hard")}).
          </li>
          <li>참가자마다 답을 입력하고 정답을 공개하면 맞힌 사람이 1점을 얻어요. 공개 후 풀이에서 직사각형을 하나씩 확인할 수 있어요.</li>
          <li>여럿이 한 화면을 볼 때는 &lsquo;크게 보기&rsquo;로 판만 크게 띄우고, 답은 각자 종이에 적어도 좋아요.</li>
        </>
      }
    />
  )
}
