import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { BookOpenCheck, Clock, GraduationCap, Library, ListChecks, Sparkles } from "lucide-react"
import { LibraryTabs } from "@/components/LibraryTabs"
import { Screen } from "@/components/Screen"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/modal"
import { EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { ChipTabs } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { SearchInput } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import * as api from "@/lib/api"
import { useKept } from "@/lib/nav"
import { FORMATS } from "@/lib/examFormats"
import { haptic } from "@/lib/telegram"
import type { CatalogCategory, CatalogItem } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useDraft } from "@/store/draft"

type Filter = "all" | CatalogCategory

const CATS: Record<CatalogCategory, { label: string; tone: string }> = {
  dtm: { label: "DTM", tone: FORMATS.dtm.tone },
  cert: { label: "Milliy sertifikat", tone: FORMATS.cert.tone },
  sat: { label: "SAT", tone: FORMATS.sat.tone },
  ielts: { label: "IELTS", tone: FORMATS.ielts.tone },
  cefr: { label: "CEFR", tone: FORMATS.cefr.tone },
  school: { label: "Maktab fanlari", tone: "from-amber-500 to-orange-600" },
}

/** Tayyor testlar: TestAI tuzgan namunaviy testlar — bir bosishda olinadi va guruhga yuboriladi */
export function CatalogPage() {
  const navigate = useNavigate()
  const draft = useDraft()
  const [items, setItems] = useState<CatalogItem[] | null>(null)
  const [error, setError] = useState("")
  const [filter, setFilter] = useKept<Filter>("cat-filter", "all")
  const [subject, setSubject] = useKept("cat-subject", "all")
  const [q, setQ] = useKept("cat-q", "")
  const [open, setOpen] = useState<CatalogItem | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api
      .getCatalog()
      .then(setItems)
      .catch((e) => setError(e?.message || "Yuklanmadi"))
  }, [])

  const tabs = useMemo(() => {
    const has = new Set(items?.map((i) => i.category))
    return [
      { value: "all" as Filter, label: "Hammasi" },
      ...(Object.keys(CATS) as CatalogCategory[]).filter((c) => has.has(c)).map((c) => ({ value: c as Filter, label: CATS[c].label })),
    ]
  }, [items])

  const take = async (it: CatalogItem) => {
    setBusy(true)
    try {
      const full = await api.getCatalogItem(it.id)
      haptic.success()
      draft.set({
        title: full.title,
        mode: "questions",
        questions: full.questions ?? [],
        draftId: null,
        format: full.format ?? null,
        sections: full.sections ?? [],
        booklet: [],
        examMinutes: full.format ? full.minutes : 0,
        track: "",
        catalogId: full.id,
        origin: full.format ? "/teacher/catalog" : null,
      })
      setOpen(null)
      // Oddiy test — avval savollarni ko'rib, xohlasa tahrirlaydi; imtihon — to'g'ri yuborishga
      navigate(full.format ? "/teacher/launch" : "/teacher/edit")
    } catch (e: any) {
      toast.error("Test olinmadi", e?.message)
    } finally {
      setBusy(false)
    }
  }

  if (error) return <Screen title="Tayyor testlar"><EmptyState title="Katalog yuklanmadi" text={error} /></Screen>
  if (!items)
    return (
      <Screen title="Tayyor testlar">
        <PageSkeleton />
      </Screen>
    )

  const inCat = items.filter((i) => filter === "all" || i.category === filter)
  const subjects = [...new Set(inCat.map((i) => i.subject))].sort()
  const sub = subjects.includes(subject) ? subject : "all"
  const s = q.trim().toLowerCase()
  const list = inCat.filter((i) => (sub === "all" || i.subject === sub) && (!s || `${i.title} ${i.subject}`.toLowerCase().includes(s)))

  return (
    <Screen title="Tayyor testlar">
      <LibraryTabs value="catalog" />
      <ChipTabs value={filter} onChange={setFilter} items={tabs} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <SearchInput value={q} onChange={setQ} placeholder="Test nomi yoki fan" className="min-w-0 flex-1" />
        {subjects.length > 1 && (
          <Select title="Fan" className="bg-card shadow-card sm:w-[240px]" value={sub} onChange={setSubject} options={[{ value: "all", label: "Hamma fanlar" }, ...subjects.map((x) => ({ value: x, label: x }))]} />
        )}
      </div>
      {list.length === 0 && <p className="py-8 text-center text-sm text-hint">Bunday test topilmadi.</p>}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(340px,1fr))]">
        {list.map((it) => (
          <button
            key={it.id}
            type="button"
            onClick={() => setOpen(it)}
            className="flex w-full items-stretch gap-3 overflow-hidden rounded-card bg-card p-3 text-left shadow-card transition-transform active:scale-[0.99]"
          >
            <span className={cn("grid w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br text-white", CATS[it.category].tone)}>
              {it.category === "school" ? <BookOpenCheck size={22} /> : <GraduationCap size={22} />}
            </span>
            <span className="min-w-0 flex-1 py-0.5">
              <span className="block text-[12px] font-semibold text-hint">
                {CATS[it.category].label} · {it.subject}
                {it.level ? ` · ${it.level}` : ""}
              </span>
              <span className="mt-0.5 block font-semibold leading-snug">{it.title}</span>
              <span className="mt-1 flex items-center gap-3 text-[12px] text-hint tabular">
                <span className="flex items-center gap-1">
                  <ListChecks size={13} /> {it.count} ta
                </span>
                <span className="flex items-center gap-1">
                  <Clock size={13} /> {it.minutes} daq
                </span>
              </span>
            </span>
          </button>
        ))}
      </div>

      <p className="px-1 text-center text-[12px] leading-snug text-hint">
        Savollar TestAI jamoasi tomonidan rasmiy formatlarga mos qilib tuzilgan. Olingan testni o'zgartirishingiz, guruhga yuborishingiz yoki mashq uchun ochishingiz mumkin.
      </p>

      <Sheet
        open={!!open}
        onClose={() => setOpen(null)}
        title={open?.title}
        description={open ? `${CATS[open.category].label} · ${open.subject}${open.level ? ` · ${open.level}` : ""}` : undefined}
        footer={
          open && (
            <Button size="lg" className="w-full" disabled={busy} onClick={() => take(open)}>
              <Sparkles size={18} /> {busy ? "Yuklanmoqda…" : "Shu testni olish"}
            </Button>
          )
        }
      >
        {open && (
          <div className="space-y-4 pb-2">
            <p className="text-[15px] leading-relaxed">{open.desc}</p>
            <div className="flex flex-wrap gap-2">
              <Badge tone="primary">{open.count} ta savol</Badge>
              <Badge>{open.minutes} daqiqa</Badge>
              {open.format && <Badge tone="success">{FORMATS[open.format].short} formati</Badge>}
            </div>
            {open.sections && open.sections.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-[13px] font-semibold text-hint">Bo'limlar</h3>
                {open.sections.map((s) => (
                  <div key={s.id} className="flex justify-between gap-3 rounded-xl bg-paper px-3 py-2 text-[14px]">
                    <span className="min-w-0 truncate">{s.title}</span>
                    <span className="shrink-0 text-hint tabular">{s.count ? `${s.count} ta` : "og'zaki"}</span>
                  </div>
                ))}
              </div>
            )}
            {open.preview && open.preview.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-hint">
                  <Library size={14} /> Namuna savollar
                </h3>
                {open.preview.map((p, i) => (
                  <p key={i} className="rounded-xl bg-paper px-3 py-2 text-[14px] leading-snug">
                    {i + 1}. {p}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </Sheet>
    </Screen>
  )
}
