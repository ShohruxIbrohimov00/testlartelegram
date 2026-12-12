import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Lock, Megaphone, MessagesSquare, ShieldCheck, Sparkles, UserCheck, Zap } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Select } from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import type { SpaceChat, SpaceOption, SpacePolicy, SpaceView } from "@/lib/types"
import { cn } from "@/lib/utils"
import { haptic } from "@/lib/telegram"

export const CHAT_ROLE: Record<SpaceChat["role"], { label: string; icon: typeof Lock }> = {
  channel: { label: "Yopiq kanal", icon: Lock },
  chat: { label: "Muhokama guruhi", icon: MessagesSquare },
  public: { label: "Ochiq kanal", icon: Megaphone },
}

/** Guruhlar sahifasidagi makon kartasi */
export function SpaceCard({ s, onClick }: { s: SpaceView; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic.tap()
        onClick()
      }}
      className="group flex w-full flex-col gap-3 rounded-card bg-card p-4 text-left shadow-card transition-shadow hover:shadow-float"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
          <ShieldCheck size={21} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16px] font-bold leading-snug group-hover:text-pen">{s.title}</div>
          <div className="text-[13px] text-hint">
            {s.counts.active} ta o'quvchi · {s.policy === "auto" ? "avtomatik qabul" : "siz tasdiqlaysiz"}
          </div>
        </div>
        {s.counts.pending > 0 && (
          <span className="tabular shrink-0 rounded-full bg-warning/15 px-2.5 py-1 text-[12.5px] font-bold text-warning">{s.counts.pending} so'rov</span>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {s.chats.map((c) => {
          const R = CHAT_ROLE[c.role]
          return (
            <span key={c.id} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-raised px-2.5 py-1 text-[12.5px] font-medium text-ink/80">
              <R.icon size={13} className="shrink-0 text-hint" />
              <span className="truncate">{c.name}</span>
            </span>
          )
        })}
      </div>
    </button>
  )
}

/** Makon nima ekanini tushuntiruvchi blok (makon hali yo'q bo'lsa) */
export function SpaceIntro({ onCreate, disabled }: { onCreate: () => void; disabled?: boolean }) {
  const steps = [
    { icon: <Megaphone size={17} />, t: "Ochiq kanal", d: "Reklama: postdagi «Kursga yozilish» havolasi" },
    { icon: <Lock size={17} />, t: "Yopiq kanal + muhokama guruhi", d: "Darslar va savol-javob — bitta kurs" },
    { icon: <UserCheck size={17} />, t: "Nazorat", d: "Har so'rov botga keladi: siz qabul qilasiz yoki avtomatik" },
  ]
  return (
    <section className="overflow-hidden rounded-card bg-card shadow-card">
      <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:gap-6">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.06em] text-pen">
            <Sparkles size={14} /> Yangi: sinf makoni
          </div>
          <h2 className="mt-1 text-[19px] font-bold leading-snug tracking-[-0.015em]">Kanal va guruhingizni bitta kursga birlashtiring</h2>
          <p className="mt-1 text-[14px] leading-snug text-hint">
            Kim kirganini siz hal qilasiz, o'quvchilar ro'yxati o'zi yuritiladi, chiqarish — bitta tugma.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {steps.map((x) => (
              <div key={x.t} className="flex gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-pen-soft text-pen">{x.icon}</span>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold leading-snug">{x.t}</div>
                  <div className="text-[12.5px] leading-snug text-hint">{x.d}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <Button size="lg" className="lg:w-auto lg:min-w-[220px] lg:self-center" onClick={onCreate} disabled={disabled}>
          <ShieldCheck size={18} /> Sinf makoni yaratish
        </Button>
      </div>
    </section>
  )
}

const NONE = ""

