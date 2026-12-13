# PageAudit AI - Design System (`Clean Technical Studio`)

## 1. Visual Direction
Crisp technical workspace tailored for indie SaaS founders inspecting conversion scores, prioritized CRO issues, and n8n webhook JSON payloads. Deliberately contrasts with ReceiptLens (`Warm Paper Ledger`) by using cool slate-white surfaces paired with sharp cobalt accents.

- **Liveliness Targets:** `ENERGY 2 / RHYTHM 2 / MOTION 1`
- **Typography:**
  - Body / Display: `@fontsource/plus-jakarta-sans`
  - Numeric Scores, Tokens & JSON Payloads: `@fontsource/jetbrains-mono` (`font-variant-numeric: tabular-nums`)

---

## 2. Color Tokens (WCAG AA >= 4.5:1 Text, >= 3:1 Controls)

### Light Theme (`[data-theme="light"]`)
- `--bg`: `#F8FAFC` (Slate Studio canvas)
- `--surface`: `#FFFFFF` (Primary card surface)
- `--surface-muted`: `#F1F5F9` (Telemetry / code inset)
- `--ink`: `#0F172A` (Primary text, contrast >= 15:1 on white)
- `--ink-muted`: `#475569` (Secondary text, contrast >= 7:1 on white)
- `--border`: `#E2E8F0` (Subtle dividers)
- `--border-control`: `#94A3B8` (Input/button borders >= 3:1)
- `--accent`: `#1D4ED8` (Cobalt primary CTA, >= 6.7:1 white ink contrast)
- `--accent-hover`: `#1E40AF`
- `--accent-ink`: `#FFFFFF`
- `--accent-soft`: `#DBEAFE`
- `--accent-soft-ink`: `#1E3A8A`
- `--danger-bg`: `#FEF2F2`
- `--danger-border`: `#DC2626`
- `--danger-ink`: `#991B1B`
- `--warn-bg`: `#FFFBEB`
- `--warn-border`: `#D97706`
- `--warn-ink`: `#92400E`

### Dark Theme (`[data-theme="dark"]`)
- `--bg`: `#0B1120`
- `--surface`: `#111827`
- `--surface-muted`: `#1E293B`
- `--ink`: `#F8FAFC`
- `--ink-muted`: `#CBD5E1`
- `--border`: `#1E293B`
- `--border-control`: `#64748B`
- `--accent`: `#60A5FA`
- `--accent-hover`: `#3B82F6`
- `--accent-ink`: `#0B1120`
- `--accent-soft`: `#1E3A8A`
- `--accent-soft-ink`: `#DBEAFE`
- `--danger-bg`: `#450A0A`
- `--danger-border`: `#EF4444`
- `--danger-ink`: `#FECACA`
- `--warn-bg`: `#451A03`
- `--warn-border`: `#F59E0B`
- `--warn-ink`: `#FDE68A`

---

## 3. Interaction & Accessibility Rules
- All interactive buttons, inputs, selects, and tabs maintain a minimum height of `44px`.
- Visible `<label htmlFor="...">` elements accompany every form field.
- Zero horizontal overflow at `375px` mobile viewport; tables and JSON previews scroll strictly within bounded containers.
