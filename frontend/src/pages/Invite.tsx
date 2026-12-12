import { useEffect, useState } from "react"
import { Check, Copy, Gift, Send, UserPlus, Users } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { Screen } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { Callout, EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic, shareToChat } from "@/lib/telegram"
import type { BillingGroup, ReferralView } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useSession } from "@/store/session"

const MONTHS = ["yan", "fev", "mar", "apr", "may", "iyun", "iyul", "avg", "sen", "okt", "noy", "dek"]
const dateLabel = (ms: number) => {
  const d = new Date(ms)
  return `${d.getDate()}-${MONTHS[d.getMonth()]}`
}

const FRIEND_GOALS = [1, 5, 15, 50]

/** O'sish: o'qituvchi — hamkasblarni taklif qilib bepul kunlar; o'quvchi — do'stlarni botga taklif qilib XP */
export function Invite() {
  const role = useSession((s) => s.role)
  const [v, setV] = useState<ReferralView | null>(null)
  const [err, setErr] = useState("")
  const load = () =>
    api
      .getReferral()
      .then(setV)
      .catch((e) => setErr(e?.message || "Xatolik"))
  useEffect(() => {
    void load()
  }, [])

  if (err && !v) return <Screen title="Taklif qilish" back><EmptyState title="Yuklab bo'lmadi" text={err} /></Screen>
  if (!v)
    return (
      <Screen title="Taklif qilish" back board>
        <PageSkeleton />
      </Screen>
    )
  const teacher = role === "teacher"
  return (
    <Screen title="Taklif qilish" back board>
      {teacher ? <TeacherInvite v={v} reload={load} /> : <StudentInvite v={v} />}
    </Screen>
  )
}

/* ---------------- O'qituvchi ---------------- */

function TeacherInvite({ v, reload }: { v: ReferralView; reload: () => void }) {
  const link = v.appLink || v.botLink
  const [redeem, setRedeem] = useState(false)
  const shareText = `Assalomu alaykum! O'quvchilarimga testlarni TestAI orqali beraman: Telegram guruhida test, avtomatik tekshirish, reyting, DTM/IELTS formatlari va ota-onaga hisobot. Shu havola orqali qo'shilsangiz, bepul sinov ${30 + v.rules.trialBonus} kun bo'ladi 👇`
  const paid = v.invited.filter((x) => x.paid).length
  const active = v.invited.filter((x) => x.activated).length

  return (
    <>
      <section className="overflow-hidden rounded-card bg-gradient-to-br from-hero to-hero-2 p-5 text-white shadow-card">
        <div className="flex items-center gap-2 text-[13px] font-semibold opacity-90">
          <Gift size={15} /> Taklif dasturi
        </div>
        <h2 className="mt-2 text-[24px] font-black leading-tight tracking-[-0.02em]">
          Hamkasbni taklif qiling,
          <br />
          bepul oylar oling
        </h2>
        <p className="mt-2 text-[14px] leading-snug opacity-90">
          Har bir hamkasb to'lov qilsa — sizga <b>+{v.rules.paid} kun</b>. Unga esa sinov {30 + v.rules.trialBonus} kun.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            size="lg"
            className="flex-1 bg-white text-orange-700 hover:brightness-95"
            disabled={!link}
            onClick={() => {
              haptic.tap()
              shareToChat(link, shareText)
            }}
          >
            <Send size={18} /> Ulashish
          </Button>
          <CopyButton text={link} className="bg-white/20 text-white" />
        </div>
      </section>

      <StatStrip
        items={[
          { label: "Taklif qilingan", value: v.invited.length },
          { label: "To'lov qilgan", value: paid, tone: paid ? "green" : undefined },
          { label: "Olingan kunlar", value: `+${v.days}`, tone: v.days ? "amber" : undefined },
        ]}
      />

      {v.bank > 0 && (
        <Callout
          icon={<Gift size={18} />}
          tone="success"
          action={
            !v.subActive && (
              <Button size="sm" onClick={() => setRedeem(true)}>
                Ishlatish
              </Button>
            )
          }
        >
          <b>{v.bank} kun</b> bonus tayyor.{" "}
          {v.subActive ? "Obunangizga avtomatik qo'shiladi." : "Obuna yo'q — bonus kunlar bilan «O'qituvchi» tarifini yoqing."}
        </Callout>
      )}

      <Section title="Qanday ishlaydi">
        <Step n={1} title="Havolani yuboring" text="Telegram'dagi o'qituvchilar guruhiga yoki hamkasbingizga shaxsan." />
        <Step
          n={2}
          title={`Hamkasbingiz botni guruhiga qo'shadi`}
          text={`Bepul sinov unga 30 emas, ${30 + v.rules.trialBonus} kun.`}
        />
        <Step
          n={3}
          title="Siz bepul kunlar olasiz"
          text={`Guruhida ${v.rules.activateMin}+ o'quvchi test ishlasa — +${v.rules.activated} kun, birinchi to'lovidan keyin — +${v.rules.paid} kun. Yiliga ${v.rules.cap} kungacha.`}
        />
      </Section>

      <Section title={`Taklif qilinganlar${v.invited.length ? ` · ${v.invited.length}` : ""}`}>
        {v.invited.length === 0 ? (
          <p className="p-5 text-center text-sm text-hint">Hali hech kim yo'q. Birinchi havolani yuboring!</p>
        ) : (
          v.invited.map((x, i) => (
            <Row
              key={i}
              leading={
                <span className="grid h-10 w-10 place-items-center rounded-full bg-raised text-[15px] font-bold text-hint">
                  {x.name.slice(0, 1)}
                </span>
              }
              title={x.name}
              subtitle={`Qo'shildi: ${dateLabel(x.at)}`}
              trailing={
                x.paid ? (
                  <Badge tone="success">To'ladi · +{v.rules.activated + v.rules.paid} kun</Badge>
                ) : x.activated ? (
                  <Badge tone="primary">Faol · +{v.rules.activated} kun</Badge>
                ) : (
                  <Badge tone="neutral">Sinovda</Badge>
                )
              }
            />
          ))
        )}
      </Section>
      {active > 0 && v.capLeft < 60 && (
        <p className="px-1 text-[13px] text-hint">Bu yil yana {v.capLeft} kungacha bonus olish mumkin.</p>
      )}

      <RedeemSheet open={redeem} bank={v.bank} onClose={() => setRedeem(false)} onDone={reload} />
    </>
  )
}

