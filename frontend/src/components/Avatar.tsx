import { hashStr } from "@/lib/exam"

// Yumshoq, bir-biridan farqli fonlar; harflar to'q rangda — ikkala temada ham o'qiladi
const palettes = [
  ["#dbe4ff", "#2443d6"],
  ["#d3f4e4", "#0f7a4b"],
  ["#ffe8c7", "#9a5a00"],
  ["#f1defa", "#7a2fa3"],
  ["#ffdcdc", "#b02a22"],
  ["#d4f0f7", "#0b6a80"],
  ["#eee6d6", "#6b5326"],
]

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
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
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full font-semibold"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: size * 0.36 }}
    >
      {initials}
    </div>
  )
}
