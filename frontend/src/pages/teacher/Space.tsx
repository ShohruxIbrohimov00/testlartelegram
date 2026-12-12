import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { AlertTriangle, Check, Copy, Inbox, Link2, RefreshCw, SearchX, Trash2, UserMinus, Users, X } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { ConfirmModal } from "@/components/ConfirmModal"
import { Screen } from "@/components/Screen"
import { CHAT_ROLE, PolicyOption } from "@/components/space/SpaceKit"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { Callout, EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { SearchInput } from "@/components/ui/input"
import { Tabs } from "@/components/ui/tabs"
import { DataTable, Pill } from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic } from "@/lib/telegram"
import type { SpaceMember, SpacePolicy, SpaceView } from "@/lib/types"
import { cn } from "@/lib/utils"
import { UserCheck, Zap } from "lucide-react"

type Tab = "pending" | "active" | "gone"

function ago(ms?: number): string {
  if (!ms) return "—"
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000))
  if (m < 1) return "hozirgina"
  if (m < 60) return `${m} daq oldin`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} soat oldin`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} kun oldin`
  return new Date(ms).toLocaleDateString("ru-RU")
}

const GONE_LABEL: Record<string, { label: string; tone: "red" | "amber" | "muted" }> = {
  removed: { label: "Chiqarilgan", tone: "red" },
  declined: { label: "Rad etilgan", tone: "amber" },
  left: { label: "O'zi chiqqan", tone: "muted" },
}

