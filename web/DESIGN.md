---
name: Protoforge
description: A dark graphite CAD workspace where a studio-lit model owns the screen and the chrome steps back.
colors:
  accent: "#5b8cff"
  accent-2: "#7ea4ff"
  cyan: "#5ec3e8"
  ok: "#3ecf8e"
  warn: "#f5a524"
  bad: "#f0544f"
  bg: "#0f1012"
  panel: "#151618"
  panel-2: "#1b1c1f"
  panel-3: "#232428"
  line: "#26272b"
  line-strong: "#34363b"
  ink: "#ededef"
  ink-dim: "#a1a2a9"
  ink-faint: "#8a8b93"
  studio-backdrop-center: "#5e5e5e"
  studio-backdrop-edge: "#1c1c1c"
  feature-edge: "#a3a6ad"
typography:
  display:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "34px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
  stat:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 500
    letterSpacing: "-0.025em"
    fontFeature: "\"tnum\""
  body:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.625
    fontFeature: "\"cv11\", \"ss01\""
  label:
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11.5px"
    fontWeight: 400
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "10.5px"
    fontWeight: 400
    fontFeature: "\"tnum\""
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  section: "56px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "28px"
  button-primary-hover:
    backgroundColor: "{colors.accent-2}"
  button-primary-md:
    backgroundColor: "{colors.accent}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "28px"
  button-secondary-hover:
    backgroundColor: "{colors.panel-3}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-dim}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "28px"
  button-ghost-hover:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
  input:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "32px"
  badge:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink-dim}"
    rounded: "{rounded.sm}"
    padding: "0 6px"
    height: "18px"
  chip:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.ink-dim}"
    rounded: "{rounded.full}"
    padding: "0 10px"
    height: "24px"
  status-pill:
    rounded: "{rounded.full}"
    padding: "0 8px"
    height: "20px"
  card:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.lg}"
  inspector-section:
    backgroundColor: "{colors.panel}"
    padding: "16px"
    width: "300px"
  nav-tab:
    textColor: "{colors.ink-dim}"
    height: "36px"
    padding: "0 12px"
  nav-tab-active:
    textColor: "{colors.ink}"
---

# Design System: Protoforge

## Overview

**Creative North Star: "The Lit Bench"**

Protoforge is a category-standard dark CAD workspace built to the craft of Linear and Zoo.dev. The screen is a graphite workbench with one object under a studio light: the 3D model takes about 70% of the width at full height, and everything else (header, pipeline rail, tabs, a 300px inspector) is small, quiet and dense. Chrome is meant to be read at a glance, not admired.

Density is high and type is small. Controls are 24 to 36px tall, text sits between 10.5px and 13.5px, and numbers, states and files are favoured over prose. Long generated text is held behind sentence-case disclosure rows. Colour is reserved: the ground is neutral graphite, and one cool blue marks the primary action, the selection and the live state. Green, amber and red appear only to report a state.

The signature is the render itself: a soft key, fill and rim rig with environment lightformers, N8AO ambient occlusion, a grounded contact shadow, SMAA, neutral tone mapping, crisp thin feature edges, and a radial graphite backdrop that pools light behind the model.

**Key Characteristics:**
- Neutral graphite ground with panels one step lighter, divided by 1px rules.
- One cool-blue accent; state colours carry meaning only.
- Inter for all interface text, JetBrains Mono for measurements, part numbers, counts and logs.
- Small controls with 6px radii, standard underline tabs, segmented controls and ghost buttons.
- The model is lit like a product shot, never shown as a flat viewport.

## Colors

The palette is a neutral graphite ramp with one cool blue and three semantic states.

### Primary
- **Signal Blue** (accent): primary buttons, the STEP download, the active-tab underline, the active-tab icon, focus rings (at 60% alpha), the progress bar, the running pulse, the selection box in the viewer, and the logo stroke.
- **Lifted Blue** (accent-2): only the hover state of primary actions.

### Secondary
- **Instrument Cyan** (cyan): informational secondary tone. It marks revision badges and agent names in the log feed (at 80% alpha). It never marks an action.