function Step({ n, title, text }: { n: number; title: string; text: string }) {
  return (
    <div className="flex gap-3 px-4 py-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-pen-soft text-[14px] font-bold text-pen">{n}</span>
      <div className="min-w-0">
        <div className="text-[15px] font-semibold">{title}</div>
        <p className="text-[13px] leading-snug text-hint">{text}</p>
      </div>
    </div>
  )
}

function CopyButton({ text, className }: { text: string; className?: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button
      size="icon"
      aria-label="Nusxalash"
      className={cn("h-[52px] w-[52px] rounded-2xl", className)}
      disabled={!text}
      onClick={() => {
        void navigator.clipboard?.writeText(text)
        haptic.success()
        setDone(true)
        toast.success("Havola nusxalandi")
        setTimeout(() => setDone(false), 1500)
      }}
    >
      {done ? <Check size={20} /> : <Copy size={20} />}
    </Button>
  )
}

function RedeemSheet({ open, bank, onClose, onDone }: { open: boolean; bank: number; onClose: () => void; onDone: () => void }) {
  const [groups, setGroups] = useState<BillingGroup[]>([])
  const [pick, setPick] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) api.getBilling().then((b) => setGroups(b.groups)).catch(() => {})
  }, [open])
  const toggle = (id: string) =>
    setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 3 ? p : [...p, id]))
  const go = async () => {
    setBusy(true)
    try {
      await api.redeemReferral(pick)
      haptic.success()
      toast.success("Obuna yoqildi", `${bank} kun — «O'qituvchi» tarifi`)
      onClose()
      onDone()
    } catch (e: any) {
      toast.error("Bo'lmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Bonus kunlarni ishlatish"
      description={`${bank} kun «O'qituvchi» tarifi — 3 tagacha guruh`}
      footer={
        <Button size="lg" loading={busy} disabled={!pick.length} onClick={go}>
          Yoqish
        </Button>
      }
    >
      <div className="space-y-2 pb-2">
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => toggle(g.id)}
            className={cn(
              "flex w-full items-center gap-3 rounded-2xl border p-3 text-left",
              pick.includes(g.id) ? "border-pen bg-pen-soft" : "border-line",
            )}
          >
            <Users size={18} className="text-hint" />
            <span className="flex-1 font-medium">{g.name}</span>
            {pick.includes(g.id) && <Check size={18} className="text-pen" />}
          </button>
        ))}
      </div>
    </Sheet>
  )
}

