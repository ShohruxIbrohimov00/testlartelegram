import { useState } from "react"
import { BookOpen, Layers, Plus, Swords, Trash2 } from "lucide-react"
import { ActionSheet } from "@/components/ui/action-sheet"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import type { LibraryItem } from "@/lib/api"
import { libraryOnly, libraryOpen } from "@/lib/library"
import type { Test } from "@/lib/types"
import { useTests } from "@/store/tests"

/**
 * Guruh kutubxonasi (o'qituvchi): qaysi testlar mashq uchun ochiq va o'quvchilar qanchalik mashq qilyapti.
 * Mashq reytingga ta'sir qilmaydi.
 */
export function GroupLibrary({
  items,
  tests,
  onChanged,
}: {
  items: LibraryItem[]
  /** Guruhning barcha testlari — kutubxonaga qo'shish uchun */
  tests: Test[]
  onChanged: () => void
}) {
  const setLibrary = useTests((s) => s.setLibrary)
  const [menu, setMenu] = useState<Test | null>(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const candidates = tests.filter((t) => !t.library && t.mode !== "sheet" && t.questions > 0)

  const toggle = async (t: Test, on: boolean) => {
    setBusy(t.id)
    try {
      await setLibrary(t.id, on)
      toast.success(on ? "Kutubxonaga qo'shildi" : "Kutubxonadan olindi")
      onChanged()
    } catch (e: any) {
      toast.error("Bo'lmadi", e?.message)
    } finally {
      setBusy(null)
    }
  }

  const toggleShare = async (t: Test, on: boolean) => {
    setBusy(t.id)
    try {
      const u = await api.setShareable(t.id, on)
      useTests.setState((s) => ({ tests: s.tests.map((x) => (x.id === u.id ? { ...x, shareable: u.shareable } : x)) }))
      toast.success(
        on ? "Chaqiruvga ochildi" : "Chaqiruv yopildi",
        on ? "O'quvchilar mashqdan keyin do'stlarini chaqira oladi — guruhdan tashqaridagilar ham" : undefined,
      )
      onChanged()
    } catch (e: any) {
      toast.error("Bo'lmadi", e?.message)
    } finally {
      setBusy(null)
    }
  }

  const addButton = candidates.length > 0 && (
    <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
      <Plus size={16} /> Qo'shish
    </Button>
  )

  return (
    <>
      {items.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={24} />}
          title="Kutubxona bo'sh"
          text="Kutubxonadagi testlarni o'quvchilar istalgan vaqtda mashq qiladi. Natija reytingga ta'sir qilmaydi."
          action={addButton || undefined}
        />
      ) : (
        <Section
          title={`${items.length} ta test`}
          action={addButton}
          footer="Rasmiy o'tkazilayotgan test yopilgandan keyin mashqqa ochiladi. Foiz — o'quvchilar eng yaxshi natijasining o'rtachasi."
        >
          {items.map(({ test: t, students, attempts, avgBest }) => {
            const open = libraryOpen(t)
            return (
              <Row
                key={t.id}
                onClick={() => setMenu(t)}
                leading={
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
                    {t.mode === "cards" ? <Layers size={18} /> : <BookOpen size={18} />}
                  </span>
                }
                title={t.title}
                subtitle={
                  t.shareable && open
                    ? `⚔️ Chaqiruvga ochiq${students > 0 ? ` · ${students} o'quvchi` : ""}`
                    : !open
                    ? "Test yopilgach mashqqa ochiladi"
                    : students > 0
                      ? `${students} o'quvchi · ${attempts} marta`
                      : t.mode === "cards"
                        ? `${t.questions} ta karta`
                        : "Hali hech kim mashq qilmagan"
                }
                trailing={
                  students > 0 && t.mode !== "cards" ? (
                    <span className="tabular font-semibold">{avgBest}%</span>
                  ) : libraryOnly(t) ? (
                    <Badge tone="primary">Faqat mashq</Badge>
                  ) : undefined
                }
              />
            )
          })}
        </Section>
      )}

      <ActionSheet
        open={!!menu}
        onClose={() => setMenu(null)}
        title={menu?.title}
        actions={
          menu
            ? [
                ...(menu.mode === "questions"
                  ? [
                      {
                        label: menu.shareable ? "Chaqiruvni yopish" : "Do'stlarga chaqiruvga ochish",
                        icon: <Swords size={18} />,
                        onSelect: () => toggleShare(menu, !menu.shareable),
                      },
                    ]
                  : []),
                {
                  label: "Kutubxonadan olish",
                  icon: <Trash2 size={18} />,
                  danger: true,
                  onSelect: () => toggle(menu, false),
                },
              ]
            : []
        }
      />

      <Sheet
        open={adding}
        onClose={() => setAdding(false)}
        title="Kutubxonaga qo'shish"
        description="Guruhga xabar boradi: o'quvchilar testni istalgan vaqtda mashq qila oladi."
      >
        <div className="-mx-2 pb-3">
          {candidates.map((t) => (
            <Row
              key={t.id}
              onClick={busy ? undefined : () => toggle(t, true).then(() => setAdding(false))}
              title={t.title}
              subtitle={`${t.questions} ta ${t.mode === "cards" ? "karta" : "savol"}${
                t.status === "active" || t.status === "scheduled" ? " · yopilgach ochiladi" : ""
              }`}
              trailing={<Plus size={18} className="text-pen" />}
            />
          ))}
        </div>
      </Sheet>
    </>
  )
}
