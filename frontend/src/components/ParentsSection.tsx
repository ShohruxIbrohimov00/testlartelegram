import { useEffect, useState } from "react"
import { Copy, HeartHandshake, RefreshCw, Send, Trash2, UserPlus } from "lucide-react"
import { Avatar } from "@/components/Avatar"
import { ConfirmModal } from "@/components/ConfirmModal"
import { Button } from "@/components/ui/button"
import { Row, Section } from "@/components/ui/card"
import { Callout } from "@/components/ui/feedback"
import { Sheet } from "@/components/ui/modal"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { fmtDateTime } from "@/lib/exam"
import { haptic, openLink } from "@/lib/telegram"

/**
 * Ota-onani ulash: havolani bosgan ota-onaga bot har test natijasini va yakshanba kuni haftalik hisobot yuboradi.
 * self — o'quvchi o'zi (Natijalarim), aks holda guruh admini o'quvchi sahifasida.
 */
export function ParentsSection({
  studentId,
  studentName,
  self,
  initial,
  onCount,
}: {
  studentId: string
  studentName: string
  self?: boolean
  /** Sahifa o'zi yuklagan bo'lsa, qayta so'ralmaydi */
  initial?: api.ParentView
  onCount?: (n: number) => void
}) {
  const [view, setView] = useState<api.ParentView | null>(initial ?? null)
  const [hidden, setHidden] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [removing, setRemoving] = useState<api.ParentItem | null>(null)

  useEffect(() => {
    if (!studentId || initial) return
    api
      .getParents(studentId)
      .then(setView)
      .catch(() => setHidden(true)) // ruxsat yo'q yoki demo — bo'limni ko'rsatmaymiz
  }, [studentId, initial])
  const count = view?.parents.length
  useEffect(() => {
    if (count !== undefined) onCount?.(count)
  }, [count]) // eslint-disable-line react-hooks/exhaustive-deps

  if (hidden || !view) return null
  const parents = view.parents

  return (
    <>
      <Section
        title={`Ota-ona · ${parents.length}`}
        footer={
          self
            ? "Ulangan ota-onangizga har test natijangiz va har yakshanba haftalik hisobot botdan keladi."
            : "Ulangan ota-onaga test natijalari, haftalik hisobot va kurs to'lovi xabari botdan keladi."
        }
      >
        {parents.map((p) => (
          <Row
            key={p.tg}
            leading={<Avatar name={p.name || "Ota-ona"} size={40} />}
            title={p.name || "Ota-ona"}
            subtitle={`Ulangan: ${fmtDateTime(p.linkedAt)}`}
            trailing={
              <Button size="icon-sm" variant="danger-soft" aria-label="Uzish" onClick={() => setRemoving(p)}>
                <Trash2 size={15} />
              </Button>
            }
          />
        ))}
        <Row
          onClick={() => setSheet(true)}
          chevron
          leading={
            <span className="grid h-10 w-10 place-items-center rounded-full bg-pen-soft text-pen">
              <UserPlus size={19} />
            </span>
          }
          title={parents.length ? "Yana ulash" : "Ota-onani ulash"}
          subtitle="Havolani ota-onaga Telegram'da yuboring"
        />
      </Section>

      <InviteSheet
        open={sheet}
        onClose={() => setSheet(false)}
        studentId={studentId}
        studentName={studentName}
        self={self}
        view={view}
        onView={setView}
      />

      <ConfirmModal
        open={removing !== null}
        onClose={() => setRemoving(null)}
        danger
        title="Ota-onani uzasizmi?"
        text={`${removing?.name || "Ota-ona"} endi natijalar va haftalik hisobotni olmaydi. Keyin havola orqali qayta ulanishi mumkin.`}
        confirmLabel="Uzish"
        onConfirm={async () => {
          if (!removing) return
          setView(await api.removeParent(studentId, removing.tg))
          haptic.success()
        }}
      />
    </>
  )
}

function InviteSheet({
  open,
  onClose,
  studentId,
  studentName,
  self,
  view,
  onView,
}: {
  open: boolean
  onClose: () => void
  studentId: string
  studentName: string
  self?: boolean
  view: api.ParentView
  onView: (v: api.ParentView) => void
}) {
  const [failed, setFailed] = useState(false)
  const [rotateAsk, setRotateAsk] = useState(false)

  // Havola birinchi marta kerak bo'lganda yaratiladi (yaratilguncha — spinner)
  useEffect(() => {
    if (!open || view.link) return
    api
      .parentInvite(studentId)
      .then(onView)
      .catch((e) => {
        setFailed(true)
        toast.error("Havola yaratilmadi", (e as Error)?.message)
      })
  }, [open, view.link, studentId, onView])

  const text = self
    ? "Assalomu alaykum! Test natijalarimni Telegram'da kuzatib borishingiz uchun shu havolani bosing 👇"
    : `Assalomu alaykum! ${studentName}ning test natijalari va haftalik hisobotini Telegram'da olish uchun shu havolani bosing 👇`

  const copy = () => {
    void navigator.clipboard?.writeText(`${text}\n${view.link}`)
    haptic.success()
    toast.success("Nusxalandi")
  }

  return (
    <>
      <Sheet
        open={open && !rotateAsk}
        onClose={onClose}
        title="Ota-onani ulash"
        description="Ota-ona havolani bosib botni ochadi — shu bilan ulanadi. Ko'pi bilan 4 kishi ulanishi mumkin."
        footer={
          view.link && (
            <div className="flex gap-2">
              <Button size="lg" variant="quiet" className="w-auto px-4" onClick={copy} aria-label="Nusxalash">
                <Copy size={18} />
              </Button>
              <Button
                size="lg"
                className="flex-1"
                onClick={() =>
                  openLink(`https://t.me/share/url?url=${encodeURIComponent(view.link)}&text=${encodeURIComponent(text)}`)
                }
              >
                <Send size={18} /> Telegram'da yuborish
              </Button>
            </div>
          )
        }
      >
        <div className="space-y-3 pb-2">
          {!view.link ? (
            <div className="grid place-items-center py-6 text-pen">
              {failed ? <p className="text-sm text-hint">Havola yaratilmadi. Keyinroq qayta urining.</p> : <Spinner size={22} />}
            </div>
          ) : (
            <>
              <Callout icon={<HeartHandshake size={18} />}>
                Har test yakunlanganda: ball, guruhdagi o'rin va guruh o'rtachasi. Yakshanba kuni — haftalik hisobot.
                Topshirilmagan testlar ham aytiladi.
              </Callout>
              <button
                type="button"
                onClick={copy}
                className="w-full break-all rounded-2xl bg-raised px-4 py-3 text-left text-sm font-medium text-ink active:bg-line"
              >
                {view.link}
              </button>
              <button
                type="button"
                onClick={() => setRotateAsk(true)}
                className="flex items-center gap-1.5 px-1 text-sm font-semibold text-pen"
              >
                <RefreshCw size={14} /> Yangi havola (eskisi ishlamay qoladi)
              </button>
            </>
          )}
        </div>
      </Sheet>

      <ConfirmModal
        open={open && rotateAsk}
        onClose={() => setRotateAsk(false)}
        title="Yangi havola yaratilsinmi?"
        text="Eski havola ishlamay qoladi. Allaqachon ulangan ota-onalar uzilmaydi."
        confirmLabel="Yangi havola"
        onConfirm={async () => {
          onView(await api.parentInvite(studentId, true))
          haptic.success()
        }}
      />
    </>
  )
}
