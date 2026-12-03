import { hashStr } from "@/lib/exam"

const colors = ["#3390ec", "#34c759", "#ff9f0a", "#af52de", "#ff375f", "#5ac8fa", "#ff6b35"]

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
  return (
    <div
      className="grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: colors[hashStr(name) % colors.length], fontSize: size * 0.38 }}
    >
      {initials}
    </div>
  )
}