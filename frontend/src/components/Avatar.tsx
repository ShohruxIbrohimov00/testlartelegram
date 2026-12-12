import { useEffect, useRef, useState } from "react"
import * as api from "@/lib/api"
import { hashStr } from "@/lib/exam"

// Yumshoq, bir-biridan farqli fonlar; harflar to'q rangda — ikkala temada ham o'qiladi
const palettes = [
  ["#e0e7ff", "#4338ca"],
  ["#d3f4e4", "#0f7a4b"],
  ["#ffe8c7", "#9a5a00"],
  ["#f1defa", "#7a2fa3"],
  ["#ffdcdc", "#b02a22"],
  ["#d4f0f7", "#0b6a80"],
  ["#eee6d6", "#6b5326"],
]

// Telegram profil rasmlari: har odam uchun bir marta so'raladi. Rasmi yo'q bo'lsa — bosh harflar.
const photos = new Map<string, Promise<string | null>>()
const ready = new Map<string, string | null>()
function photoOf(id: string) {
  let p = photos.get(id)
  if (!p) {
    p = api
      .getAvatar(id)
      .then((b) => (b ? URL.createObjectURL(b) : null))
      .catch(() => null)
      .then((u) => {
        ready.set(id, u)
        return u
      })
    photos.set(id, p)
  }
  return p
}

/** id berilsa — Telegram'dagi profil rasmi, bo'lmasa yoki rasm yopiq bo'lsa bosh harflar */
export function Avatar({ name, id, size = 40 }: { name: string; id?: string; size?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [src, setSrc] = useState<string | null>(() => (id && ready.get(id)) || null)
  useEffect(() => {
    setSrc((id && ready.get(id)) || null)
    const el = ref.current
    if (!id || !el || ready.has(id)) return
    let off = false
    // Uzun ro'yxatda faqat ko'ringanlari yuklanadi
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return
        io.disconnect()
        void photoOf(id).then((u) => !off && setSrc(u))
      },
      { rootMargin: "200px" },
    )
    io.observe(el)
    return () => {
      off = true
      io.disconnect()
    }
  }, [id])
  const initials = name
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase()
  const [bg, fg] = palettes[hashStr(name) % palettes.length]
  return (
    <div
      ref={ref}
      aria-hidden
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: size * 0.36 }}
    >
      {initials}
      {src && <img src={src} alt="" draggable={false} onError={() => setSrc(null)} className="absolute inset-0 h-full w-full object-cover" />}
    </div>
  )
}
