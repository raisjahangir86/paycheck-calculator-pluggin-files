---
designSystem:
  intent: "Full-Site YMYL Financial Directory — Institutional Trust & Academic Clarity"
  colors:
    primary:
      default: "#16A34A"
      light: "#22C55E"
      dark: "#15803D"
    status:
      warning: "#f59e0b"
      error: "#ef4444"
      success: "#10b981"
      info: "#3b82f6"
    light:
      bg: "#f9fafb"
      cardBg: "#ffffff"
      textMain: "#1f2937"
      textMuted: "#6b7280"
      border: "#e5e7eb"
    dark:
      bg: "#111827"
      cardBg: "#1f2937"
      textMain: "#f9fafb"
      textMuted: "#9ca3af"
      border: "#374151"
  typography:
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    monoFamily: "'Roboto Mono', 'Courier New', monospace"
    weights:
      regular: 400
      medium: 500
      semibold: 600
      bold: 700
  shadows:
    card: "0 1px 3px rgba(0, 0, 0, 0.08)"
    cardHover: "0 2px 4px rgba(0, 0, 0, 0.12)"
    focus: "0 0 0 3px rgba(22, 163, 74, 0.2)"
  radii:
    card: "8px"
    element: "6px"
    small: "4px"
  motion: "none"
  transitions:
    focus: "border-color 0.15s ease"
    hover: "background-color 0.1s ease, border-color 0.1s ease"
---

# Full-Site Design System Specification

> **Classification:** YMYL (Your Money, Your Life) Financial Directory  
> **Scope:** Entire Website (Root Hub, Calculators, Research/Glossary)  
> **Architectural Rule:** NO Blog Posts. Standard "Pages" ONLY.  
> **Reference Standard:** IRS.gov, Vanguard, Bloomberg Tax, NBER.org

---

## 1. Design Principles

These five principles override every aesthetic decision for the entire site.

| Priority | Principle | Rationale |
|----------|-----------|-----------|
| 1 | **Trust** | Interface must look institutional, authoritative, and stable. Avoid all "startup" or "playful" aesthetics. |
| 2 | **Clarity** | Information density must be managed through whitespace and typographic hierarchy, never through "pretty" visuals. |
| 3 | **Speed** | 100/100 Core Web Vitals. Zero Cumulative Layout Shift (CLS). Instant text rendering. |
| 4 | **Institutional** | Every page should feel like a static resource or an official whitepaper. Reliability is the primary goal. |
| 5 | **No Distractions** | No sidebars, no social feeds, no comments, no "related posts." The user is here for a specific task or data point. |

---

## 2. Global Layout & Structural Constraints

### 2.1 The "No-Blog" Mandate
- **No Sidebars:** No right or left sidebars containing "Recent Posts," "Archives," or "Categories."
- **No Comment Sections:** Explicitly ban all "Leave a reply" or feedback forms on public pages.
- **No Metadata Fills:** No "Posted by Admin on [Date]" lines. Use "Last Updated: [Date]" for trust, but avoid blog-style meta-bars.
- **Static Navigation:** Clean, minimal header with a hierarchical directory structure.

### 2.2 Global Spacing & Containers
- **Max Width:** Global container max-width is `1280px`.
- **Vertical Rhythm:** Use consistent spacing units (8px grid). Margins between sections: `40px` to `64px`.

---

## 3. Typography (Enhanced for Long-Form)

### 3.1 Font Usage
| Context | Font | Usage |
|---------|------|-------|
| **Headings & UI** | `Inter` | Clean, geometric, authoritative. |
| **Long-Form Body** | `Inter` | Set with generous line-height and optimized line-width. |
| **Data & Financials**| `Roboto Mono` | Absolute requirement for all numerical data and tables. |

### 3.2 Readability Rules for Info Pages
- **Optimal Line Width:** For long-form text (Research/Glossary), limit content width to `720px` (approx. 65-75 characters per line).
- **Line Height:** Body text set to `1.7` for reduced eye strain during academic reading.
- **Semantic Headings:** Strict H1 -> H2 -> H3 hierarchy. No skipping levels. H2s must have clear top margins (`48px`) to signal section breaks.

