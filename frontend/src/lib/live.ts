import { useEffect, useState } from "react"
import * as api from "./api"
import type { LiveMe, LiveState, Question } from "./types"

export interface LiveConn {
  state: LiveState | null
  me: LiveMe | null
  /** server soati - telefon soati (ms): taymer telefon soatiga bog'liq bo'lmasin */
  offset: number
  connected: boolean
  /** Qayta ulanib bo'lmaydigan xato (ruxsat yo'q, musobaqa faol emas) */
  error: { status: number; message: string } | null
}

/** Jonli musobaqa holatiga obuna: uzilsa o'zi qayta ulanadi (1 s → 8 s) */
export function useLive(id: string): LiveConn {
  const [conn, setConn] = useState<LiveConn>({ state: null, me: null, offset: 0, connected: false, error: null })

  useEffect(() => {
    const ac = new AbortController()
    let stopped = false
    let delay = 1000
    ;(async () => {
      while (!stopped) {
        try {
          let got = false
          const onMsg = (m: { state: LiveState; me?: LiveMe }) => {
            got = true
            delay = 1000
            setConn({ state: m.state, me: m.me ?? null, offset: m.state.serverNow - Date.now(), connected: true, error: null })
          }
          // SSE 4 soniyada hech narsa bermasa (tunnel buferlayapti) — polling'ga o'tamiz
          const sse = new AbortController()
          const onAbort = () => sse.abort()
          ac.signal.addEventListener("abort", onAbort)
          const timer = setTimeout(() => {
            if (!got) sse.abort()
          }, 4000)
          try {
            await api.streamLive(id, onMsg, sse.signal)
          } catch (e: any) {
            if (ac.signal.aborted) throw e
            if (got || e instanceof api.ApiError) throw e
            await api.pollLive(id, onMsg, ac.signal)
          } finally {
            clearTimeout(timer)
            ac.signal.removeEventListener("abort", onAbort)
          }
        } catch (e: any) {
          if (stopped) return
          if (e instanceof api.ApiError && e.status >= 400 && e.status < 500) {
            setConn((c) => ({ ...c, connected: false, error: { status: e.status, message: e.message } }))
            return
          }
          setConn((c) => ({ ...c, connected: false }))
          await new Promise((r) => setTimeout(r, delay))
          delay = Math.min(delay * 2, 8000)
        }
      }
    })()
    return () => {
      stopped = true
      ac.abort()
    }
  }, [id])

  return conn
}

/** Qolgan vaqt (soniya, kasr bilan) — 100 ms'da yangilanadi */
export function useCountdown(deadline: number | undefined, offset: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!deadline) return
    const t = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(t)
  }, [deadline])
  if (!deadline) return 0
  return Math.max(0, (deadline - (now + offset)) / 1000)
}

/** Jonli musobaqaga faqat bitta va ko'p javobli savollar kiradi (A/B/C taqsimoti uchun) */
export function liveCompatible(q: Pick<Question, "type">): boolean {
  return !q.type || q.type === "single" || q.type === "multi"
}

export const LIVE_SECONDS = [10, 15, 20, 30, 45, 60]
