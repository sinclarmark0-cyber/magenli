---
name: Magenli
description: AI-powered WhatsApp monitoring dashboard for family safety
colors:
  emerald: "#10B981"
  emerald-light: "#34D399"
  emerald-dark: "#059669"
  lime: "#84CC16"
  teal: "#14B8A6"
  teal-light: "#06B6D4"
  amber: "#F59E0B"
  coral: "#EF4444"
  cyan: "#06B6D4"
  soft-white: "#FAFBFC"
  pure-white: "#FFFFFF"
typography:
  display:
    fontFamily: '"Plus Jakarta Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "clamp(2rem, 5vw, 3rem)"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  headline:
    fontFamily: '"Plus Jakarta Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "clamp(1.75rem, 4vw, 2.5rem)"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: '"Plus Jakarta Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "clamp(1.5rem, 3vw, 2rem)"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "0.9375rem"
    fontWeight: 500
    letterSpacing: "0.01em"
rounded:
  sm: "12px"
  md: "16px"
  lg: "24px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.emerald}"
    textColor: "{colors.pure-white}"
    rounded: "{rounded.sm}"
    padding: "10px 20px"
  button-primary-hover:
    backgroundColor: "{colors.emerald-light}"
  card:
    backgroundColor: "{colors.pure-white}"
    rounded: "{rounded.md}"
    padding: "16px"
  input:
    backgroundColor: "{colors.pure-white}"
    rounded: "{rounded.sm}"
    padding: "16px"
  chip:
    backgroundColor: "{colors.emerald}"
    textColor: "{colors.pure-white}"
    rounded: "{rounded.sm}"
    padding: "4px 12px"
---

# Design System: Magenli

## 1. Overview

**Creative North Star: "The Family Compass"**

A warm, directional design system that guides parents through their child's digital safety without ever feeling like surveillance. The interface acts as a trusted ally — calm, approachable, and always pointing toward clarity. Built on an emerald foundation that evokes growth, trust, and the familiar green of WhatsApp itself, the system rejects cold corporate monitoring aesthetics in favor of something that feels personal and caring.

The visual language balances warmth with credibility. Surfaces are clean and breathable, with rounded forms that soften the interface and gradient accents that add energy and life. Motion is playful and purposeful — count-up numbers, shimmer sweeps, and spring animations make the interface feel crafted and alive, never corporate or static. Every element is designed to reduce parental anxiety, not amplify it.

**Key Characteristics:**
- Warm and protective, never alarmist
- Clean and breathable with generous whitespace
- Directional clarity — every screen guides the parent toward understanding
- Alive and playful — motion adds personality and delight
- Supports English and Russian in left-to-right layouts and Hebrew in right-to-left layouts

## 2. Colors

The palette is built on a single saturated hue family (emerald-to-teal) with warm amber and coral used sparingly for state communication.

