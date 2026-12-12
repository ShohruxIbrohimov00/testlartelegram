import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { AlertTriangle, BookOpen, Eye, FileUp, ListChecks, PenLine, Plus, Search, SearchX, ShieldCheck, Trash2, Upload, Users } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { ConfirmModal } from "@/components/ConfirmModal"
import { LibraryTabs } from "@/components/LibraryTabs"
import { Screen } from "@/components/Screen"
import { BookCard, BookCover, BookTaskSheet, BookUploadSheet, dueText, pagesText } from "@/components/book/BookKit"
import { Button } from "@/components/ui/button"
import { Row, Section, StatStrip } from "@/components/ui/card"
import { Callout, EmptyState, PageSkeleton } from "@/components/ui/feedback"
import { Field, Input, SearchInput } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { Tabs } from "@/components/ui/tabs"
import { DataTable, Pill } from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { useKept } from "@/lib/nav"
import type { BookReader, BookView } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useMyGroups } from "@/store/teacherData"

function ago(ms?: number): string {
  if (!ms) return "—"
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000))
  if (m < 60) return m < 1 ? "hozirgina" : `${m} daq oldin`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} soat oldin`
  const d = Math.round(h / 24)
  return d < 30 ? `${d} kun oldin` : new Date(ms).toLocaleDateString("ru-RU")
}

const PROTECT = [
  { t: "Asl fayl berilmaydi", d: "PDF shu qurilmada sahifa-rasmga aylanadi, o'quvchi faqat rasmni ko'radi" },
  { t: "Faqat a'zolarga", d: "Guruh yoki kanaldan chiqqan o'quvchiga kitob shu zahoti yopiladi" },
  { t: "Yuklab olib bo'lmaydi", d: "Saqlash, nusxa, chop etish yopiq; oyna fokusdan chiqsa sahifa yashirinadi" },
  { t: "Ko'chirishga urinish ko'rinadi", d: "Juda tez varaqlagan o'quvchi to'xtatiladi va sizga belgi chiqadi" },
]

/** /teacher/books — o'qituvchining kitoblari */
export function TeacherBooks() {
  const navigate = useNavigate()
  const groups = useMyGroups()
  const [books, setBooks] = useState<BookView[] | null>(null)
  const [upload, setUpload] = useState(false)
  const [q, setQ] = useKept("books-q", "")
  useEffect(() => {
    api
      .getBooks()
      .then((r) => setBooks(r.books.filter((b) => b.role !== "student")))
      .catch(() => setBooks([]))
  }, [])

  const readers = (books ?? []).reduce((s, b) => s + (b.readers ?? 0), 0)
  const pages = (books ?? []).reduce((s, b) => s + b.total, 0)
  const protect = (
    <section className="rounded-card bg-card p-5 shadow-card">
      <h2 className="flex items-center gap-2 text-[16px] font-bold">
        <ShieldCheck size={18} className="text-pen" /> Kitob qanday himoyalanadi
      </h2>
      <ul className="mt-3 space-y-3">
        {PROTECT.map((p) => (
          <li key={p.t} className="text-[13.5px] leading-snug">
            <div className="font-semibold">{p.t}</div>
            <div className="text-hint">{p.d}</div>
          </li>
        ))}
      </ul>
      <p className="mt-3 border-t border-line pt-3 text-[12.5px] leading-snug text-hint">
        Skrinshotni Telegram ilovasi ichida to'liq o'chirib bo'lmaydi: Telegram bunday imkoniyat bermagan. Sahifalarga suv belgisi qo'yilmaydi.
      </p>
    </section>
  )

  if (!books)
    return (
      <Screen title="Kitoblar">
        <PageSkeleton />
      </Screen>
    )

  return (
    <Screen
      title="Kitoblar"
      actions={
        books.length > 0 && (
          <Button size="icon" variant="secondary" aria-label="Kitob yuklash" onClick={() => setUpload(true)} className="lg:hidden">
            <Plus size={20} strokeWidth={2.4} />
          </Button>
        )
      }
      aside={
        <div className="flex flex-col gap-5">
          {books.length > 0 && (
            <StatStrip
              className="hidden lg:flex"
              items={[
                { label: "Kitob", value: books.length },
                { label: "Bet", value: pages },
                { label: "O'qiyapti", value: readers, tone: "pen" },
              ]}
            />
          )}
          {books.length > 0 && (
            <Button size="lg" className="hidden lg:flex" onClick={() => setUpload(true)} disabled={groups.length === 0}>
              <Upload size={18} /> Kitob yuklash
            </Button>
          )}
          <div className={cn(books.length > 0 && "max-lg:hidden")}>{protect}</div>
        </div>
      }
    >
      <LibraryTabs value="books" />
      {books.length === 0 ? (
        <section className="overflow-hidden rounded-card bg-card shadow-card">
          <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
            <div className="flex shrink-0 gap-2">
              {["a1", "b7", "c3"].map((id, i) => (
                <BookCover
                  key={id}
                  b={{ id, title: ["Algebra", "English Grammar", "Fizika"][i], total: 1 }}
                  className={cn("w-[72px] [container-type:inline-size]", i === 1 && "-translate-y-2")}
                />
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-[19px] font-bold leading-snug tracking-[-0.015em]">Darsligingizni o'quvchilarga ilova ichida bering</h2>
              <p className="mt-1 text-[14px] leading-snug text-hint">
                PDF yuklang — o'quvchilar uni faqat shu yerda o'qiydi. Sahifalarga izoh qo'ying, betlardan vazifa bering
                va kim qancha o'qiganini ko'ring.
              </p>
              <Button size="lg" className="mt-4" onClick={() => setUpload(true)} disabled={groups.length === 0}>
                <FileUp size={18} /> Birinchi kitobni yuklash
              </Button>
              {groups.length === 0 && <p className="mt-2 text-[13px] text-hint">Avval botni guruhingizga admin qilib qo'shing.</p>}
            </div>
          </div>
        </section>
      ) : (
        <>
          {books.length > 6 && <SearchInput value={q} onChange={setQ} placeholder="Kitob nomi" />}
          <div className="grid gap-3 lg:grid-cols-2">
            {books
              .filter((b) => books.length <= 6 || b.title.toLowerCase().includes(q.trim().toLowerCase()))
              .map((b) => (
                <BookCard key={b.id} b={b} onClick={() => navigate(`/teacher/books/${b.id}`)} />
              ))}
          </div>
        </>
      )}
      <BookUploadSheet
        open={upload}
        onClose={() => setUpload(false)}
        groups={groups}
        onDone={(b) => {
          setUpload(false)
          navigate(`/teacher/books/${b.id}`)
        }}
      />
    </Screen>
  )
}

/** /teacher/books/:id — kim qancha o'qidi, vazifalar, sozlamalar */
export function TeacherBook() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const groups = useMyGroups()
  const [book, setBook] = useState<BookView | null>(null)
  const [readers, setReaders] = useState<BookReader[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<"readers" | "tasks">("readers")
  const [q, setQ] = useState("")
  const [taskSheet, setTaskSheet] = useState(false)
  const [resume, setResume] = useState(false)
  const [edit, setEdit] = useState(false)
  const [del, setDel] = useState(false)

  const load = useCallback(() => {
    api.getBook(id).then(setBook).catch((e) => setError((e as Error).message))
    api
      .getBookReaders(id)
      .then((r) => setReaders(r.readers))
      .catch(() => setReaders([]))
  }, [id])
  useEffect(load, [load])

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (readers ?? []).filter((r) => !s || r.name.toLowerCase().includes(s))
  }, [readers, q])

  if (error)
    return (
      <Screen back="/teacher/books">
        <EmptyState icon={<SearchX size={26} />} title="Kitob ochilmadi" text={error} action={<Button onClick={() => navigate("/teacher/books")}>Kitoblarga qaytish</Button>} />
      </Screen>
    )
  if (!book)
    return (
      <Screen back="/teacher/books" title="Kitob">
        <PageSkeleton />
      </Screen>
    )

  const owner = book.role === "owner"
  const total = book.total
  const started = (readers ?? []).filter((r) => r.seen > 0).length
  const avg = readers?.length ? Math.round((readers.reduce((s, r) => s + r.seen / total, 0) / readers.length) * 100) : 0
  const blocked = (readers ?? []).filter((r) => r.blocked).length
  const doneOf = (r: BookReader) => book.tasks.filter((t) => r.done?.[t.id]).length

  const aside = (
    <>
      <section className="flex gap-4 rounded-card bg-card p-4 shadow-card">
        <BookCover b={book} className="w-[92px] shrink-0 [container-type:inline-size]" />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="text-[13px] text-hint">{book.author || "Muallif ko'rsatilmagan"}</div>
          <div className="mt-0.5 text-[13px] text-hint">{total} bet</div>
          <div className="mt-2 flex flex-wrap gap-1">
            {book.groups.map((g) => (
              <span key={g.id} className="rounded-full bg-raised px-2.5 py-0.5 text-[12px] font-medium text-ink/80">
                {g.name}
              </span>
            ))}
          </div>
        </div>
      </section>
      <div className="grid grid-cols-2 gap-2">
        <Button disabled={!book.ready && book.uploaded === 0} onClick={() => navigate(`/book/${book.id}`)}>
          <Eye size={17} /> Ochish
        </Button>
        <Button variant="secondary" onClick={() => setTaskSheet(true)}>
          <ListChecks size={17} /> Vazifa
        </Button>
      </div>
      <StatStrip
        items={[
          { label: "O'qiyapti", value: `${started}/${readers?.length ?? 0}`, tone: "pen" },
          { label: "O'rtacha", value: `${avg}%` },
          { label: "Vazifa", value: book.tasks.length },
        ]}
      />
      {owner && (
        <Section title="Sozlamalar">
          <Row chevron onClick={() => setEdit(true)} leading={<PenLine size={18} className="text-hint" />} title="Nomi va guruhlar" />
          <Row onClick={() => setDel(true)} leading={<Trash2 size={18} className="text-danger" />} title={<span className="text-danger">Kitobni o'chirish</span>} />
        </Section>
      )}
    </>
  )

  return (
    <Screen back="/teacher/books" title={book.title} subtitle={`${book.members ?? 0} ta o'quvchiga ochiq`} aside={aside}>
      {!book.ready && (
        <Callout
          tone="warning"
          icon={<AlertTriangle size={18} />}
          action={
            owner ? (
              <Button size="sm" variant="secondary" onClick={() => setResume(true)}>
                Davom ettirish
              </Button>
            ) : undefined
          }
        >
          Yuklash tugallanmagan: {book.uploaded}/{total} bet. Kitob o'quvchilarga hali ochilmagan — o'sha faylni qayta tanlab davom ettiring.
        </Callout>
      )}
      {blocked > 0 && (
        <Callout tone="danger" icon={<AlertTriangle size={18} />}>
          {blocked} ta o'quvchi kitobni juda tez varaqlagan (ko'chirib olishga urinish bo'lishi mumkin). Ular jadvalda belgilangan.
        </Callout>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "readers", label: `O'quvchilar · ${readers?.length ?? 0}` },
          { value: "tasks", label: `Vazifalar · ${book.tasks.length}` },
        ]}
      />

      {tab === "readers" &&
        (!readers ? (
          <PageSkeleton />
        ) : readers.length === 0 ? (
          <EmptyState icon={<Users size={24} />} title="Guruhda o'quvchi yo'q" text="Kitob biriktirilgan guruhlarga a'zolar qo'shilgach, ular shu yerda ko'rinadi." />
        ) : (
          <>
            {readers.length > 8 && (
              <div className="relative">
                <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-hint" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="O'quvchini qidirish" className="pl-10" />
              </div>
            )}
            <div className="hidden lg:block">
              <DataTable<BookReader>
                rows={rows}
                rowKey={(r) => r.studentId}
                onRowClick={(r) => navigate(`/teacher/students/${r.studentId}`)}
                footer="«O'qigan» — o'quvchi kamida bir marta ochgan betlar ulushi."
                columns={[
                  {
                    key: "name",
                    label: "O'quvchi",
                    width: "minmax(0,1.6fr)",
                    sortValue: (r) => r.name,
                    render: (r) => (
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar id={r.studentId} name={r.name} size={34} />
                        <span className="truncate font-semibold">{r.name}</span>
                      </div>
                    ),
                  },
                  {
                    key: "seen",
                    label: "O'qigan",
                    width: "minmax(0,1.2fr)",
                    sortValue: (r) => r.seen,
                    render: (r) => (
                      <div className="flex items-center gap-3">
                        <Progress value={(r.seen / total) * 100} className="h-1.5 flex-1" tone={r.seen / total >= 0.7 ? "success" : "primary"} />
                        <span className="w-12 text-right text-[13px] tabular-nums text-hint">{Math.round((r.seen / total) * 100)}%</span>
                      </div>
                    ),
                  },
                  { key: "last", label: "Oxirgi bet", width: "100px", align: "right", sortValue: (r) => r.last ?? 0, render: (r) => <span className="tabular-nums">{r.last ?? "—"}</span> },
                  { key: "at", label: "Oxirgi kirish", width: "130px", sortValue: (r) => r.lastAt ?? 0, render: (r) => <span className="text-hint">{ago(r.lastAt)}</span> },
                  {
                    key: "tasks",
                    label: "Vazifa",
                    width: "90px",
                    align: "right",
                    sortValue: doneOf,
                    render: (r) => (book.tasks.length ? <span className="tabular-nums">{doneOf(r)}/{book.tasks.length}</span> : <span className="text-hint">—</span>),
                  },
                  {
                    key: "flag",
                    label: "",
                    width: "120px",
                    align: "right",
                    render: (r) => (r.blocked ? <Pill tone="red">Tez varaqlagan</Pill> : r.seen === 0 ? <Pill tone="muted">Ochmagan</Pill> : null),
                  },
                ]}
              />
            </div>
            <Section className="lg:hidden">
              {rows.map((r) => (
                <Row
                  key={r.studentId}
                  onClick={() => navigate(`/teacher/students/${r.studentId}`)}
                  leading={<Avatar id={r.studentId} name={r.name} />}
                  title={r.name}
                  subtitle={
                    r.seen ? `${Math.round((r.seen / total) * 100)}% o'qigan · ${r.last}-bet · ${ago(r.lastAt)}` : <span className="text-hint">Hali ochmagan</span>
                  }
                  trailing={
                    r.blocked ? (
                      <Pill tone="red">Tez</Pill>
                    ) : book.tasks.length ? (
                      <span className="text-[13px] tabular-nums text-hint">
                        {doneOf(r)}/{book.tasks.length}
                      </span>
                    ) : null
                  }
                />
              ))}
            </Section>
          </>
        ))}

      {tab === "tasks" &&
        (book.tasks.length === 0 ? (
          <EmptyState
            icon={<ListChecks size={24} />}
            title="Hali vazifa yo'q"
            text="Betlarni belgilab vazifa bering: o'quvchilarga guruhda e'lon boradi, kim bajarganini shu yerda ko'rasiz."
            action={
              <Button onClick={() => setTaskSheet(true)}>
                <Plus size={17} /> Vazifa berish
              </Button>
            }
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {book.tasks.map((t) => {
              const n = t.doneCount ?? 0
              const of = book.members ?? 0
              return (
                <div key={t.id} className="flex flex-col gap-2 rounded-card bg-card p-4 shadow-card">
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-pen-soft text-pen">
                      <BookOpen size={18} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold leading-snug">{t.title}</div>
                      <div className="text-[13px] text-hint">
                        {pagesText(t.from, t.to)}
                        {t.due ? ` · ${dueText(t.due)}` : ""}
                      </div>
                    </div>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="O'chirish"
                      onClick={async () => {
                        try {
                          setBook(await api.deleteBookTask(book.id, t.id))
                        } catch (e) {
                          toast.error("O'chirilmadi", (e as Error).message)
                        }
                      }}
                    >
                      <Trash2 size={15} />
                    </Button>
                  </div>
                  {t.text && <p className="whitespace-pre-wrap text-[13.5px] leading-snug text-ink/80">{t.text}</p>}
                  <div className="mt-auto flex items-center gap-3 pt-1">
                    <Progress value={of ? (n / of) * 100 : 0} className="h-1.5 flex-1" tone="success" />
                    <span className="text-[13px] tabular-nums text-hint">
                      {n}/{of} bajardi
                    </span>
                  </div>
                  <button type="button" onClick={() => navigate(`/book/${book.id}?page=${t.from}`)} className="self-start text-[13px] font-semibold text-pen hover:underline">
                    Betni ochish →
                  </button>
                </div>
              )
            })}
          </div>
        ))}

      <BookTaskSheet
        open={taskSheet}
        onClose={() => setTaskSheet(false)}
        book={book}
        onSaved={(b) => {
          setTaskSheet(false)
          setBook(b)
          setTab("tasks")
        }}
      />
      {owner && (
        <BookUploadSheet
          open={resume}
          onClose={() => setResume(false)}
          groups={groups}
          resume={book}
          onDone={(b) => {
            setResume(false)
            setBook(b)
          }}
        />
      )}
      {owner && <EditBookSheet open={edit} onClose={() => setEdit(false)} book={book} onSaved={(b) => setBook(b)} />}
      <ConfirmModal
        open={del}
        onClose={() => setDel(false)}
        danger
        title="Kitob o'chirilsinmi?"
        text="Sahifalar, izohlar, vazifalar va o'qish tarixi butunlay o'chadi. O'quvchilar kitobni boshqa ocha olmaydi."
        confirmLabel="O'chirish"
        onConfirm={async () => {
          await api.deleteBook(book.id)
          toast.success("Kitob o'chirildi")
          navigate("/teacher/books")
        }}
      />
    </Screen>
  )
}

