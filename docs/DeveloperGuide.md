# StudyFlow Developer Guide

## Development Setup

### Prerequisites

- Node.js >= 20.0.0
- npm >= 10.0.0

### Installation

```bash
# Install dependencies
npm install

# Start local development server (runs on port 3000)
npm run dev

# Run unit and integration tests
npm test

# Run Vitest in watch mode
npx vitest

# Run linter
npm run lint

# Run TypeScript type check
npm run typecheck

# Build application bundle
npm run build
```

---

## Directory Layout

```
/
├── components/           # React UI components
│   ├── feedback/         # Empty, Error, Loading states & ErrorBoundary
│   ├── layout/           # Header, Container & Shell layouts
│   ├── screens/          # Primary screen views (HomeScreen, SetupScreen)
│   ├── shared/           # Shared modal sheets & app runtime
│   ├── study/            # Study session cards, timer displays & overlay
│   └── ui/               # Base UI primitives (Button, Card, BottomSheet)
├── hooks/                # Custom React hooks (useTheme, useFocusTrap, etc.)
├── lib/                  # Core domain logic
│   └── engine/           # Deterministic Scheduling Engine
│       ├── __tests__/    # Engine & Sprint verification tests
│       ├── export-import.ts
│       ├── recovery.ts
│       ├── recurrence.ts
│       ├── time.ts
│       └── validation.ts
├── repositories/         # Data access repository layer
├── storage/              # IndexedDB & SQLite storage drivers
└── store/                # Zustand application store (engine-store.ts)
```

---

## Testing Strategy & Best Practices

1. **Unit Tests**: Test pure functions in `lib/engine/` using Vitest.
2. **Store Tests**: Test state hydration, atomic storage persistence, and undo state invariants in `store/engine-store.ts`.
3. **Accessibility**: All interactive elements must include proper `aria-label`, keyboard focus support, and screen reader live regions.
4. **Zero-Flake Rule**: Tests must run deterministically without depending on external network access or volatile real-time timers.
