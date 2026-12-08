"use client"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

export type BuzzerRole = "host" | "display" | "participant"

const clients = new Map<string, SupabaseClient>()

/**
 * 개발 환경에서만 `?debugIdentity=<slot>` 으로 한 브라우저 안에 여러 사람을 흉내 낸다.
 * 프로덕션에서는 항상 무시한다.
 */
function debugSlot(): string | null {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return null
  const slot = new URLSearchParams(window.location.search).get("debugIdentity")
  return slot && /^[\w-]{1,20}$/.test(slot) ? slot : null
}

/** 역할별로 세션을 분리한 브라우저용 Supabase 클라이언트 (싱글턴) */
export function getSupabase(role: BuzzerRole): SupabaseClient {
  const slot = debugSlot()
  const storageKey = `buzzer-${role}${slot ? `-${slot}` : ""}`
  let client = clients.get(storageKey)
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    if (!url || !key) {
      throw new Error("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY 가 설정되지 않았습니다")
    }
    client = createClient(url, key, { auth: { storageKey, persistSession: true, autoRefreshToken: true } })
    clients.set(storageKey, client)
  }
  return client
}

/** 세션이 없으면 익명 로그인하고 uid 를 반환한다 */
export async function ensureSession(client: SupabaseClient): Promise<string> {
  const { data } = await client.auth.getSession()
  if (data.session) return data.session.user.id
  const { data: signedIn, error } = await client.auth.signInAnonymously()
  if (error || !signedIn.user) throw new Error(error?.message ?? "익명 로그인 실패")
  return signedIn.user.id
}
