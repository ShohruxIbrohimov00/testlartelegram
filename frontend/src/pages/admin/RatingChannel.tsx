import { useEffect, useState } from "react"
import { Megaphone, Send } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Button } from "@/components/ui/button"
import { Section } from "@/components/ui/card"
import { Callout, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { Tabs } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import type { RatingChannelView } from "@/lib/types"

/** Platforma admini: viloyatlar reytingi e'lon qilinadigan Telegram kanal */
export function RatingChannelPage() {
  const [v, setV] = useState<RatingChannelView | null>(null)
  const [chat, setChat] = useState("")
  const [week, setWeek] = useState<"current" | "last">("last")
  const [busy, setBusy] = useState(false)
  const load = () =>
    api
      .getRatingChannel()
      .then((x) => {
        setV(x)
        setChat(x.channel?.username ? `@${x.channel.username}` : x.channel ? String(x.channel.chatId) : "")
      })
      .catch((e) => toast.error("Yuklanmadi", e?.message))
  useEffect(() => {
    void load()
  }, [])

  if (!v)
    return (
      <Screen back="/teacher" title="Reyting kanali">
        <PageSkeleton />
      </Screen>
    )

  const connect = async () => {
    setBusy(true)
    try {
      await api.setRatingChannel(chat)
      toast.success(chat ? "Kanal ulandi" : "Kanal uzildi")
      await load()
    } catch (e: any) {
      toast.error("Ulanmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  const postNow = async () => {
    setBusy(true)
    try {
      await api.postRatingChannel(week)
      toast.success("Kanalga yuborildi")
    } catch (e: any) {
      toast.error("Yuborilmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen back="/teacher" title="Reyting kanali" subtitle="Viloyatlar bo'yicha haftalik reyting e'lonlari">
      {v.channel ? (
        <Callout tone="success" icon={<Megaphone size={18} />}>
          Ulangan: <b>{v.channel.title}</b>
          {v.channel.username ? ` (@${v.channel.username})` : ""}. Har yakshanba 20:00 da avtomatik e'lon qilinadi.
        </Callout>
      ) : (
        <Callout tone="warning">
          Kanal ulanmagan. Telegram'da kanal oching, botni kanalga <b>admin</b> qilib qo'shing (xabar yozish huquqi bilan), so'ng nomini quyida kiriting.
        </Callout>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
      <div className="space-y-3 rounded-card bg-card p-4 shadow-card">
        <Field label="Kanal (@nomi yoki ID)" hint="Masalan: @testai_reyting. Bo'sh qoldirib saqlasangiz — kanal uziladi.">
          <Input value={chat} placeholder="@testai_reyting" onChange={(e) => setChat(e.target.value.trim())} />
        </Field>
        <Button size="lg" className="w-full" disabled={busy} onClick={connect}>
          {v.channel ? "Saqlash" : "Kanalni ulash"}
        </Button>
      </div>

      <Section title={`Qatnashayotgan guruhlar: ${v.groups}`} footer="Guruh admini guruh sozlamalarida viloyatni tanlab, reytingga qo'shadi.">
        <div className="space-y-3 p-3">
          <Tabs
            value={week}
            onChange={setWeek}
            items={[
              { value: "last", label: "O'tgan hafta" },
              { value: "current", label: "Shu hafta" },
            ]}
          />
          <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-2xl bg-paper p-4 font-sans text-[14px] leading-relaxed">
            {week === "last" ? v.last : v.current}
          </pre>
          <Button size="lg" variant="secondary" className="w-full" disabled={busy || !v.channel} onClick={postNow}>
            <Send size={18} /> Hozir kanalga yuborish
          </Button>
        </div>
      </Section>
      </div>
    </Screen>
  )
}
