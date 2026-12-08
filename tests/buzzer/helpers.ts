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
