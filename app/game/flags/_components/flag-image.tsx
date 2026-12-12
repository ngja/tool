import { cn } from "@/lib/utils"
import { flagSrc } from "@/lib/game/flag-memory"

/** 4:3 국기 그림. 미리 불러 둔 SVG 를 쓰려고 next/image 대신 img 를 쓴다 */
export function FlagImage({ code, className, alt = "" }: { code: string; className?: string; alt?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 정적 SVG 를 미리 불러 둔 그대로 바로 그린다
    <img src={flagSrc(code)} alt={alt} draggable={false} className={cn("aspect-[4/3] w-full select-none object-cover", className)} />
  )
}

/** 국기 그림을 미리 받아 두고(1초만 보여 주니 그때 받으면 늦다) 모두 끝나면 resolve */
export function preloadFlags(codes: string[]): Promise<void> {
  return Promise.all(
    codes.map(
      (code) =>
        new Promise<void>((resolve) => {
          const img = new Image()
          img.onload = img.onerror = () => {
            if (img.decode) img.decode().catch(() => {}).finally(() => resolve())
            else resolve()
          }
          img.src = flagSrc(code)
        }),
    ),
  ).then(() => undefined)
}
