# Text Viewer — Live Admin Dispatches for Render Static Sites

A lightweight, real-time **Text Viewer** built for **Render Static Sites** + **Supabase**.  
An admin can send messages or upload text/code files at `/admin/`, and visitors at `/` see every update live **without redeploying Render** and without refreshing the browser.

## Features

- **Zero Render Redeploys for New Text**: Messages are stored in Supabase Postgres and pushed live via Supabase Realtime (`postgres_changes`).
- **No Free-Tier Server Sleep**: Deployed as a **Render Static Site** (`runtime: static`), so there is no Node/Python server spin-down delay.
- **Spotlight + Message History Feed**: Features either a pinned notice or the latest message prominently at the top, plus a searchable, filterable history feed with cursor pagination.
- **Rich Text, Markdown, & Code**: Renders GitHub-Flavored Markdown (sanitized with DOMPurify), plain text, and syntax-highlighted code blocks with per-block copy buttons and file downloads.
- **File Upload & Drag-and-Drop**: Admins can drag and drop `.txt`, `.md`, `.json`, `.csv`, `.log`, `.py`, `.ts`, `.sql`, and other text files directly into the composer.
- **Locked-Down Admin Security**: Only authenticated users listed in `public.admin_users` can insert, edit, pin, or delete messages (enforced by Postgres Row-Level Security).

---

## 1. Set Up Supabase (Free Tier)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase Dashboard and run the entire contents of [`supabase/schema.sql`](supabase/schema.sql).
   - Creates `public.messages` and `public.admin_users`
   - Enables Row-Level Security (public read-only, admin-only write)
   - Adds `public.messages` to the `supabase_realtime` publication
3. Create your admin user:
   - Go to **Authentication → Users → Add user → Create new user** and enter your admin email and password (check *Auto Confirm User*).
   - *(Recommended)* Go to **Authentication → Sign In / Providers** and disable **Allow new users to sign up** if only you need accounts.
4. Authorize that user as admin in **SQL Editor**:
   ```sql
   insert into public.admin_users (user_id, label)
   select id, email from auth.users
   where email = 'your-admin@example.com'
   on conflict (user_id) do nothing;
   ```
5. Copy your credentials from **Project Settings → Data API / API Keys**:
   - **Project URL** (`https://xxxxx.supabase.co`)
   - **Publishable Key** (`sb_publishable_...`, or legacy `anon` public key — **never** use `service_role` or `sb_secret_...` in frontend env vars)

---

## 2. Run Locally

```bash
npm install
cp .env.example .env.local
# Fill in VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local
npm run dev
```

- Visitor page: `http://localhost:5173/`
- Admin console: `http://localhost:5173/admin/`

---

## 3. Deploy to Render (Static Site)

### Option A: Render Blueprint (`render.yaml`)

1. Push this folder to a GitHub/GitLab repository.
2. In Render Dashboard, click **New + → Blueprint** and select your repo.
3. Render reads [`render.yaml`](render.yaml) automatically. When prompted for environment variables, enter:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
4. Deploy.

### Option B: Manual Static Site in Render Dashboard

1. Click **New + → Static Site** and connect your repository.
2. Configure:
   - **Build Command**: `npm ci && npm run build`
   - **Publish Directory**: `dist`
3. Under **Environment**, add:
   - `VITE_SUPABASE_URL` = your Supabase URL
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = your Supabase Publishable Key
4. *(Optional)* Under **Redirects/Rewrites**, add `/*` → `/index.html` (`Rewrite`). Even without a rewrite rule, `/admin/` works directly because `dist/admin/index.html` is generated at build time.

---

## Usage

1. Visit `https://your-site.onrender.com/admin/` and sign in with your Supabase admin email & password.
2. Type a message, paste Markdown/code, or drag-and-drop any text file into the editor and click **Publish Live**.
3. Open `https://your-site.onrender.com/` in another tab — the message appears in the Spotlight immediately with no page reload and no Render redeploy.