function EditBookSheet({ open, onClose, book, onSaved }: { open: boolean; onClose: () => void; book: BookView; onSaved: (b: BookView) => void }) {
  const groups = useMyGroups()
  const [title, setTitle] = useState(book.title)
  const [author, setAuthor] = useState(book.author ?? "")
  const [picked, setPicked] = useState<string[]>(book.groups.map((g) => g.id))
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setTitle(book.title)
    setAuthor(book.author ?? "")
    setPicked(book.groups.map((g) => g.id))
  }, [open, book])
  // Hozirgi guruhlar (admin bo'lmasam ham) + men admin bo'lgan guruhlar
  const options = useMemo(() => {
    const out = [...book.groups]
    for (const g of groups) if (!out.some((x) => x.id === g.id)) out.push({ id: g.id, name: g.name })
    return out
  }, [book.groups, groups])
  const save = async () => {
    setBusy(true)
    try {
      onSaved(await api.setBookSettings(book.id, { title: title.trim(), author: author.trim(), groups: picked }))
      toast.success("Saqlandi")
      onClose()
    } catch (e) {
      toast.error("Saqlanmadi", (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Kitob sozlamalari"
      footer={
        <Button size="lg" className="w-full" loading={busy} disabled={!title.trim() || picked.length === 0} onClick={save}>
          Saqlash
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Kitob nomi">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Muallif">
          <Input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Kimlar o'qiydi">
          <div className="flex flex-wrap gap-2">
            {options.map((g) => {
              const on = picked.includes(g.id)
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked((p) => (on ? p.filter((x) => x !== g.id) : [...p, g.id]))}
                  className={cn(
                    "rounded-full px-3.5 py-2 text-[13.5px] font-semibold transition-colors",
                    on ? "bg-pen text-primary-fg" : "bg-raised text-ink/80 hover:bg-line",
                  )}
                >
                  {g.name}
                </button>
              )
            })}
          </div>
        </Field>
      </div>
    </Sheet>
  )
}