/** /teacher/spaces/:id — sinf makoni: so'rovlar, o'quvchilar ro'yxati, havolalar va qoida */
export function SpacePage() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const [sp, setSp] = useState<SpaceView | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab | null>(null)
  const [q, setQ] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const [removeOf, setRemoveOf] = useState<SpaceMember | null>(null)
  const [dissolve, setDissolve] = useState(false)

  const apply = (r: { space: SpaceView; warnings: string[] }) => {
    setSp(r.space)
    setWarnings(r.warnings)
  }
  const load = useCallback(() => {
    api.getSpace(id).then(apply).catch((e) => setError(e?.message || "Xatolik"))
  }, [id])
  useEffect(load, [load])

  const members = useMemo(() => sp?.members ?? [], [sp])
  const chatName = useCallback((gid: string) => sp?.chats.find((c) => c.id === gid)?.name ?? gid, [sp])
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    return members.filter((m) => !s || m.name.toLowerCase().includes(s) || (m.username ?? "").toLowerCase().includes(s))
  }, [members, q])

  if (error)
    return (
      <Screen back="/teacher/groups">
        <EmptyState icon={<SearchX size={26} />} title="Makon ochilmadi" text={error} action={<Button onClick={() => navigate("/teacher/groups")}>Guruhlarga qaytish</Button>} />
      </Screen>
    )
  if (!sp)
    return (
      <Screen back="/teacher/groups" title="Sinf makoni">
        <PageSkeleton />
      </Screen>
    )

  const cur: Tab = tab ?? (sp.counts.pending > 0 ? "pending" : "active")
  const pending = filtered.filter((m) => m.status === "pending")
  const active = filtered.filter((m) => m.status === "active")
  const gone = filtered.filter((m) => m.status === "removed" || m.status === "declined" || m.status === "left")
  const closedChats = sp.chats.filter((c) => c.role !== "public")

  const act = async (m: SpaceMember, action: "approve" | "decline" | "remove") => {
    setBusy(m.studentId + action)
    try {
      const r = await api.spaceMemberAction(sp.id, m.studentId, action)
      apply(r)
      haptic.success()
      toast.success(action === "approve" ? `${m.name} qabul qilindi` : action === "decline" ? "So'rov rad etildi" : `${m.name} kursdan chiqarildi`)
    } catch (e) {
      toast.error("Bajarilmadi", (e as Error)?.message)
    } finally {
      setBusy(null)
    }
  }
  const approveAll = async () => {
    setBusy("all")
    let ok = 0
    for (const m of pending) {
      try {
        apply(await api.spaceMemberAction(sp.id, m.studentId, "approve"))
        ok++
      } catch {
        /* keyingisiga o'tamiz */
      }
    }
    setBusy(null)
    haptic.success()
    toast.success(`${ok} ta o'quvchi qabul qilindi`)
  }
  const setPolicy = async (policy: SpacePolicy) => {
    if (policy === sp.policy) return
    try {
      apply(await api.setSpaceSettings(sp.id, { policy }))
      toast.success(policy === "auto" ? "Endi so'rovlar avtomatik qabul qilinadi" : "Endi har so'rovni siz tasdiqlaysiz")
    } catch (e) {
      toast.error("Saqlanmadi", (e as Error)?.message)
    }
  }
  const refreshLinks = async () => {
    setBusy("links")
    try {
      apply(await api.refreshSpaceLinks(sp.id))
      toast.success("Yangi havolalar tayyor")
    } catch (e) {
      toast.error("Havola yaratilmadi", (e as Error)?.message)
    } finally {
      setBusy(null)
    }
  }
  const copy = (text: string, what = "Havola nusxalandi") => {
    void navigator.clipboard?.writeText(text)
    haptic.success()
    toast.success(what)
  }
  const mainLink = closedChats.find((c) => c.role === "channel" && c.link)?.link ?? closedChats.find((c) => c.link)?.link
  const promo = mainLink ? `📚 «${sp.title}» kursiga yozilish:\n${mainLink}\n\nHavolani bosing va «Qo'shilish so'rovi»ni yuboring — o'qituvchi tasdiqlagach kursga kirasiz.` : ""

  const inChats = (m: SpaceMember) => (
    <div className="flex flex-wrap gap-1">
      {closedChats.map((c) => {
        const on = (m.in ?? []).includes(c.id)
        const R = CHAT_ROLE[c.role]
        return (
          <span
            key={c.id}
            title={c.name}
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold",
              on ? "bg-success/12 text-success" : "bg-raised text-hint line-through decoration-hint/50",
            )}
          >
            <R.icon size={12} /> {c.role === "channel" ? "Kanal" : "Guruh"}
          </span>
        )
      })}
    </div>
  )

  // ---------- O'ng ustun: chatlar va havolalar, qoida, tarqatish ----------
  const aside = (
    <>
      <StatStrip
        items={[
          { label: "O'quvchi", value: sp.counts.active, tone: "pen" },
          { label: "So'rov", value: sp.counts.pending, tone: sp.counts.pending ? "amber" : undefined },
          { label: "Chiqqan", value: sp.counts.left + sp.counts.removed },
        ]}
      />
      <Section
        title="Chatlar va kirish havolalari"
        footer="Havola orqali kelgan har bir odam qo'shilish so'rovi yuboradi — so'rov botga keladi. Bir chatga qabul qilingan o'quvchi boshqasiga o'zi kiritiladi."
      >
        {sp.chats.map((c) => {
          const R = CHAT_ROLE[c.role]
          return (
            <div key={c.id} className="relative flex items-center gap-3 px-4 py-3 [&:not(:last-child)]:border-b [&:not(:last-child)]:border-line">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-pen-soft text-pen">
                <R.icon size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{c.name}</div>
                <div className="truncate text-[12.5px] text-hint">
                  {R.label}
                  {c.inactive ? " · bot chiqarilgan" : ""}
                  {c.role !== "public" && !c.link ? " · havola yo'q" : ""}
                </div>
              </div>
              {c.link && (
                <Button size="icon-sm" variant="secondary" aria-label="Havolani nusxalash" onClick={() => copy(c.link!)}>
                  <Copy size={15} />
                </Button>
              )}
            </div>
          )
        })}
      </Section>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={!promo} onClick={() => copy(promo, "Reklama matni nusxalandi")}>
          <Link2 size={17} /> Reklama matni
        </Button>
        <Button variant="quiet" loading={busy === "links"} onClick={refreshLinks}>
          <RefreshCw size={16} /> Yangi havola
        </Button>
      </div>
      <Section title="Kim qabul qilinadi">
        <div className="grid gap-2 p-3">
          <PolicyOption on={sp.policy === "manual"} onClick={() => setPolicy("manual")} icon={<UserCheck size={18} />} title="Men tasdiqlayman" text="So'rov botda «Qabul / Rad» tugmasi bilan keladi" />
          <PolicyOption on={sp.policy === "auto"} onClick={() => setPolicy("auto")} icon={<Zap size={18} />} title="Avtomatik" text="Havola bilan kelgan hamma darhol qabul qilinadi" />
        </div>
      </Section>
      <Callout tone="info" icon={<AlertTriangle size={18} />}>
        Telegram bot'ga chatdagi eski a'zolar ro'yxatini bermaydi. Ro'yxatda bot ko'rgan a'zolar bor; qolganlari chatda yozganda yoki ilovani ochganda
        qo'shiladi. Yangi o'quvchilarni faqat havola orqali qabul qiling.
      </Callout>
      {sp.owner && (
        <Button variant="danger-soft" onClick={() => setDissolve(true)}>
          <Trash2 size={16} /> Makonni tarqatish
        </Button>
      )}
    </>
  )

  return (
    <Screen back="/teacher/groups" title={sp.title} subtitle={`Sinf makoni · ${sp.counts.active} ta o'quvchi`} aside={aside}>
      {warnings.length > 0 && (
        <Callout tone="warning" icon={<AlertTriangle size={18} />}>
          {warnings.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </Callout>
      )}
      <Tabs
        value={cur}
        onChange={setTab}
        items={[
          { value: "pending", label: `So'rov${sp.counts.pending ? ` · ${sp.counts.pending}` : ""}` },
          { value: "active", label: `O'quvchi · ${sp.counts.active}` },
          { value: "gone", label: "Chiqqan" },
        ]}
      />
      {members.length > 8 && <SearchInput value={q} onChange={setQ} placeholder="Ism yoki @username" />}

      {cur === "pending" &&
        (pending.length === 0 ? (
          <EmptyState
            icon={<Inbox size={24} />}
            title="Yangi so'rov yo'q"
            text={sp.policy === "auto" ? "Avtomatik rejim: havola bilan kelganlar darhol qabul qilinmoqda." : "Kirish havolasini ochiq kanal yoki reklamaga joylang — so'rovlar shu yerda va botda paydo bo'ladi."}
          />
        ) : (
          <div className="space-y-3">
            {pending.length > 1 && (
              <div className="flex items-center justify-between gap-3 px-1">
                <span className="text-[13px] font-semibold text-hint">{pending.length} ta so'rov javob kutmoqda</span>
                <Button size="sm" variant="secondary" loading={busy === "all"} onClick={approveAll}>
                  <Check size={15} /> Hammasini qabul qilish
                </Button>
              </div>
            )}
            <div className="grid gap-3 lg:grid-cols-2">
              {pending.map((m) => (
                <div key={m.studentId} className="flex flex-col gap-3 rounded-card bg-card p-4 shadow-card">
                  <div className="flex items-start gap-3">
                    <Avatar name={m.name} size={42} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{m.name}</div>
                      <div className="truncate text-[13px] text-hint">
                        {m.username ? `@${m.username} · ` : ""}
                        {ago(m.requestedAt)}
                      </div>
                      {(m.req ?? []).length > 0 && <div className="mt-0.5 truncate text-[12.5px] text-hint">→ {(m.req ?? []).map(chatName).join(", ")}</div>}
                    </div>
                  </div>
                  {m.bio && <p className="rounded-xl bg-raised px-3 py-2 text-[13px] leading-snug text-ink/80">{m.bio}</p>}
                  <div className="grid grid-cols-2 gap-2">
                    <Button loading={busy === m.studentId + "approve"} onClick={() => act(m, "approve")}>
                      <Check size={17} /> Qabul qilish
                    </Button>
                    <Button variant="quiet" loading={busy === m.studentId + "decline"} onClick={() => act(m, "decline")}>
                      <X size={17} /> Rad etish
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}

      {cur === "active" &&
        (active.length === 0 ? (
          <EmptyState
            icon={<Users size={24} />}
            title="Hali o'quvchi yo'q"
            text="Kirish havolasini ulashing. Qabul qilingan har bir o'quvchi shu ro'yxatga tushadi."
            action={
              promo ? (
                <Button variant="secondary" onClick={() => copy(promo, "Reklama matni nusxalandi")}>
                  <Link2 size={17} /> Reklama matnini nusxalash
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="hidden lg:block">
              <DataTable<SpaceMember>
                rows={active}
                rowKey={(m) => m.studentId}
                footer="Chatlar ustunida — o'quvchi hozir qaysi chatlarda. Chiqarish uni makonning barcha yopiq chatlaridan chiqaradi."
                columns={[
                  {
                    key: "name",
                    label: "O'quvchi",
                    width: "minmax(0,1.8fr)",
                    sortValue: (m) => m.name,
                    render: (m) => (
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={m.name} size={34} />
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{m.name}</div>
                          {m.username && <div className="truncate text-[12.5px] text-hint">@{m.username}</div>}
                        </div>
                      </div>
                    ),
                  },
                  { key: "chats", label: "Chatlar", width: "minmax(0,1fr)", render: inChats },
                  { key: "joined", label: "Qo'shilgan", width: "130px", sortValue: (m) => m.joinedAt ?? 0, render: (m) => <span className="text-hint">{ago(m.joinedAt)}</span> },
                  {
                    key: "act",
                    label: "",
                    width: "120px",
                    align: "right",
                    render: (m) => (
                      <Button size="sm" variant="danger-soft" onClick={() => setRemoveOf(m)}>
                        <UserMinus size={15} /> Chiqarish
                      </Button>
                    ),
                  },
                ]}
              />
            </div>
            <Section className="lg:hidden" footer="Chiqarish o'quvchini makonning barcha yopiq chatlaridan chiqaradi.">
              {active.map((m) => (
                <Row
                  key={m.studentId}
                  onClick={() => setRemoveOf(m)}
                  leading={<Avatar name={m.name} />}
                  title={m.name}
                  subtitle={`${m.username ? "@" + m.username + " · " : ""}${(m.in ?? []).length}/${closedChats.length} chatda`}
                  trailing={<UserMinus size={17} className="text-hint" />}
                />
              ))}
            </Section>
          </>
        ))}

      {cur === "gone" &&
        (gone.length === 0 ? (
          <EmptyState icon={<Users size={24} />} title="Ro'yxat bo'sh" text="Chiqarilgan, rad etilgan va o'zi chiqib ketganlar shu yerda ko'rinadi." />
        ) : (
          <Section footer="Chiqarilgan yoki rad etilgan odam qayta so'rov yuborsa — avtomatik rejimda ham sizga keladi.">
            {gone.map((m) => {
              const g = GONE_LABEL[m.status]
              return (
                <Row
                  key={m.studentId}
                  leading={<Avatar name={m.name} />}
                  title={m.name}
                  subtitle={`${ago(m.changedAt)}${m.by ? ` · ${m.by}` : ""}`}
                  trailing={<Pill tone={g.tone}>{g.label}</Pill>}
                />
              )
            })}
          </Section>
        ))}

      <ConfirmModal
        open={!!removeOf}
        onClose={() => setRemoveOf(null)}
        danger
        title={`${removeOf?.name ?? ""} kursdan chiqarilsinmi?`}
        text="U makonning barcha yopiq chatlaridan chiqariladi. Keyin qayta so'rov yuborsa — qarorni siz qilasiz."
        confirmLabel="Chiqarish"
        onConfirm={async () => {
          if (removeOf) await act(removeOf, "remove")
          setRemoveOf(null)
        }}
      />
      <ConfirmModal
        open={dissolve}
        onClose={() => setDissolve(false)}
        danger
        title="Makon tarqatilsinmi?"
        text="Kanal, guruh va ulardagi a'zolar Telegram'da o'z joyida qoladi. Faqat makon ro'yxati va kirish nazorati o'chadi."
        confirmLabel="Tarqatish"
        onConfirm={async () => {
          try {
            await api.deleteSpace(sp.id)
            toast.success("Makon tarqatildi")
            navigate("/teacher/groups")
          } catch (e) {
            toast.error("Bajarilmadi", (e as Error)?.message)
          }
        }}
      />
    </Screen>
  )
}
