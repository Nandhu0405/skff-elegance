# SKFF E-Commerce Platform (`skff-elegance` / `skff-ecommerce`)

Organized into three top-level directories for **Frontend**, **Backend**, and **Database**:

```text
skff-ecommerce-main/
├── frontend/     # React + Vite + Tailwind CSS application
├── backend/      # Express + Mongoose backend API & authentication module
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
Copy `backend/.env.example` to `backend/.env` and configure your environment variables (`PORT`, `NODE_ENV`, `CORS_ORIGIN`, `MONGODB_URI`, `JWT_SECRET`), then run:
```bash
cd backend
npm install
npm run dev
```
*(Or `npm start` for a standard run without file watching.)*

### 3. Database
See `database/README.md` for details on the existing client-side data model and how `schema/`, `migrations/`, and `seeds/` are organized alongside the MongoDB Atlas backend connection.
