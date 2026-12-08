"use client"

import { QRCodeSVG } from "qrcode.react"

/** 참여 링크 QR. 어두운 테마에서도 읽히도록 흰 바탕을 둔다 */
export function JoinQr({ url, size = 160 }: { url: string; size?: number }) {
  return (
    <div className="inline-flex rounded-xl bg-white p-3">
      <QRCodeSVG value={url} size={size} marginSize={0} aria-label="참여 링크 QR 코드" />
    </div>
  )
}
