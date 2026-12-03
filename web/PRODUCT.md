# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Two audiences carry equal weight:
- **Hackathon judges and demo viewers.** They see the product once, live or in a video, and must grasp the idea and the 3D result within seconds.
- **Makers and hardware engineers.** They return to iterate on a design and need quick access to the BOM, wiring, firmware and manufacturing files.

## Product Purpose
Protoforge turns a one-line product description into a complete hardware design. That means a product brief, a 3D CAD assembly, real purchasable components with prices, a pin-level circuit, buildable firmware, assembly steps and an engineering review. Each design is then compiled into real manufacturing files (STEP, per-part STL, GLB), and it can be sold as a digital design package. Success means a person types a sentence, watches the agents work, and leaves with a model and files they trust.

## Positioning
Other tools stop at one artifact, either a mesh or a schematic. Protoforge is a multi-agent pipeline that produces every engineering artifact for one product, cross-linked to each other: CAD parts ↔ BOM lines ↔ netlist parts. It verifies the geometry by building real B-rep solids. The stack:
- **Verda Inference:** runs the agents.
- **Keenable:** live web research grounds the prices.
- **Boat:** sandboxes build the CAD with CadQuery/OpenCascade.
- **Creem:** sells the design package.

## Operating Context
- A desktop browser is primary. The app must also work on phones and tablets.
- A run takes about 5–7 minutes, and progress streams live.
- Projects persist in MongoDB and are revisited and refined with plain-language change requests.

## Capabilities and Constraints
- **Pipeline:** architect, CAD sub-agents (one per subsystem), web research, sourcing, electronics, firmware, integration, Boat solid build, assembly and review.
- **Views:** overview, 3D CAD workspace, electronics (schematic, breadboard, connections, power), firmware files, BOM, assembly steps, review checks.
- **Outputs:**
  - downloads: STEP assembly, STL zip, GLB, geometry report, BOM CSV and firmware zip;
  - Creem listing and checkout.
- **3D:** CAD is rendered client-side with three.js (react-three-fiber) from primitive and CSG part definitions. The Boat-built GLB is available as an alternate view.
- **Stack:** React 19, Vite, Tailwind v4, deployed on Vercel.

## Brand Commitments
The name Protoforge is the only fixed element. The logo, theme, palette and type are all open to change (confirmed by the user, 2026-12-03).

## Evidence on Hand
- Real generated projects on the live deployment: "HaloBeat One" (179 parts, $345.33, score 66) and "SproutSense One" (153 parts).
- No testimonials, customers or benchmarks exist. Do not invent them.

## Product Principles
- **The model is the hero.** A finished project leads with a large, professionally rendered 3D model. Detail sits one click away.
- **Show, don't narrate.** Prefer numbers, states, previews and files over paragraphs. Long generated text is collapsed or moved out of the primary path.
- **One obvious next action** per state: describe, watch, inspect, download or sell.
- **Trust through verification.** Surface the real checks (solid build, interferences, review score) concisely.

## Visual Preference (standing)
The user chose the conventional path: a dark CAD/AI workspace at the polish of Linear and Zoo.dev, with less text and a professional model render (2026-12-03).
