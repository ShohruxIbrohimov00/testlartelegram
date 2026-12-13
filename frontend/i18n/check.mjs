// Tarjimasi yo'q matnlar: node i18n/check.mjs [--json] (chiqish kodi 1 — qolgani bor)
import fs from "node:fs"
import path from "node:path"
import { transform } from "./plugin.mjs"

const dir = path.resolve(import.meta.dirname, "..")
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, "i18n", f), "utf8"))
const ru = read("ru.json")
const skip = new Set(read("skip.json"))
const found = new Map()
const walk = (d) =>
  fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []))
for (const f of walk(path.join(dir, "src")).sort()) {
  if (f.endsWith("lib/i18n.ts")) continue
  for (const m of transform(fs.readFileSync(f, "utf8"), f, (k) => k in ru).msgs) if (!found.has(m.key)) found.set(m.key, path.relative(path.join(dir, "src"), f))
}
const miss = [...found].filter(([k]) => !(k in ru) && !skip.has(k))
const bad = Object.entries(ru).filter(([k, v]) => (k.match(/\{\d+\}/g) ?? []).some((x) => !new RegExp(`\\{${x.slice(1, -1)}[}:#!]`).test(v)))
const old = Object.keys(ru).filter((k) => !found.has(k))
if (process.argv.includes("--json")) console.log(JSON.stringify(miss))
else {
  let last = ""
  for (const [k, f] of miss) {
    if (f !== last) console.log(`\n# ${f}`)
    last = f
    console.log(JSON.stringify(k))
  }
  console.log(`\nJami ${found.size}, tarjimasiz ${miss.length}, o'rinbosari yetishmaydi ${bad.length}, ishlatilmaydi ${old.length}`)
  for (const [k] of bad) console.log("  !", k)
}
process.exit(miss.length || bad.length ? 1 : 0)