### Primary
- **Living Emerald** (#10B981): The anchor color. Used for primary actions, active navigation states, success indicators, and the brand identity. Chosen for its association with growth, safety, and the WhatsApp brand.
- **Mint Glow** (#34D399): Hover states, gradients, and emphasis within primary elements. Brighter and airier than the base emerald.
- **Deep Forest** (#059669): Pressed states and darker accents where more weight is needed.

### Secondary
- **Fresh Lime** (#84CC16): A secondary accent used sparingly for differentiation in charts, alternative actions, and success confirmations. Rare on any single screen.

### Accent
- **Clear Teal** (#14B8A6): Supporting accent for info states, links, and tertiary emphasis. Bridges the gap between primary emerald and neutral backgrounds.
- **Sky Cyan** (#06B6D4): Light accent for info highlights, hover underlines, and subtle emphasis.

### Neutral
- **Soft Cloud** (#FAFBFC): The default page background. A warm-tinted off-white that reduces eye strain and keeps the interface feeling open.
- **Pure White** (#FFFFFF): Card surfaces, dialog backgrounds, and elevated containers.
- **Warm Shadow** (rgba(0,0,0,0.04–0.12)): Text, borders, and dividers use carefully calibrated black opacities to maintain warmth.

### State Colors
- **Warm Amber** (#F59E0B): Warnings and medium-severity alerts. Used with restraint to avoid alarm.
- **Gentle Coral** (#EF4444): Errors and high-severity detections. Softer than pure red to maintain the calming atmosphere.
- **Sky Cyan** (#06B6D4): Informational states and neutral highlights.

### Named Rules
**The One Voice Rule.** The emerald primary is the dominant color voice. Lime, teal, and cyan are supporting accents only. No single screen should present more than two saturated hues at once.

**The Calm Severity Rule.** Even error and warning states use softened versions of their hues (coral instead of pure red, warm amber instead of traffic orange). The interface must never feel like an alarm panel.

## 3. Typography

**Display Font:** Plus Jakarta Sans (with Heebo for Hebrew RTL)
**Body Font:** Inter (with system sans-serif fallback)

**Character:** A confident, modern sans-serif pairing. Plus Jakarta Sans brings warmth and personality to headings without becoming decorative. Inter provides crisp, highly legible body text. The combination feels approachable and contemporary — like a well-designed consumer app, not an enterprise tool.

### Hierarchy
- **Display** (700, clamp(2rem, 5vw, 3rem), line-height 1.2, letter-spacing -0.02em): Hero headlines on landing views and empty states.
- **Headline** (700, clamp(1.75rem, 4vw, 2.5rem), line-height 1.2, letter-spacing -0.01em): Page titles and major section headers.
- **Title** (600, clamp(1.5rem, 3vw, 2rem), line-height 1.3): Card titles, widget headers, dialog titles.
- **Body** (400, 1rem, line-height 1.6): Primary reading text. Max line length 75ch.
- **Label** (500, 0.9375rem, letter-spacing 0.01em): Buttons, navigation items, form labels. No uppercase transformation.

### Named Rules
**The Sentence Case Rule.** All buttons, labels, and navigation use sentence case. No uppercase shouting. The voice is conversational, not commanding.

**The One Family Rule.** Headings and body text share the same family (Plus Jakarta Sans / Inter), differentiated by weight and scale alone. No decorative display fonts.

## 4. Elevation

The system uses a layered shadow vocabulary to create gentle depth. Surfaces are flat at rest and gain elevation only through state changes (hover, focus) or intentional hierarchy (modals over content). Shadows are soft and diffuse — never sharp or dramatic.

### Shadow Vocabulary
- **Ambient Low** (`0 1px 3px rgba(0,0,0,0.08), 0 2px 6px rgba(0,0,0,0.04)`): Default card and container elevation. Barely perceptible, just enough to separate from the background.
- **Ambient Mid** (`0 4px 12px rgba(0,0,0,0.08), 0 8px 24px rgba(0,0,0,0.04)`): Hover state elevation for cards and buttons. Adds lift without drama.
- **Ambient High** (`0 8px 24px rgba(0,0,0,0.12), 0 16px 48px rgba(0,0,0,0.08)`): Dialogs, modals, and elevated menus. Clear separation from the page.

### Named Rules
**The Flat-By-Default Rule.** Surfaces begin flat. Shadows appear only as a response to state (hover, focus) or hierarchy (modal overlay). No persistent heavy shadows on static cards.

## 5. Components

### Buttons
- **Shape:** Gently rounded (12px radius)
- **Primary:** Emerald gradient background (#10B981 → #34D399), white text, 10px 20px padding, font-weight 500. A playful shine sweep animation on hover adds tactile delight.
- **Hover / Focus:** Spring-scale up (1.02×), shadow increases to Ambient Mid, brightness filter 1.05. Focus-visible shows a 3px emerald outline with 2px offset.
- **Secondary / Ghost:** Outlined with 2px border, transparent background. On hover, border color intensifies and background fills with faint tint.
- **Disabled:** Flat gray background (rgba(0,0,0,0.12)), no shadow, reduced opacity text.

### Chips
- **Shape:** Rounded pill (12px radius), font-weight 500
- **Style:** Solid gradient background matching the button system. White text.
- **State:** Selected chips use the primary gradient. Unselected use a subtle neutral background.

### Cards / Containers
- **Corner Style:** Medium rounding (16px radius; 12px on mobile)
- **Background:** Pure white (#FFFFFF)
- **Shadow Strategy:** Ambient Low at rest, Ambient Mid on hover with a gentle lift (-4px)
- **Border:** 1px solid rgba(0,0,0,0.06) — a hairline that adds structure without heaviness
- **Internal Padding:** 16–24px depending on content density
- **Motion:** Entrance fade-up on mount; optional gradient border with rotating hue animation for featured content

### Inputs / Fields
- **Style:** 2px outlined stroke, transparent background, 12px radius
- **Focus:** 3px emerald glow (box-shadow: 0 0 0 3px #10B98120), stroke thickens to 2px
- **Error:** Coral stroke (#EF4444) with optional helper text
- **Disabled:** Reduced opacity, no focus glow

### Navigation
- **App Bar:** White background, no shadow, bottom hairline border (1px solid rgba(0,0,0,0.08)). Sticky positioning.
- **Nav Items:** Sentence-case labels, font-weight 500. Active state shows emerald text with an animated gradient underline. Hover shows a subtle gradient underline.
- **Mobile:** Slide-out drawer with spring animation, emerald header section, bordered active item with left accent.

### Signature Components

**StatisticsCard**
A dashboard metric card with optional gradient background, animated count-up numbers, trend indicator, and playful hover lift (-4px with spring physics). Icon container scales up on hover. Gradient variants (primary, success, warning, error) use full-bleed background gradients with white text.

**AnimatedCard**
A container wrapper that adds entrance animation (fade up with spring), optional gradient border with rotating hue effect, and hover lift. Used for feature highlights and promotional content. The rotating border brings life to otherwise static layouts.

## 6. Do's and Don'ts

### Do:
- **Do** use emerald as the dominant color voice, with lime and teal as sparing accents.
- **Do** soften severity colors — coral red instead of pure red, warm amber instead of traffic orange.
- **Do** use generous whitespace and breathing room between elements. Density creates anxiety.
- **Do** use sentence case for all labels, buttons, and navigation. The voice is conversational.
- **Do** ensure all interactive elements have a minimum 48px tap target on mobile.
- **Do** respect `prefers-reduced-motion` while embracing playful motion everywhere else — count-up numbers, shimmer sweeps, spring bounces, and hover lifts are encouraged.
- **Do** use the gradient underline pattern for active navigation states — it adds warmth and direction.
- **Do** animate state changes with personality: spring physics for drawers, scale pulses for icon buttons, fade-ups for card entrances.

### Don't:
- **Don't** use dark backgrounds or "cybersecurity" aesthetics. The interface must never feel like a SOC dashboard.
- **Don't** use alarmist red-alert patterns, flashing elements, or urgent visual noise for detections. Even high-severity content is presented with calm clarity.
- **Don't** use border-left colored stripes on cards or list items as severity indicators. Use full borders, background tints, or leading icons instead.
- **Don't** use uppercase text for buttons, labels, or headings. No shouting.
- **Don't** use identical card grids with icon + heading + text repeated endlessly. Vary layout and information density.
- **Don't** use gradient text (`background-clip: text`). Use a single solid color for emphasis via weight or size.
- **Don't** use glassmorphism or decorative blurs. The aesthetic is clean and grounded.
- **Don't** use the hero-metric template (big number, small label, gradient accent, supporting stats). SaaS cliché.
