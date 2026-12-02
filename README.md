# SKFF E-Commerce Platform (`skff-ecommerce`)

Organized into three top-level directories for **Frontend**, **Backend**, and **Database**:

```text
skff-ecommerce-main/
├── frontend/     # React + Vite + Tailwind CSS application
├── backend/      # Backend folder structure prepared for future API integration
├── database/     # Database schema, migrations, seeds, and persistence documentation
├── .gitignore
└── README.md
```

## Running Each Part Separately (VS Code Terminal)

### 1. Frontend
```bash
cd frontend
npm install
npm run dev
```
For production build and preview:
```bash
cd frontend
npm run build
npm run preview
```

### 2. Backend
No backend APIs are currently implemented (the frontend uses `frontend/src/data/mockData.js` and browser `localStorage`). To run the placeholder entry point:
```bash
cd backend
npm start
```
Copy `backend/.env.example` to `backend/.env` when configuring future backend services.

### 3. Database
No database engine is currently configured. See `database/README.md` for details on the existing client-side data model and how `schema/`, `migrations/`, and `seeds/` are organized for future setup.
