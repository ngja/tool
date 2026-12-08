// 부저 부하 확인: 익명 참여자 N명이 방에 들어가 대기하다가, 진행자가 부저를 열면 전원이 즉시 누른다.
// 사용법: node --env-file=.env.local scripts/buzzer-load.mjs --code ABC234 --n 40 [--timeout 120]
// 주의: 원격 Supabase 프로젝트에 익명 사용자와 참여자 데이터가 실제로 만들어진다.
import { createClient } from "@supabase/supabase-js"

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}

const code = arg("code")?.toUpperCase()
const n = Number(arg("n", "40"))
const timeoutSec = Number(arg("timeout", "120"))
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

if (!code || !Number.isInteger(n) || n < 1) {
  console.error("사용법: node --env-file=.env.local scripts/buzzer-load.mjs --code <CODE> --n 40")
  process.exit(1)
}
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY 가 필요합니다 (--env-file=.env.local)")
  process.exit(1)
}

const stats = { ok: 0, rejected: {}, errors: 0, disconnects: 0 }
const ranks = []
let finished = 0
let closing = false
let done

async function startPlayer(i) {
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error: authError } = await client.auth.signInAnonymously()
  if (authError) throw new Error(`익명 로그인 실패: ${authError.message}`)
  const { error: joinError } = await client.rpc("join_room", { p_code: code, p_name: `부하${String(i + 1).padStart(2, "0")}` })
  if (joinError) throw new Error(`join_room 실패: ${joinError.message}`)

  await client.realtime.setAuth()
  let pressed = false
  const channel = client.channel(`room:${code}`, { config: { private: true } })
  channel.on("broadcast", { event: "room_event" }, async ({ payload }) => {
    if (pressed || payload.kind !== "round_opened") return
    pressed = true
    const { data, error } = await client.rpc("buzz", { p_round_id: payload.round_id })
    if (error) stats.errors++
    else if (data.ok) {
      stats.ok++
      if (data.rank != null) ranks.push(data.rank)
    } else stats.rejected[data.reason] = (stats.rejected[data.reason] ?? 0) + 1
    if (++finished === n) done()
  })
  await new Promise((resolve, reject) => {
    let subscribed = false
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        subscribed = true
        resolve()
      } else if ((status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") && !closing) {
        // 구독 전 실패는 중단, 구독 후 끊김은 개수만 센다
        stats.disconnects++
        if (!subscribed) reject(new Error(`구독 실패: ${status}`))
      }
    })
  })
  return { client, channel }
}

console.log(`방 ${code} 에 ${n}명 입장 중...`)
const players = []
for (let i = 0; i < n; i += 10) {
  // 익명 로그인 속도 제한을 피하려고 10명씩 나눠 들어간다
  players.push(...(await Promise.all(Array.from({ length: Math.min(10, n - i) }, (_, k) => startPlayer(i + k)))))
}

console.log(`${n}명 대기 중. 진행자 화면에서 "부저 열기"를 누르세요. (최대 ${timeoutSec}초)`)
const finishedAll = await Promise.race([
  new Promise((resolve) => (done = () => resolve(true))),
  new Promise((resolve) => setTimeout(() => resolve(false), timeoutSec * 1000)),
])

const sorted = [...ranks].sort((a, b) => a - b)
const uniqueRanks = new Set(sorted).size === sorted.length && sorted.every((r, i) => r === i + 1)
console.log(
  JSON.stringify(
    {
      finished: finishedAll,
      pressed: finished,
      ok: stats.ok,
      rejected: stats.rejected,
      errors: stats.errors,
      disconnects: stats.disconnects,
      ranks: sorted.length ? `${sorted[0]}..${sorted.at(-1)} (${sorted.length}건)` : "결과 비공개 설정이면 순위가 오지 않습니다",
      ranksAreOneToN: sorted.length ? uniqueRanks : null,
    },
    null,
    2,
  ),
)

closing = true
for (const { client, channel } of players) await client.removeChannel(channel)
process.exit(finishedAll && stats.errors === 0 ? 0 : 1)
