import { useEffect, useRef, useState } from "react"
import { CalendarCheck, CheckCircle2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic } from "@/lib/telegram"
import type { OpenCheckin } from "@/lib/types"

/** O'quvchi: guruhida davomat kodi ochiq bo'lsa — "Keldim" (kod kiritish) */
export function CheckinBanner() {
  const [open, setOpen] = useState<OpenCheckin[]>([])
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const inp = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    const tick = () => api.getMyCheckins().then((r) => alive && setOpen(r)).catch(() => {})
    tick()
    const t = window.setInterval(tick, 20000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])

  const first = open.find((o) => !o.marked)
  if (done)
    return (
      <div className="flex items-center gap-3 rounded-card bg-success/12 p-4 text-sm">
        <CheckCircle2 className="shrink-0 text-success" size={22} />
        <span>
          <b>Davomat belgilandi.</b> {done}
        </span>
      </div>
    )
  if (!first) return null

  const submit = async () => {
    setBusy(true)
    try {
      const r = await api.checkin(code)
      haptic.success()
      setDone(`${r.group} — ${r.status === "late" ? "kechikdi" : "keldi"}`)
      setOpen((o) => o.map((x) => ({ ...x, marked: r.status as any })))
    } catch (e: any) {
      haptic.error()
      toast.error("Kod qabul qilinmadi", e?.message)
      setCode("")
      inp.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-card bg-pen-soft p-4">
      <div className="flex items-center gap-2 font-semibold text-pen">
        <CalendarCheck size={19} /> Darsdamisiz? Davomat ochiq
      </div>
      <p className="mt-1 text-[13px] text-hint">
        {first.group} · {first.start} — doskadagi 4 xonali kodni kiriting
      </p>
      <div className="mt-3 flex gap-2">
        <Input
          ref={inp}
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
          onKeyDown={(e) => e.key === "Enter" && code.length === 4 && submit()}
          placeholder="• • • •"
          className="flex-1 text-center font-mono text-xl tracking-[0.4em]"
        />
        <Button disabled={code.length !== 4} loading={busy} onClick={submit}>
          Keldim
        </Button>
      </div>
    </section>
  )
}
