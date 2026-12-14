import { AlertTriangle } from 'lucide-react';

export function SetupNotice() {
  return (
    <section className="card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="alert alert-pin">
        <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>Supabase environment variables are not configured yet.</strong>
          <div className="muted" style={{ marginTop: 4 }}>
            Connect a free Supabase project to enable ShareClassCode dispatches, approvals, and traffic monitoring.
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
        <div>
          <strong>1. Run the SQL schema</strong>: Copy <code className="mono">supabase/schema.sql</code> into your
          Supabase Dashboard -&gt; SQL Editor and run it.
        </div>
        <div>
          <strong>2. Add environment variables</strong>: Set these in <code className="mono">.env.local</code>{' '}
          (locally) or in your Render Static Site -&gt; Environment:
        </div>
        <pre className="setup-code">{`VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key_here`}</pre>
        <div className="muted" style={{ fontSize: 13 }}>
          Then rebuild or restart Vite. See <code className="mono">README.md</code> for the complete Render + Supabase
          setup checklist.
        </div>
      </div>
    </section>
  );
}