### Tertiary
- **Pass Green** (ok): done, valid solids, no overlaps, paid, healthy services.
- **Caution Amber** (warn): fallback store, partial validity, overlaps, warnings.
- **Fault Red** (bad): failed runs, errors, the destructive button, delete confirmation.

### Neutral
- **Graphite Ground** (bg): the page body and the main work area behind tabs.
- **Panel** (panel): header, top nav, tab bar, pipeline rail, inspector, cards, tables.
- **Panel Raised** (panel-2): secondary buttons, inputs, badges, chips, hover rows, popovers.
- **Panel Pressed** (panel-3): hover on raised controls, skeletons, progress track, score-ring track.
- **Rule** (line): every 1px divider between panels, rows and inspector sections.
- **Rule Strong** (line-strong): control borders (buttons, inputs, chips, badges, popovers) and the scrollbar thumb.
- **Ink** (ink): primary text and values.
- **Ink Dim** (ink-dim): secondary text, inactive tabs, inspector section titles, body prose.
- **Ink Faint** (ink-faint): labels, metadata, units, placeholders, pending icons.

### Render
- **Studio Backdrop** (studio-backdrop-center to studio-backdrop-edge): a radial gradient through #3b3b3b at the midpoint, centred slightly above the model. Both the design viewer and the solid (GLB) viewer use it.
- **Feature Edge** (feature-edge): the line colour for crease edges at 45% opacity.

### Named Rules
**The One Signal Rule.** Signal Blue marks the primary action, the selection or the live state. If an element is none of those, it is not blue.

**The Meaning-Only Rule.** Green, amber and red always report a state, usually as a tint: text in the state colour, a border at 35 to 40% alpha and a fill at 10%. They are never used for decoration or emphasis.

**The Neutral Ground Rule.** Every surface is a neutral graphite step (bg, panel, panel-2, panel-3). Depth comes from stepping one panel lighter, not from tinting a surface blue-black.

## Typography

**Display Font:** Inter (with ui-sans-serif, system-ui)
**Body Font:** Inter, with the `cv11` and `ss01` alternates enabled on body
**Label/Mono Font:** JetBrains Mono (with ui-monospace, SFMono-Regular, Menlo)

**Character:** This is a tool face at small sizes. Inter does all the talking, and mono appears only where a value is measured or copied.

### Hierarchy
- **Display** (600, 34px, or 28px below sm; 1.25 line height; -0.02em): the single Studio headline. It appears once per screen at most.
- **Headline** (600, 15px, tight tracking): the project name in the project header. The Studio prompt textarea also uses 15px.
- **Title** (500, 13px): section titles such as SectionTitle and the projects table heading. Empty-state titles use 13.5px.
- **Stat** (500, 17px, tight tracking, tabular figures): the four inspector numbers. The Sell price steps up to 20px semibold.
- **Body** (400, 12.5px, 1.625 line height): row text, disclosure bodies and alerts. Collapsed prose stays at max-w-md (28rem) in empty states.
- **Label** (400, 11 to 11.5px, sentence case, Ink Faint): metric labels, table column heads, counts and metadata. Inspector section titles are 12px 500 Ink Dim.
- **Mono** (400, 10 to 10.5px, tabular): dimensions, part numbers, volumes, order ids, counts in chips, the log feed. The Metric card value is mono at 17px.

### Named Rules
**The Measured Mono Rule.** Mono is for measurements, part numbers, ids, code and logs. A sentence set in mono is wrong.

**The Tabular Rule.** Every number that can change or line up in a column uses tabular figures (`tabular-nums`; mono is tabular by default).

## Layout

The project page is a full-height shell with no page scroll. From top to bottom it has a 44px top nav, a slim header (name, status pill, tagline, and the Refine field at min(420px, 36vw)), then a body row. The body row holds a 224px pipeline rail (collapsible to 40px) and a section with a 36px tab bar over a tab panel. Full-bleed tabs, Overview included, fill the panel exactly. On Overview the studio viewer takes all remaining width (lg:flex-1) and a 300px inspector sits on the right with its own scroll.

Below lg (1023px), the rail becomes a slide-over drawer (min(300px, 88vw)) above a 50% black scrim, and the tab bar gains a pipeline toggle. The Overview stacks: the viewer is 52vh (min 320px), with the inspector below. Tabs scroll horizontally behind a right-edge fade mask.

