/** Qidiruv uchun matnni bir xil ko'rinishga keltiradi: katta-kichik harf va o', g' belgilaridagi farq hisobga olinmaydi */
const norm = (s: string) => s.toLowerCase().replace(/[’‘ʻʼ`´']/g, "'")

/** So'rovdagi har bir so'z maydonlarning birida uchrasa — mos */
export function matches(query: string, ...fields: (string | undefined | null)[]): boolean {
  const words = norm(query).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const text = norm(fields.filter(Boolean).join(" "))
  return words.every((w) => text.includes(w))
}
