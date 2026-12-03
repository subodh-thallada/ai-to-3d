---
version: 1
slug: "src-pages-projectpage-tsx"
primary_target: "src/pages/ProjectPage.tsx"
related_targets: ["src/pages/HomePage.tsx"]
---

## Scope
App shell, Studio (home) and project pages. Operate mode. Code-led.

## Audience and task
Two audiences: hackathon judges, who see it once, and makers, who iterate. The core path is to describe a product, watch the agents, inspect the 3D model, then download files or sell the design. All existing views and functions are kept.

## Direction contract
THESIS: The category-standard dark CAD workspace, executed at Linear and Zoo.dev craft: the model owns the screen and the chrome steps back. It refuses the current arrangement of text walls, cards of icon + heading + paragraph, and model ids and token counts in the primary view.

OWN-WORLD:
- Neutral graphite ground. Panels are one step lighter, divided by hairline rules at low white alpha, with no tinted blue-black.
- One cool-blue accent, used only for the primary action, selection and the live state. The state colours (green, amber, red) carry meaning only.
- Type: Inter for all text. Mono only for measurements, part numbers and code.
- Controls are small, with 6px radii, standard tabs, segmented controls and ghost buttons.

STORY: Within seconds a visitor sees a professionally lit model, four numbers and the files. A maker then finds the BOM, circuit, firmware and review one tab away. Long generated prose is collapsed behind "Details".

FIRST VIEWPORT:
- Project page:
  - Slim header: name, status and a Refine field.
  - Narrow pipeline rail: agent names with a status icon and duration only.
  - Tabs.
  - The Overview is a full-height studio viewer, about 70% of the width, with a floating view toolbar. To its right, a 300px inspector stacks the key numbers, the solid-build status and downloads, then Sell.
  - The brief text sits below the fold, collapsed.
- Studio: one centred prompt box under a short headline, example chips, then a compact projects table.

FORM: Category standard (canon), chosen by the user as the safe option. Seed key 9afd1c05.

SIGNATURE: The studio-grade CAD render on a neutral graded backdrop:
- soft key, fill and rim lighting;
- ambient occlusion;
- grounded contact shadow;
- crisp, thin feature edges.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
