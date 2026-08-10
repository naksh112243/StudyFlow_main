# StudyFlow

StudyFlow is a calm, local-first study planner built around an elegant scheduling engine. The interface is meticulously crafted to keep students focused on a single question: *what should I study right now?*

This repository is a **local-first** Windows / Tauri digital timetable.

---

## 🛠️ Tech Stack & Architecture

- **Frontend & Server Routes**: Next.js 15 (App Router), React 19, Tailwind CSS v4, Motion (for transitions), and Zustand (client state).
- **Client Persistence**: IndexedDB for a resilient local-first, offline-capable experience.
- **Background Synchronization**: Structured transaction queue syncing client snapshots to the cloud.

---

## 📂 Project Structure

```text
├── app/                  # Next.js App Router layout and API routes (including OAuth & sync)
├── components/           # UI components, layout, study-cards, and the offline runtime provider
├── db/                   # Drizzle ORM database schemas, migrations, and seed scripts
├── lib/                  # Core application libraries:
│   └── engine/           # State-machine-based study scheduling & recurrence engine
├── storage/              # IndexedDB client-side schema, database client, and type declarations
├── sync/                 # Background sync-engine and transactional queues
├── repositories/         # Local and Cloud (D1) data persistence adapters
├── types/                # TypeScript global type definitions
└── public/               # Static assets and icons
```

---

## 🚀 Local Development

### 1. Prerequisites
- **Node.js**: `22.x` or newer (Required for Cloudflare / OpenNext compatibility)
- **npm**: `10.x` or newer
- **Cloudflare Wrangler CLI**: (Optional, installed as dev dependency)

### 2. Installation
Install project dependencies on a clean clone:
```bash
npm install
```

### 3. Running the Dev Server
Launch the local development environment:
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) to view the application.

### 4. Code Quality & Verification
To verify code formatting, type safety, and production build compliance:
```bash
npm run lint         # Run ESLint validation
npm run typecheck    # Validate TypeScript types
npm run build        # Build Next.js app in production mode
npm run cf:build     # Compile full-stack application using OpenNext
```

---



### Google OAuth redirect mismatches
Make sure the redirect URI configured in your Google Developer Console matches:
`https://<your-deployed-domain>/api/auth/callback`

---

## 📄 License & Changelog

StudyFlow is licensed under the **MIT License**. Check `CHANGELOG.md` for historical release notes.
