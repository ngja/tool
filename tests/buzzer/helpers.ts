import { createClient, type SupabaseClient } from "@supabase/supabase-js"

function env(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} 이(가) .env.local 에 없습니다`)
  return value
}

/** 세션을 저장하지 않는 익명 사용자 클라이언트 (Node 테스트 전용) */
export async function newAnonClient(): Promise<{ client: SupabaseClient; uid: string }> {
  const client = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await client.auth.signInAnonymously()
  if (error || !data.user) throw new Error(`익명 로그인 실패: ${error?.message}`)
  return { client, uid: data.user.id }
}

/** RPC 호출. 오류면 서버가 보낸 오류 코드(message)로 throw */
export async function rpc<T>(client: SupabaseClient, fn: string, args?: object): Promise<T> {
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}

export type Player = { client: SupabaseClient; uid: string; participantId: string; name: string }
export type RoomFixture = {
  code: string
  hostSecret: string
  displayKey: string
  host: SupabaseClient
  display: SupabaseClient
  players: Player[]
}

/** 진행자 1, 등록된 전광판 1, 참여자 n 명으로 방을 만든다 */
export async function setupRoom(n: number): Promise<RoomFixture> {
  const host = (await newAnonClient()).client
  const [created] = await rpc<{ code: string; host_secret: string; display_key: string }[]>(host, "create_room")
  const display = (await newAnonClient()).client
  await rpc(display, "register_display", { p_code: created.code, p_key: created.display_key })
  const players: Player[] = []
  for (let i = 0; i < n; i++) {
    const { client, uid } = await newAnonClient()
    const name = `P${i + 1}`
    const [joined] = await rpc<{ participant_id: string; name: string }[]>(client, "join_room", {
      p_code: created.code,
      p_name: name,
    })
    players.push({ client, uid, participantId: joined.participant_id, name })
  }
  return { code: created.code, hostSecret: created.host_secret, displayKey: created.display_key, host, display, players }
}

/** 참여자 시점의 현재 라운드 id */
export async function currentRoundId(player: { client: SupabaseClient }, code: string): Promise<string> {
  const view = await rpc<{ round: { id: string } }>(player.client, "get_my_view", { p_code: code })
  return view.round.id
}