---

## 4. Page Template Specifications

### 4.1 The Calculator Pages
- **Layout:** Centered single-column layout. Max-width `1200px`.
- **Focus:** The calculator root element is the primary focus. No secondary call-to-actions until the results are generated.
- **Strict UI:** Follow existing strict rules: Flat colors, 8px radii, monospace numbers, zero animation.
- **Context:** Brief explanatory text (3-4 sentences) above the calculator; detailed methodology sections below the calculator.

### 4.2 The Homepage / Root Hub Layout
- **Aesthetic:** Authoritative Financial Dashboard.
- **50-State Directory:** A clean, 4-column grid (3-column on tablet, 1-column on mobile) of state links.
- **Grid Item Style:** Flat borders, subtle hover background color change (`#f3f4f6`), no shadow lifts.
- **Trust Signals:** Prominent "Last Updated" timestamps and "Engine Verified" badges.
- **Structure:**
    1. Hero: Direct search/select for state.
    2. Primary Hub: The 50-State Grid.
    3. Secondary Hub: Direct links to Glossary and Research Hub.

### 4.3 Research, Glossary & Info Pages
- **Aesthetic:** Institutional Whitepaper.
- **Navigation:** Sticky "Table of Contents" (minimalist text-only) on the far right ONLY if width permits, otherwise at the top.
- **Content Flow:**
    - Title (H1)
    - Last Updated & Revision History
    - Executive Summary (Bold lead paragraph)
    - Detailed Content (The `720px` width constraint)
- **Tables:** Academic style. 1px solid borders, light gray headers (`#f3f4f6`), monospace fonts for all numerical values. No alternating row colors (stripes) unless the table exceeds 20 rows.
- **Footnotes:** Standard academic numbering at the bottom of the page.

---

## 5. Core Web Vitals & CLS (Strict)

### 5.1 Pre-Allocation
- **Calculator Results:** Must pre-allocate space via `min-height` or a hidden container that maintains layout dimensions.
- **Images/SVGs:** Explicit `width` and `height` attributes in HTML to prevent reflow.
- **Ad/Widget Space:** If any external widgets are used, their containers must have fixed pixel dimensions.

### 5.2 Loading
- **No Skeleton Loaders:** Use "Invisible to Visible" content swapping if necessary, but prioritize synchronous rendering.
- **Zero Layout Shift:** Content must never move more than 5px during the lifecycle of the page load.

---

## 6. Anti-Patterns (Explicitly Forbidden)

| Anti-Pattern | Reason |
|-------------|--------|
| Sidebars with "Recent Posts" | This is a directory/tool site, not a blog. |
| "Leave a Comment" / Reply Sections | Erodes institutional authority; maintenance overhead. |
| Staggered/Fade-in Animations | Creates perceived lag; distracting for financial analysis. |
| Center-aligned long-form text | Violates readability standards for academic content. |
| Playful/Round Typefaces | Signals casual/consumer product; unprofessional for taxes. |
| Gradients & Heavy Depth | Looks like a marketing "squeeze page"; erodes trust. |
| Tag Clouds or Post Categories | Blog navigation patterns that confuse the user. |

---

## 7. Interactive Components

### 7.1 Data Tables
- **Numerical Cells:** Right-aligned, monospace font.
- **Headers:** Left-aligned (unless over numerical columns), semibold, gray background.
- **Caption:** Every table must have an `aria-label` or `<caption>`.

### 7.2 The 50-State Hub Grid
- **Items:** Simple text links within bounded boxes.
- **Hover:** Instant background change to `#f3f4f6`. No motion.
- **Density:** High density allowed to minimize scrolling on the hub page.

---

## 8. Print Layout (Institutional Standard)

- **Header/Footer:** Minimalist. URL and Date only.
- **Backgrounds:** Forced to white. Text forced to black.
- **Hyperlinks:** Underlined for clarity, with the URL optionally printed in parentheses next to the text in research pages.
