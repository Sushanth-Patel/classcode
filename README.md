# CodeShare — Live Code & Text Sharing on Render Static Sites + Supabase

**CodeShare** is a real-time code, data, and text sharing web app built for **Render Static Sites** + **Supabase**.  
A single admin can publish immediately and moderate community requests, while anyone can register an account, submit code or text for admin approval, and view approved posts live on the home page with **zero Render redeploys**.

## Features

- **Single Admin + Approval Workflow**:
  - **Only the single admin** (enforced by a singleton unique index in `public.admin_users`) can publish directly to the home page, approve/decline requests, pin to spotlight, and edit or delete **any** post (both admin posts and user-submitted posts).
  - **Registered Users** (`/submit/`) can create an account, upload or write code/text/data, edit/withdraw pending submissions, and watch their request status update live from *Pending* → *Approved* or *Declined*.
- **Admin Traffic Monitor (`/admin/`)**:
  - Real-time KPI summary (Today's Visits, Monthly Visits, Total Visits, Pending Approvals) and interactive **Daily (14d / 30d)** & **Monthly (12m)** bar charts backed by `public.page_visits` and `public.get_traffic_stats`.
- **Warm `#FBF5EE` Code-Pattern Theme**:
  - Uses `#FBF5EE` (`rgb(251, 245, 238)`) with delicate monospace code symbols scattered across the background and crisp elevated reading cards.
- **Rich Markdown, Code Highlighting & File Uploads**:
  - Supports GFM Markdown (DOMPurify-sanitized), Plain Text, and syntax-highlighted Code blocks, plus drag-and-drop file uploads (`.txt`, `.md`, `.json`, `.py`, `.ts`, `.sql`, etc.), one-click copy, and file downloads.
- **Live Auto-Updates & Zero Server Sleep**:
  - Deployed as a free **Render Static Site** with Supabase Realtime `postgres_changes`.

---

## 1. Set Up Supabase (Free Tier)

1. Run [`supabase/schema.sql`](supabase/schema.sql) in your Supabase **SQL Editor**.
2. Create your single admin user under **Authentication → Users → Add user → Create new user** (enable *Auto Confirm User*).
3. Authorize that single admin in **SQL Editor** (only 1 row is allowed):
   ```sql
   insert into public.admin_users (user_id, label)
   select id, email from auth.users
   where email = 'your-admin@example.com'
   on conflict do nothing;
   ```
4. Ensure public signups remain enabled under **Authentication → Sign In / Providers** so contributors can register at `/submit/`. *(Optional: disable "Confirm email" on Email provider if you don't want new users blocked by Supabase free-tier email limits.)*

---

## 2. Run Locally

```bash
npm install
cp .env.example .env.local
# Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local
npm run dev
```

- Home feed: `http://localhost:5173/`
- Register & Request Share: `http://localhost:5173/submit/`
- Admin Dashboard: `http://localhost:5173/admin/`

---

## 3. Deploy on Render (Static Site)

1. Push to GitHub and deploy as a **Render Static Site** (`npm ci && npm run build`, publish directory `dist`, or via [`render.yaml`](render.yaml)).
2. Add environment variables in Render:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
3. Optional Redirect/Rewrite rules in Render:
   - `/admin` → `/admin/` (`Redirect`)
   - `/submit` → `/submit/` (`Redirect`)
   - `/*` → `/index.html` (`Rewrite`)
