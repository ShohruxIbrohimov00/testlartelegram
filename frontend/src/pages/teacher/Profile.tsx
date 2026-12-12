import { useEffect, useState } from "react"
import { Copy, ExternalLink, Eye, Globe, Send } from "lucide-react"
import { Screen } from "@/components/Screen"
import { Section } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Callout, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic, openLink, shareToChat } from "@/lib/telegram"
import type { ProfileView, TeacherProfile } from "@/lib/types"

/** O'qituvchining ochiq profili: ota-onalar va yangi o'quvchilarga yuboriladigan sahifa */
export function TeacherProfilePage() {
  const [view, setView] = useState<ProfileView | null>(null)
  const [p, setP] = useState<TeacherProfile | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    api
      .getProfile()
      .then((v) => {
        setView(v)
        setP(v.profile)
      })
      .catch((e) => setError(e?.message || "Yuklanmadi"))
  }, [])

  if (error)
    return (
      <Screen back="/teacher" title="Ochiq profil">
        <Callout tone="danger">{error}</Callout>
      </Screen>
    )
  if (!view || !p)
    return (
      <Screen back="/teacher" title="Ochiq profil">
        <PageSkeleton />
      </Screen>
    )

  const set = (x: Partial<TeacherProfile>) => setP({ ...p, ...x })
  const dirty = JSON.stringify(p) !== JSON.stringify(view.profile) || !view.saved
  const st = view.stats
  const live = view.saved && view.profile.public

  const save = async (next = p) => {
    setBusy(true)
    try {
      const v = await api.saveProfile({ ...next, years: Number(next.years) || 0 })
      setView(v)
      setP(v.profile)
      haptic.success()
      toast.success(v.profile.public ? "Profil ochiq — havolani ulashing" : "Saqlandi")
    } catch (e: any) {
      toast.error("Saqlanmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  const share = () =>
    shareToChat(view.link, `${p.name}${p.subject ? ` — ${p.subject} o'qituvchisi` : ""}. Natijalarim va darslarim haqida:`)

  return (
    <Screen back="/teacher" title="Ochiq profil" subtitle="Ota-onalar va yangi o'quvchilar uchun sahifangiz">
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:items-start lg:gap-6">
      <div className="space-y-5">
      <div className="space-y-3 rounded-card bg-gradient-to-br from-hero to-hero-2 p-5 text-white shadow-card">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/20">
            <Globe size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[17px] font-bold leading-tight">{live ? "Profilingiz ochiq" : "Profil hozircha yopiq"}</div>
            <div className="text-[13px] opacity-90">
              {live ? "Havolani reklama, Instagram yoki ota-onalar guruhiga qo'ying" : "Yoqsangiz, sahifa Telegram'siz ham ochiladi"}
            </div>
          </div>
          <Switch
            checked={p.public}
            disabled={busy}
            onChange={(on) => {
              const next = { ...p, public: on }
              setP(next)
              void save(next)
            }}
          />
        </div>
        {live && (
          <div className="grid grid-cols-3 gap-2 pt-1">
            <Button size="sm" variant="secondary" className="bg-white/95 text-pen" onClick={() => openLink(view.link)}>
              <Eye size={16} /> Ko'rish
            </Button>
            <Button size="sm" variant="secondary" className="bg-white/95 text-pen" onClick={share}>
              <Send size={16} /> Ulashish
            </Button>
            <Button
              size="sm"
              variant="secondary"
              className="bg-white/95 text-pen"
              onClick={() => {
                void navigator.clipboard?.writeText(view.link)
                haptic.tap()
                toast.success("Havola nusxalandi")
              }}
            >
              <Copy size={16} /> Nusxa
            </Button>
          </div>
        )}
      </div>

      <Section title="Avtomatik statistika" footer="TestAI hisoblaydi. O'quvchilar ismi ko'rsatilmaydi; 3 tadan kam natija bo'lsa sahifada chiqmaydi.">
        <div className="grid grid-cols-2 gap-2 p-3">
          {[
            [st.students, "o'quvchi"],
            [st.tests, "o'tkazilgan test"],
            [st.attempts, "topshirilgan ish"],
            [`${st.avg}%`, "o'rtacha natija"],
          ].map(([v, l]) => (
            <div key={l as string} className="rounded-2xl bg-paper p-3">
              <div className="text-[22px] font-bold tabular tracking-[-0.02em]">{v}</div>
              <div className="text-[12px] text-hint">{l}</div>
            </div>
          ))}
        </div>
        <div className="space-y-3 border-t border-line px-4 py-3">
          <label className="flex items-center justify-between gap-3">
            <span className="text-[15px]">Statistikani sahifada ko'rsatish</span>
            <Switch checked={p.showStats} onChange={(v) => set({ showStats: v })} label="Statistikani sahifada ko'rsatish" />
          </label>
          {st.center && (
            <label className="flex items-center justify-between gap-3">
              <span className="min-w-0 text-[15px]">
                Markaz nomini ko'rsatish <span className="text-hint">({st.center})</span>
              </span>
              <Switch checked={p.showCenter} onChange={(v) => set({ showCenter: v })} label="Markaz nomini ko'rsatish" />
            </label>
          )}
        </div>
      </Section>
      </div>

      <div className="space-y-5">
      <div className="space-y-4 rounded-card bg-card p-4 shadow-card">
        <Field label="Ism familiya">
          <Input value={p.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fan">
            <Input value={p.subject} maxLength={60} placeholder="Matematika" onChange={(e) => set({ subject: e.target.value })} />
          </Field>
          <Field label="Tajriba (yil)">
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={60}
              value={p.years || ""}
              placeholder="5"
              onChange={(e) => set({ years: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })}
            />
          </Field>
        </div>
        <Field label="Shahar / tuman">
          <Input value={p.city} maxLength={60} placeholder="Toshkent, Chilonzor" onChange={(e) => set({ city: e.target.value })} />
        </Field>
        <Field label="O'zim haqimda" hint={`${p.bio.length}/800 · Nimaga tayyorlaysiz, qanday natijalar, dars formati`}>
          <Textarea
            rows={5}
            maxLength={800}
            value={p.bio}
            placeholder="Masalan: DTM va Milliy sertifikatga tayyorlayman. Har hafta sinov testi, har bir o'quvchiga shaxsiy tahlil."
            onChange={(e) => set({ bio: e.target.value })}
          />
        </Field>
        <Field label="Telegram username (darsga yozilish uchun)" hint="Bo'sh qoldirsangiz, «Telegram'da yozish» tugmasi chiqmaydi">
          <Input value={p.contact} placeholder="@ustoz_aziz" onChange={(e) => set({ contact: e.target.value.trim() })} />
        </Field>
        <Field label="Havola nomi" hint={<span className="break-all">…/api/p/{p.slug || "nom"}</span>}>
          <Input
            value={p.slug}
            maxLength={32}
            onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
          />
        </Field>
      </div>

      <div className="space-y-2">
        <Button size="lg" className="w-full" disabled={busy || !dirty} onClick={() => save()}>
          {busy ? "Saqlanmoqda…" : view.saved && !dirty ? "Saqlangan" : "Saqlash"}
        </Button>
        {live && (
          <Button size="lg" variant="ghost" className="w-full" onClick={() => openLink(view.link)}>
            <ExternalLink size={18} /> Sahifani ochish
          </Button>
        )}
      </div>
      </div>
      </div>
    </Screen>
  )
}
