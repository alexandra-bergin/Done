# web/AGENTS.md

> Web workspace conventions. Under the root `AGENTS.md` scope.

## Stack & Config

- **Framework**: Vite + React + React Router DOM
- **State Management**: Tanstack React Query (for API queries and mutations)
- **Styling**: Tailwind CSS + Custom CSS Theme variables (shadcn UI compatible)
- **Icons**: `lucide-react`

## Core Frontend Rules

### 1. Zero Inline Styles

Never use inline `style={{ ... }}` blocks in React components. If a style exists, it must be mapped to a Tailwind utility class or a dynamic class name tied to CSS variables.

**Bad**:
```tsx
<div style={{ display: 'flex', gap: '20px', padding: '16px' }}>...</div>
```

**Good**:
```tsx
<div className="flex gap-5 p-4">...</div>
```

### 2. Variable-Based Colors (Shadcn System)

All colors must reference the central CSS variables mapped in `web/src/styles.css` and extended in `web/tailwind.config.js`. This allows real-time theme swapping.

- **Primary Colors**: `bg-primary`, `text-primary`, `border-primary`
- **Secondary Colors**: `bg-secondary`, `text-secondary`, `border-secondary`
- **Theme Background**: `bg-background`, `text-foreground`
- **Cards & Popovers**: `bg-card`, `text-card-foreground`
- **Borders & Inputs**: `border-border`, `focus:ring-primary`

### 3. Central Theme Provider (`useTheme`)

Any component that needs to monitor or switch the active theme should use the custom hook from `web/src/components/ThemeProvider.tsx`:

```tsx
import { useTheme } from '../components/ThemeProvider';

const { theme, setTheme } = useTheme();
// theme is 'done' | 'slate' | 'violet' | 'rose' | 'orange' | 'dark'
```

Selecting a theme updates the active class list on `document.body` (e.g. adding `.theme-slate`), shifting HSL tokens globally.

## Component Checklist

When writing a new UI component:
- Ensure it does not contain absolute colors (like `bg-red-500` or `text-blue-600` unless representing hard static states like red error flags).
- Use `cn(...)` utility (from `clsx` and `tailwind-merge`) when conditionally joining classes.
- Design responsive layouts using Tailwind media breaks (`md:`, `lg:`).
