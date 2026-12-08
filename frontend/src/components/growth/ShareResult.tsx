import { useEffect, useState } from "react"
import { CircleFadingPlus, Download, Send, Share2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/modal"
import { toast } from "@/components/ui/toast"
import * as api from "@/lib/api"
import { drawResultCard, type CardData } from "@/lib/shareCard"
import { canShareStory, haptic, saveImage, shareStory, shareToChat } from "@/lib/telegram"

/** Natijani ulashish: karta rasmi (hikoya / chat / saqlash). Havola — o'quvchining taklif havolasi. */
export function ShareResult({
  card,
  text,
  label = "Natijani ulashish",
  className,
}: {
  card: Omit<CardData, "name"> & { name?: string }
  text: string
  label?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [blob, setBlob] = useState<Blob | null>(null)
  const [preview, setPreview] = useState("")
  const [link, setLink] = useState("")
  const [busy, setBusy] = useState<"" | "story" | "save">("")
  const story = canShareStory()

  useEffect(() => {
    if (!open || blob) return
    let url = ""
    drawResultCard({ name: "", ...card } as CardData)
      .then((b) => {
        setBlob(b)
        url = URL.createObjectURL(b)
        setPreview(url)
      })
      .catch(() => toast.error("Rasm chizilmadi"))
    api
      .getReferral()
      .then((r) => setLink(r.appLink || window.location.origin))
      .catch(() => setLink(window.location.origin))
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async () => {
    if (!blob) throw new Error("Rasm tayyor emas")
    return api.uploadShareImage(blob)
  }
  const toStory = async () => {
    setBusy("story")
    try {
      const url = await upload()
      shareStory(url, text, link.startsWith("https://t.me/") ? { url: link, name: "TestAI" } : undefined)
      haptic.success()
    } catch (e: any) {
      toast.error("Ulashib bo'lmadi", e?.message)
    } finally {
      setBusy("")
    }
  }
  const save = async () => {
    setBusy("save")
    try {
      const url = await upload()
      saveImage(url, "testai-natija.png", blob ?? undefined)
      haptic.success()
    } catch (e: any) {
      toast.error("Saqlab bo'lmadi", e?.message)
    } finally {
      setBusy("")
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        size="lg"
        className={className ?? "w-full"}
        onClick={() => {
          haptic.tap()
          setOpen(true)
        }}
      >
        <Share2 size={18} /> {label}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Natijani ulashish" description="Do'stlaringiz ham sinab ko'rsin">
        <div className="space-y-3 pb-2">
          <div className="mx-auto aspect-[9/16] w-[52%] overflow-hidden rounded-2xl bg-raised shadow-card">
            {preview && <img src={preview} alt="Natija kartasi" className="h-full w-full object-cover" />}
          </div>
          {story && (
            <Button size="lg" className="w-full" loading={busy === "story"} disabled={!blob} onClick={toStory}>
              <CircleFadingPlus size={18} /> Hikoyaga joylash
            </Button>
          )}
          <Button
            size="lg"
            variant={story ? "secondary" : "primary"}
            className="w-full"
            disabled={!link}
            onClick={() => {
              haptic.tap()
              shareToChat(link, text)
            }}
          >
            <Send size={18} /> Do'stga yuborish
          </Button>
          <Button size="lg" variant="ghost" className="w-full" loading={busy === "save"} disabled={!blob} onClick={save}>
            <Download size={18} /> Rasmni saqlash
          </Button>
        </div>
      </Sheet>
    </>
  )
}
