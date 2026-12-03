import { Screen } from "@/components/Screen"
import { Card, CardText, CardTitle } from "@/components/ui/card"

export function Soon({ title }: { title: string }) {
  return (
    <Screen title={title}>
      <Card className="py-10 text-center">
        <CardTitle>Tez orada</CardTitle>
        <CardText className="mt-2">Bu sahifa keyingi qadamlarda yoziladi.</CardText>
      </Card>
    </Screen>
  )
}