export function CreateSpaceSheet({
  open,
  onClose,
  options,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  options: SpaceOption[]
  onCreated: (s: SpaceView, warnings: string[]) => void
}) {
  const channels = useMemo(() => options.filter((o) => o.group.kind === "channel"), [options])
  const chats = useMemo(() => options.filter((o) => o.group.kind !== "channel"), [options])
  const [title, setTitle] = useState("")
  const [channelId, setChannelId] = useState(NONE)
  const [chatId, setChatId] = useState(NONE)
  const [publicId, setPublicId] = useState(NONE)
  const [policy, setPolicy] = useState<SpacePolicy>("manual")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitle("")
    setChannelId(channels[0]?.group.id ?? NONE)
    setChatId(channels[0]?.linked ?? NONE)
    setPublicId(NONE)
    setPolicy("manual")
  }, [open, channels])

  // Kanal tanlanganda unga Telegram'da ulangan guruh o'zi tanlanadi
  const pickChannel = (id: string) => {
    setChannelId(id)
    const linked = channels.find((c) => c.group.id === id)?.linked
    if (linked) setChatId(linked)
    if (publicId === id) setPublicId(NONE)
  }
  const linkedOk = channelId && chatId && channels.find((c) => c.group.id === channelId)?.linked === chatId
  const name = (id: string) => options.find((o) => o.group.id === id)?.group.name ?? ""

  const submit = async () => {
    setBusy(true)
    try {
      const r = await api.createSpace({
        title: title.trim() || name(channelId || chatId),
        channelId: channelId || undefined,
        chatId: chatId || undefined,
        publicId: publicId || undefined,
        policy,
      })
      haptic.success()
      onCreated(r.space, r.warnings)
    } catch (e) {
      toast.error("Makon yaratilmadi", (e as Error)?.message)
    } finally {
      setBusy(false)
    }
  }

  const empty = channels.length + chats.length === 0
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Sinf makoni yaratish"
      description="Yopiq kanal va muhokama guruhi bitta kurs bo'lib ishlaydi: kirish so'rov orqali, ro'yxat — bitta."
      footer={
        !empty && (
          <Button size="lg" loading={busy} disabled={!channelId && !chatId} onClick={submit}>
            <ShieldCheck size={18} /> Yaratish
          </Button>
        )
      }
    >
      {empty ? (
        <p className="pb-4 text-[14px] leading-snug text-hint">
          Bo'sh kanal yoki guruh yo'q. Botni yopiq kanalingiz va muhokama guruhingizga admin qilib qo'shing («foydalanuvchilarni taklif qilish» va
          «a'zolarni cheklash» huquqlari bilan) — ular shu yerda paydo bo'ladi.
        </p>
      ) : (
        <div className="space-y-4 pb-4">
          <Field label="Kurs nomi" hint="O'quvchi so'rov yuborganda va bot xabarlarida shu nom ko'rinadi">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={name(channelId || chatId) || "Masalan: Matematika — DTM tayyorlov"} maxLength={80} />
          </Field>
          <Field label="Yopiq kanal" hint="Darslar, videolar, materiallar">
            <Select
              title="Yopiq kanal"
              value={channelId}
              onChange={pickChannel}
              options={[{ value: NONE, label: "Kanalsiz (faqat guruh)" }, ...channels.map((c) => ({ value: c.group.id, label: c.group.name }))]}
            />
          </Field>
          <Field
            label="Muhokama guruhi"
            hint={linkedOk ? "✓ Telegram'da shu kanalga ulangan guruh" : "Savol-javob va guruh testlari"}
          >
            <Select
              title="Muhokama guruhi"
              value={chatId}
              onChange={setChatId}
              options={[{ value: NONE, label: "Guruhsiz (faqat kanal)" }, ...chats.map((c) => ({ value: c.group.id, label: c.group.name, hint: c.group.subject }))]}
            />
          </Field>
          {channels.length > (channelId ? 1 : 0) && (
            <Field label="Ochiq kanal (ixtiyoriy)" hint="Reklama kanali: a'zolari ro'yxatga kirmaydi, kursga yozilish havolasi shu yerga joylanadi">
              <Select
                title="Ochiq kanal"
                value={publicId}
                onChange={setPublicId}
                options={[{ value: NONE, label: "Yo'q" }, ...channels.filter((c) => c.group.id !== channelId).map((c) => ({ value: c.group.id, label: c.group.name }))]}
              />
            </Field>
          )}
          <Field label="Kim qabul qilinadi">
            <div className="grid gap-2 sm:grid-cols-2">
              <PolicyOption
                on={policy === "manual"}
                onClick={() => setPolicy("manual")}
                icon={<UserCheck size={18} />}
                title="Men tasdiqlayman"
                text="Har so'rov botda «Qabul / Rad» tugmasi bilan keladi"
              />
              <PolicyOption
                on={policy === "auto"}
                onClick={() => setPolicy("auto")}
                icon={<Zap size={18} />}
                title="Avtomatik"
                text="Havola bilan kelgan hamma darhol qabul qilinadi"
              />
            </div>
          </Field>
        </div>
      )}
    </Sheet>
  )
}

export function PolicyOption({ on, onClick, icon, title, text }: { on: boolean; onClick: () => void; icon: ReactNode; title: string; text: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic.select()
        onClick()
      }}
      className={cn(
        "flex gap-3 rounded-2xl border-2 p-3 text-left transition-colors",
        on ? "border-pen bg-pen-soft" : "border-line bg-card hover:bg-raised",
      )}
    >
      <span className={cn("mt-0.5 shrink-0", on ? "text-pen" : "text-hint")}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-[14.5px] font-semibold">{title}</span>
        <span className="block text-[12.5px] leading-snug text-hint">{text}</span>
      </span>
    </button>
  )
}