The Studio page is a single centred column, max-width 960px, starting at 12vh from the top. It holds a 680px prompt block (headline, one-line sub, prompt box, example chips), then a 56px gap, then the projects table.

Spacing runs on a 4px base. Controls use 6px and 8px gaps, inspector sections are padded 16px, disclosure rows 16px by 10px, and table rows 16px by 12px.

## Elevation & Depth

The system is flat with tonal layering. Panels separate by a one-step lightness change and a 1px Rule border, not by shadow. Shadows appear only on elements that genuinely float above other content: popovers, the prompt box, the mobile drawer, toasts and inline error bubbles. All of them are soft, black and ambient. None are offset or coloured.

The 3D viewer has its own depth language: a contact shadow (opacity 0.7, blur 2.8), N8AO ambient occlusion, and the radial backdrop. Chrome floating on the canvas is translucent (black at 40% with a 12px backdrop blur and a white 10% border), so the render reads through it.

### Shadow Vocabulary
- **Prompt lift** (`box-shadow: 0 8px 30px rgba(0,0,0,0.35)`): the Studio prompt box, the one hero input.
- **Popover** (`box-shadow: 0 12px 32px rgba(0,0,0,0.5)`): the services menu and other dropdowns.
- **Drawer** (`box-shadow: 8px 0 24px rgba(0,0,0,0.45)`): the mobile pipeline slide-over.
- **Float small** (Tailwind `shadow-lg`): the log "Latest" pill and inline error bubbles.

### Named Rules
**The Flat Panel Rule.** Panels, cards and inspector sections never cast shadows. A shadow means the element floats over other content.

**The Canvas Glass Rule.** Translucent, blurred chrome is used only over the 3D canvas. Everywhere else, surfaces are opaque panels.

## Shapes

Corners are small and consistent. Controls (buttons, inputs, segmented groups, file links) use 6px. Badges, small icon buttons and toolbar segments use 4px. Cards, tables, popovers, alerts and metric tiles use 8px. Only the Studio prompt box uses 12px. Status pills, chips, the live dot and the progress bar are fully round. Borders are always 1px, in Rule for containers and Rule Strong for controls. The active tab is marked by a 2px fully rounded accent underline inset from the tab edges.

## Components

### Buttons
Small, flat and bordered. Every variant carries a 1px border so heights align.
- **Shape:** gently squared (6px). Sizes are sm (28px tall, 10px x-padding, 12px text, 6px gap) and md (36px, 14px, 13px text).
- **Primary:** Signal Blue fill and border, white 500 text. Used for Generate, Refine and Download STEP. Expect one per region.
- **Hover / Focus:** colour-only transition. Primary lifts to Lifted Blue; the others step one panel lighter. Focus shows a 2px Signal Blue ring at 60%. Disabled buttons drop to 45% opacity with a not-allowed cursor.
- **Secondary:** Panel Raised fill, Rule Strong border, Ink text.
- **Ghost:** transparent and borderless at rest, Ink Dim text. Hover adds Panel Raised and Ink.
- **Danger:** Fault Red tint (10% fill, 40% border, red text), deepening to 20% on hover.

### Chips
- **Style:** fully round, 24px tall, 11.5px text, Panel Raised fill with a Rule Strong border and Ink Dim text. An optional mono count sits at the end.
- **State:** when active (`aria-pressed`), the border is accent at 60%, the fill accent at 12%, and the text Signal Blue. The Studio example chips are a lighter variant: transparent with a Rule border, 28px tall, 12px text.

### Badges and Status Pills
- **Badge:** 18px tall, 4px radius, 10.5px 500 text. The tone variants (default, accent, ok, warn, bad, cyan) use the tint formula from the Meaning-Only Rule.
- **Status Pill:** 20px, fully round, 11px 500 text, with a 6px leading dot. The dot becomes a pinging Signal Blue dot while running. The labels are Queued, Running, Complete and Failed.

### Cards / Containers
- **Corner Style:** 8px.
- **Background:** Panel.
- **Shadow Strategy:** none (see the Flat Panel Rule).
- **Border:** 1px Rule.
- **Internal Padding:** 12px by 10px for metric tiles; tables pad rows at 16px by 12px.

