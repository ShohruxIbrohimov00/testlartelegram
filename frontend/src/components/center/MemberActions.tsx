import { useState } from "react"
import { Check, Copy, Send, UserMinus, UserPlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Row } from "@/components/ui/card"
import { Callout } from "@/components/ui/feedback"
import { Field, Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/modal"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { haptic, openLink } from "@/lib/telegram"
import { cn } from "@/lib/utils"
import type { GroupOption, InviteResult } from "@/lib/types"

/* ---------------- Guruhlarni belgilash ---------------- */

function CheckRow({ on, title, note, onClick }: { on: boolean; title: string; note?: string; onClick: () => void }) {
  return (
    <Row
      onClick={onClick}
      leading={
        <span
          className={cn(
            "grid h-[22px] w-[22px] place-items-center rounded-md border-2 transition",
            on ? "border-pen bg-pen text-primary-fg" : "border-line",
          )}
        >
          {on && <Check size={14} strokeWidth={3} />}
        </span>
      }
      title={title}
      subtitle={note}
    />
  )
}

function GroupChecklist({
  groups,
  picked,
  onChange,
}: {
  groups: GroupOption[]
  picked: string[]
  onChange: (ids: string[]) => void
}) {
  const all = groups.length > 0 && picked.length === groups.length
  return (
    <div className="-mx-4">
      {groups.length > 1 && (
        <button
          type="button"
          className="px-4 pb-1 text-sm font-semibold text-pen"
          onClick={() => onChange(all ? [] : groups.map((g) => g.id))}
        >
          {all ? "Hammasini olib tashlash" : "Hammasini belgilash"}
        </button>
      )}
      {groups.map((g) => (
        <CheckRow
          key={g.id}
          on={picked.includes(g.id)}
          title={g.name}
          onClick={() => onChange(picked.includes(g.id) ? picked.filter((x) => x !== g.id) : [...picked, g.id])}
        />
      ))}
    </div>
  )
}

/* ---------------- Taklif: havolalar yaratish ---------------- */

/**
 * Guruhlarga taklif. student bo'lsa — tanilgan o'quvchi (havolalar unga botdan ham yuboriladi),
 * bo'lmasa — yangi o'quvchi (ism ixtiyoriy, havola nomi uchun).
 */
export function InviteSheet({
  open,
  onClose,
  centerId,
  groups,
  student,
}: {
  open: boolean
  onClose: () => void
  centerId: string
  groups: GroupOption[]
  student?: { id: string; name: string }
}) {
  // Bitta guruh bo'lsa — belgilangan; ko'p bo'lsa — admin o'zi tanlaydi
  const [picked, setPicked] = useState<string[]>(groups.length === 1 ? [groups[0].id] : [])
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<InviteResult | null>(null)

  const close = () => {
    onClose()
    setTimeout(() => setResult(null), 300)
  }

  if (result) return <InviteResultSheet open={open} onClose={close} result={result} />

  return (
    <Sheet
      open={open}
      onClose={close}
      title={student ? `${student.name}: guruhlarga qo'shish` : "Yangi o'quvchini taklif qilish"}
      description="Bot o'quvchini o'zi qo'sha olmaydi: har guruh uchun bir martalik taklif havolasi (1 kishi, 7 kun) yaratiladi."
      footer={
        <Button
          size="lg"
          disabled={picked.length === 0}
          loading={busy}
          onClick={async () => {
            setBusy(true)
            try {
              const r = await api.centerInvite(centerId, picked, student ? { studentId: student.id } : { name: name.trim() })
              haptic.success()
              setResult(r)
            } catch (e) {
              toast.error("Havola yaratilmadi", (e as Error)?.message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <UserPlus size={18} /> Havolalarni yaratish ({picked.length})
        </Button>
      }
    >
      <div className="space-y-4 pb-2">
        {!student && (
          <Field label="O'quvchi ismi" hint="Ixtiyoriy — havola nomida ko'rinadi, kim kirganini bilasiz.">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Masalan: Aziz Karimov" maxLength={32} />
          </Field>
        )}
        {groups.length === 0 ? (
          <p className="text-sm text-hint">Qo'shish uchun guruh yo'q — o'quvchi markazning barcha guruhlarida.</p>
        ) : (
          <GroupChecklist groups={groups} picked={picked} onChange={setPicked} />
        )}
      </div>
    </Sheet>
  )
}

function InviteResultSheet({ open, onClose, result }: { open: boolean; onClose: () => void; result: InviteResult }) {
  const ok = result.links.filter((l) => l.url)
  const bad = result.links.filter((l) => !l.url)
  const copy = (text: string, what: string) => {
    void navigator.clipboard?.writeText(text)
    haptic.success()
    toast.success(`${what} nusxalandi`)
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Taklif havolalari"
      description={ok.length ? "O'quvchiga yuboring — har havola bir marta ishlaydi." : undefined}
      footer={
        ok.length > 0 && (
          <div className="flex gap-2">
            <Button size="lg" variant="quiet" className="w-auto px-4" onClick={() => copy(result.text, "Matn")} aria-label="Matnni nusxalash">
              <Copy size={18} />
            </Button>
            <Button
              size="lg"
              className="flex-1"
              onClick={() =>
                openLink(`https://t.me/share/url?url=${encodeURIComponent(ok[0].url!)}&text=${encodeURIComponent(result.text)}`)
              }
            >
              <Send size={18} /> Telegram'da yuborish
            </Button>
          </div>
        )
      }
    >
      <div className="space-y-3 pb-2">
        {result.sent && (
          <Callout tone="success" icon={<Check size={18} />}>
            Havolalar o'quvchiga bot orqali shaxsan yuborildi.
          </Callout>
        )}
        <div className="-mx-4">
          {ok.map((l) => (
            <Row
              key={l.groupId}
              onClick={() => copy(l.url!, "Havola")}
              title={l.group}
              subtitle={<span className="break-all">{l.url}</span>}
              trailing={<Copy size={17} className="text-hint" />}
            />
          ))}
          {bad.map((l) => (
            <Row key={l.groupId} title={l.group} subtitle={<span className="text-danger">{l.error}</span>} />
          ))}
        </div>
      </div>
    </Sheet>
  )
}

/* ---------------- Chiqarish ---------------- */

export function RemoveSheet({
  open,
  onClose,
  centerId,
  student,
  groups,
  onDone,
}: {
  open: boolean
  onClose: () => void
  centerId: string
  student: { id: string; name: string }
  /** o'quvchi a'zo bo'lgan markaz guruhlari */
  groups: GroupOption[]
  onDone: () => void
}) {
  const [picked, setPicked] = useState<string[]>(groups.map((g) => g.id))
  const [busy, setBusy] = useState(false)
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`${student.name}: guruhlardan chiqarish`}
      description="O'quvchi tanlangan Telegram guruhlardan chiqariladi. Natijalari saqlanadi, keyin taklif bilan qaytishi mumkin."
      footer={
        <Button
          size="lg"
          variant="danger"
          disabled={picked.length === 0}
          loading={busy}
          onClick={async () => {
            setBusy(true)
            try {
              const { results } = await api.centerRemove(centerId, student.id, picked)
              const done = results.filter((r) => r.ok)
              const failed = results.filter((r) => !r.ok)
              if (done.length) toast.success(`${done.length} ta guruhdan chiqarildi`, student.name)
              if (failed.length)
                toast.error(
                  `${failed.length} ta guruhda bo'lmadi`,
                  failed.map((r) => `${r.group}: ${r.error}`).join("; "),
                )
              onClose()
              onDone()
            } catch (e) {
              toast.error("Chiqarib bo'lmadi", (e as Error)?.message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <UserMinus size={18} /> Chiqarish ({picked.length})
        </Button>
      }
    >
      <div className="pb-2">
        {groups.length === 0 ? (
          <p className="text-sm text-hint">O'quvchi markazning hech qaysi guruhida emas.</p>
        ) : (
          <GroupChecklist groups={groups} picked={picked} onChange={setPicked} />
        )}
      </div>
    </Sheet>
  )
}
