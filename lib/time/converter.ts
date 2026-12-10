import { fromUnixTime, isValid, parseISO } from "date-fns"
import { fromZonedTime } from "date-fns-tz"

export type DetectedTime = { type: string; date: Date | null }

// 오프셋 없는 날짜/시간: YYYY-MM-DD, YYYY-MM-DD HH:mm[:ss[.SSS]] (구분자는 공백 또는 T)
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}(?:([ T])\d{2}:\d{2}(?::\d{2}(\.\d{1,3})?)?)?$/
// Z 나 +09:00 같은 오프셋이 붙은 ISO 8601
const OFFSET_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i

function localPattern(input: string): string {
  const m = LOCAL_DATE_TIME.exec(input)!
  if (!m[1]) return "YYYY-MM-DD"
  const parts = input.slice(11).split(":")
  const time = parts.length === 2 ? "HH:mm" : m[2] ? "HH:mm:ss.SSS" : "HH:mm:ss"
  return `YYYY-MM-DD${m[1] === "T" ? "T" : " "}${time}`
}

/**
 * 입력 문자열의 형식을 알아내고 Date 로 바꾼다.
 * 오프셋이 없는 날짜/시간은 브라우저 시간대가 아니라 `inputTimezone` 의 벽시계 시각으로 본다.
 */
export function detectTimeFormat(input: string, inputTimezone: string, timezoneLabel = inputTimezone): DetectedTime {
  const trimmed = input.trim()

  if (/^\d{10}$/.test(trimmed)) {
    return { type: "Unix Timestamp (seconds)", date: fromUnixTime(Number(trimmed)) }
  }
  if (/^\d{13}$/.test(trimmed)) {
    return { type: "Unix Timestamp (milliseconds)", date: new Date(Number(trimmed)) }
  }

  if (LOCAL_DATE_TIME.test(trimmed)) {
    const iso = trimmed.replace(" ", "T")
    // 2025-02-30 처럼 없는 날짜를 거른다
    if (!isValid(parseISO(iso))) return { type: "Unknown", date: null }
    // 문자열을 그대로 넘겨야 브라우저 시간대(일광절약 전환 등)의 영향을 받지 않는다
    return { type: `${localPattern(trimmed)} (${timezoneLabel})`, date: fromZonedTime(iso, inputTimezone) }
  }

  if (OFFSET_ISO.test(trimmed)) {
    const date = parseISO(trimmed)
    return isValid(date) ? { type: "ISO 8601", date } : { type: "Unknown", date: null }
  }

  const date = new Date(trimmed)
  if (isValid(date)) return { type: "General Date Format", date }

  return { type: "Unknown", date: null }
}
