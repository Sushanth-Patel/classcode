# ClassCode — Live Code & Text Sharing on Render Static Sites + Supabase

**ClassCode** is a real-time, responsive code, data, and text sharing web app built for **Render Static Sites** + **Supabase**.  
A single admin (**Sushanth Patel**) can publish directly and moderate community requests, while anyone can register an account, submit code or text for admin approval, and view approved posts live on the home page with **zero Render redeploys**.

## Features

- **Unified Login & Register (with Show Password toggle)**:
  - **Login** (`/login/`) works for both registered contributors and the single admin (`Sushanth Patel`).
  - **Register** (`/register/`) lets anyone create an account to submit code, data, or text for admin approval.
- **Single-Admin Moderation & Password Management (`/admin/`)**:
  - **Admin-Only Direct Publish & Deletion**: Only the single admin can publish straight to Home and sees the small delete icon below posts.
  - **Approval Queue**: Receives real-time notifications for pending user submissions, and can **Approve**, **Approve & Pin**, **Edit & Approve**, or **Decline** with an optional note.
  - **Edit Any Post**: Admin can edit both admin-published posts and user-submitted posts.
  - **Change Password**: Admin can update their password anytime by verifying their old password and entering a new password.
  - **Traffic Monitor**: Daily (`14d` / `30d`) and Monthly (`12m`) visit analytics powered by `public.page_visits` and `public.get_traffic_stats`.
- **Responsive `#FBF5EE` Glass Design**:
  - Warm `#FBF5EE` (`rgb(251, 245, 238)`) background with dispersed small code symbols (`</>`, `{}`, `()`, `[]`), frosted glass content blocks, automatic real-time sync (no manual sync button), GFM Markdown, syntax-highlighted code, and drag-and-drop file uploads.
