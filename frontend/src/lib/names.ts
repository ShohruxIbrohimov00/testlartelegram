import { useTests } from "@/store/tests"

/** Guruh nomini qaytaradi (store dan). Hook emas — render tashqarisida ham ishlatish mumkin. */
export function groupName(id: string): string {
  return useTests.getState().groups.find((g) => g.id === id)?.name ?? id
}