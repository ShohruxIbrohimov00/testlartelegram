import { useEffect, useState } from "react"
import { Check, ImageOff, X } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { fmtDate, money } from "@/store/billing"
import type { AdminPayment } from "@/lib/types"

function Receipt({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [bad, setBad] = useState(false)
  useEffect(() => {
    let u = ""
    api.receiptUrl(id).then((x) => ((u = x), setUrl(x))).catch(() => setBad(true))
    return () => {
      if (u) URL.revokeObjectURL(u)
    }
  }, [id])
  if (bad) return <div className="grid h-40 place-items-center rounded-2xl bg-raised text-hint"><ImageOff /></div>
  if (!url) return <div className="h-40 animate-pulse rounded-2xl bg-raised" />
  return (
    <a href={url} target="_blank" rel="noreferrer">
      <img src={url} alt="Chek" className="max-h-[360px] w-full rounded-2xl bg-raised object-contain" />
    </a>
  )
}

/** Platforma admini: kartaga to'lov cheklarini tekshiradi */
export function AdminPayments() {
  const [rows, setRows] = useState<AdminPayment[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [rej, setRej] = useState<AdminPayment | null>(null)
  const [note, setNote] = useState("")

  const load = () => api.adminPayments().then(setRows).catch((e) => (toast.error("Yuklab bo'lmadi", e?.message), setRows([])))
  useEffect(() => {
    void load()
  }, [])

  const approve = async (p: AdminPayment) => {
    setBusy(p.order.id)
    try {
      await api.adminApprove(p.order.id)
      toast.success("Tasdiqlandi", "Obuna yoqildi")
      await load()
    } catch (e: any) {
      toast.error("Bo'lmadi", e?.message)
    } finally {
      setBusy(null)
    }
  }
  const reject = async () => {
    if (!rej) return
    setBusy(rej.order.id)
    try {
      await api.adminReject(rej.order.id, note)
      toast.success("Rad etildi")
      setRej(null)
      setNote("")
      await load()
    } catch (e: any) {
      toast.error("Bo'lmadi", e?.message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Screen back="/teacher" title="To'lovlar" subtitle="Kartaga yuborilgan cheklar">
      {rows === null ? (
        <PageSkeleton />
      ) : rows.length === 0 ? (
        <EmptyState title="Cheklar yo'q" text="Hozircha tasdiqlash kutayotgan to'lov yo'q." />
      ) : (
        rows.map((p) => {
          const o = p.order
          const pending = o.status === "pending"
          return (
            <article key={o.id} className="space-y-3 rounded-card bg-card p-4 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{p.ownerName || o.id}</p>
                  <p className="text-[13px] text-hint">
                    {p.planName} · №{o.id} · {fmtDate(o.receiptAt ?? o.createdAt)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="tabular font-bold">{money(o.amount)}</p>
                  <Badge tone={pending ? "warning" : o.status === "paid" ? "success" : "danger"}>
                    {pending ? "Kutilmoqda" : o.status === "paid" ? "Tasdiqlangan" : "Rad etilgan"}
                  </Badge>
                </div>
              </div>
              <Receipt id={o.id} />
              {pending && (
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" disabled={!!busy} onClick={() => setRej(p)}>
                    <X size={17} /> Rad etish
                  </Button>
                  <Button loading={busy === o.id} disabled={!!busy} onClick={() => approve(p)}>
                    <Check size={17} /> Tasdiqlash
                  </Button>
                </div>
              )}
            </article>
          )
        })
      )}
      <Sheet open={!!rej} onClose={() => setRej(null)} title="Rad etish sababi">
        <div className="space-y-3 pb-3">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Masalan: summa to'liq emas" rows={3} />
          <Button size="lg" loading={!!busy} onClick={reject}>
            Rad etish
          </Button>
        </div>
      </Sheet>
    </Screen>
  )
}