### Inputs / Fields
- **Style:** 32px tall, 6px radius, Panel Raised fill, 1px Rule Strong border, 12.5px Ink text, Ink Faint placeholder.
- **Focus:** the border shifts to accent at 60%. The Refine field also adds a 2px accent ring at 15%. The Studio prompt box changes its border to accent at 70% on focus-within.
- **Error / Disabled:** disabled fields sit at about 55 to 60% opacity. Errors render as a separate tinted alert or bubble, never as a red field border.

### Navigation
- **Top nav:** 44px, Panel, bottom Rule. The logo mark is followed by "Protoforge" at 13.5px semibold. Links are 12.5px Ink Dim; the active link is Ink with a 2px accent underline. The right side holds a service-status summary (a 6px dot plus a label) that opens a popover.
- **Tabs:** 36px, 12.5px, a 13px icon and the label. The active tab gets Ink text, an accent icon and a 2px accent underline. Disabled tabs drop to 40% opacity. A tab can carry a small agent status icon while its stage runs.
- **Mobile:** nav labels shorten, tabs scroll horizontally, and the pipeline opens as a drawer.

### Studio Viewer (signature)
The full-height three.js viewer. It uses an ambient light (0.2), a hemisphere light (#f2f3f5 over #2a2b2e at 0.45), a shadow-casting key light (2.1), a back light (0.45) and a front fill (1.2). It adds five rectangular environment lightformers, an infinite fading grid, a contact shadow, and post-processing of N8AO (half res), SMAA and neutral tone mapping. Feature edges are creases sharper than 28 degrees, drawn as thin lines at 45% opacity; single-use triangle edges are dropped. The model auto-rotates slowly (0.7) and stops when exploded. A segmented control floats in the top-left corner (Design / Solid), a view toolbar in the top-right (Fit / Explode / Edges), and "Open workspace" in the bottom-right, all in canvas glass. A toolbar segment is 28px tall with a 4px radius; when active it shows a white 12% fill.

### Inspector
A 300px right column of stacked sections. Each section is padded 16px, has a bottom Rule, and opens with a 12px 500 Ink Dim title and an optional right-side action. The order is Summary (a 2-by-2 grid of stats), Files (a full-width primary STEP download, a two-column grid of secondary file links with sizes, and a solids/build definition list), then Sell. Long brief content follows as Disclosure rows. Each row is a 12.5px summary line with a rotating 13px chevron and a right-aligned count, and the body opens on demand.

### Pipeline Rail
A 224px rail. It opens with an "Agents" count and a 3px progress bar, followed by a tree of agent rows (name, status icon, duration). Below that, a collapsible mono log feed at 10.5px uses a 1.55 line height, colours agent names in cyan, and shows a floating "Latest" pill when scrolled up. Collapsed, the rail is a 40px column of status icons.

## Do's and Don'ts

### Do:
- **Do** let the model take the remaining width at full height on any page where a finished project is shown, and keep the inspector at 300px.
- **Do** reserve Signal Blue (#5b8cff) for the primary action, the selection and the live state.
- **Do** tint state colours with the standard formula: state-colour text, a 35 to 40% border and a 10% fill.
- **Do** use Inter for interface text and JetBrains Mono only for measurements, part numbers, ids and logs, with tabular figures on every changing number.
- **Do** collapse long generated prose behind a Disclosure row with a count.
- **Do** keep controls between 24 and 36px tall with 6px corners and a 1px border on every variant.
- **Do** light every 3D view with the studio rig: lightformers, ambient occlusion, a contact shadow, neutral tone mapping and the graded backdrop.

### Don't:
- **Don't** put shadows on panels, cards or inspector sections. Shadows are for floating layers only, and they are always soft and black.
- **Don't** tint surfaces blue-black. Every surface is a neutral graphite step.
- **Don't** use green, amber or red to decorate or emphasise. They report state only.
- **Don't** use translucent or blurred chrome anywhere except over the 3D canvas.
- **Don't** show model ids, token counts or other run internals in the primary view. They belong in tooltips or the log.
- **Don't** render the model on a flat colour without lighting, occlusion and edges.