/* ---------------- O'quvchi ---------------- */

/** O'quvchi yopiq kurs guruhiga odam qo'sha olmaydi — u botning o'ziga taklif qiladi */
function StudentInvite({ v }: { v: ReferralView }) {
  const next = FRIEND_GOALS.find((g) => g > v.friends) ?? v.friends
  // Bot havolasi: do'sti «Start» bosadi va botning xabarlarini oladigan bo'ladi
  const link = v.botLink || v.appLink
  const text = "Assalomu alaykum! Men testlarni TestAI'da ishlayapman: natija darrov chiqadi, xatolar tushuntiriladi, reyting va nishonlar bor. Siz ham qo'shiling 👇"
  const teacherText = "Assalomu alaykum! Biz testlarni TestAI orqali ishlaymiz: test Telegram guruhida ishlanadi, tekshirish va reyting avtomatik. Sizga ham qulay bo'ladi 👇"
  return (
    <>
      <section className="overflow-hidden rounded-card bg-gradient-to-br from-hero to-hero-2 p-5 text-white shadow-card">
        <div className="flex items-center gap-2 text-[13px] font-semibold opacity-90">
          <UserPlus size={15} /> Do'stlar
        </div>
        <h2 className="mt-2 text-[24px] font-black leading-tight tracking-[-0.02em]">Do'stingizni TestAI'ga taklif qiling</h2>
        <p className="mt-2 text-[14px] leading-snug opacity-90">
          Do'stingiz havolangiz orqali botni ochsa, sizga <b>+{v.rules.startXP} XP</b>. Birinchi testini yoki mashqini yaxshi ishlasa, sizga yana <b>+{v.rules.friendXP} XP</b>, unga <b>+{v.rules.joinXP} XP</b>.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            size="lg"
            className="flex-1 bg-white text-orange-700 hover:brightness-95"
            disabled={!link}
            onClick={() => {
              haptic.tap()
              shareToChat(link, text)
            }}
          >
            <Send size={18} /> Do'stimga yuborish
          </Button>
          <CopyButton text={link} className="bg-white/20 text-white" />
        </div>
        <div className="mt-5">
          <div className="flex justify-between text-[13px] font-semibold opacity-90">
            <span>{v.friends} ta do'stingiz test ishladi</span>
            <span>keyingi nishon: {next} ta</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/25">
            <div className="h-full rounded-full bg-white" style={{ width: `${Math.min(100, (v.friends / Math.max(1, next)) * 100)}%` }} />
          </div>
        </div>
      </section>

      {v.invited.length > 0 && (
        <Section title={`Qo'shilganlar (${v.invited.length})`}>
          {v.invited.slice(0, 30).map((x, i) => (
            <Row key={i} leading={<Avatar name={x.name} />} title={x.name} subtitle={`${dateLabel(x.at)} kuni qo'shildi`} />
          ))}
        </Section>
      )}

      <Section title="O'qituvchingizga tavsiya qiling" footer={`Siz tavsiya qilgan o'qituvchi TestAI'dan foydalana boshlasa, sizga +${v.rules.studentXP} XP va «Targ'ibotchi» nishoni beriladi.`}>
        <Row
          chevron
          onClick={() => shareToChat(v.appLink || v.botLink, teacherText)}
          leading={
            <span className="grid h-10 w-10 place-items-center rounded-full bg-amber-500/15 text-amber-600">
              <Gift size={18} />
            </span>
          }
          title="O'qituvchimga yuborish"
          subtitle="Repetitor, maktab yoki kurs o'qituvchisi"
        />
      </Section>
    </>
  )
}
