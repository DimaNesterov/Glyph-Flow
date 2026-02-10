# Glyph Flow

A small creative coding experiment that turns ASCII characters into flowing, interactive patterns.

Designed as a lightweight, dependency-free visual element for websites and digital experiments.

---

## Interaction

- **Move mouse** — disturb the grid
- **Click** — trigger a ripple blast

---

## Run locally

```bash
npm install
npm run dev
```

Use in your own project

Glyph Flow is intentionally simple and easy to reuse.

Copy these files into your React project:

src/GlyphFlow.tsx
src/glyph-flow.css

Then import and use the component:

import { GlyphFlow } from "./GlyphFlow";
import "./glyph-flow.css";

export default function Page() {
return <GlyphFlow />;
}

Customization

You can adjust the visual density and scale using CSS variables:

:root {
--cols: 96;
--rows: 36;
--font-size: 14px;
--cell-size: 15px;
}
