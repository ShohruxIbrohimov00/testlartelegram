export function makeSheetImage(): string {
    const bars = Array.from(
      { length: 16 },
      (_, i) =>
        `<rect x="60" y="${470 + i * 38}" width="${420 + ((i * 53) % 230)}" height="10" rx="5" fill="#d1d5db"/>`,
    ).join("")
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='800' height='1120' viewBox='0 0 800 1120'><rect width='800' height='1120' fill='white'/><text x='60' y='80' font-family='Arial' font-size='34' font-weight='bold' fill='#111'>NAMUNAVIY TEST - 1-variant</text><text x='60' y='125' font-family='Arial' font-size='20' fill='#555'>1-10 savollar. Chizmadan foydalaning.</text><rect x='60' y='160' width='680' height='270' rx='12' fill='#f3f4f6' stroke='#d1d5db'/><polygon points='160,390 420,390 300,210' fill='none' stroke='#111' stroke-width='3'/><text x='140' y='410' font-family='Arial' font-size='22' fill='#111'>A</text><text x='425' y='410' font-family='Arial' font-size='22' fill='#111'>B</text><text x='292' y='200' font-family='Arial' font-size='22' fill='#111'>C</text><circle cx='580' cy='300' r='80' fill='none' stroke='#111' stroke-width='3'/><text x='565' y='306' font-family='Arial' font-size='22' fill='#111'>O</text>${bars}</svg>`
    return "data:image/svg+xml;utf8," + encodeURIComponent(svg)
  }