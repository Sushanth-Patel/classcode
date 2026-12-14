import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Header, type AppRoute } from './components/Header';
import { VisitorPage } from './components/VisitorPage';
import { useMessages } from './hooks/useMessages';
import { recordPageVisit } from './lib/supabase';

const AdminPage = lazy(() =>
  import('./components/AdminPage').then((mod) => ({ default: mod.AdminPage })),
);

const SubmitPage = lazy(() =>
  import('./components/SubmitPage').then((mod) => ({ default: mod.SubmitPage })),
);

function detectRoute(): AppRoute {
  if (typeof window === 'undefined') return 'visitor';
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  if (path === '/admin' || path.startsWith('/admin/') || hash === '#/admin') {
    return 'admin';
  }
  if (path === '/submit' || path.startsWith('/submit/') || hash === '#/submit') {
    return 'submit';
  }
  return 'visitor';
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(detectRoute);

  const {
    messages,
    pinnedMessage,
    spotlightMessage,
    loading,
    loadingMore,
    hasMore,
    error,
    realtimeState,
    latestArrival,
    dismissLatestArrival,
    refresh,
    loadMore,
  } = useMessages({ trackArrivals: route === 'visitor' });

  useEffect(() => {
    if (route === 'admin') {
      document.title = 'Admin Console — ClassCode';
    } else if (route === 'submit') {
      document.title = 'Share & Requests — ClassCode';
    } else {
      document.title = 'ClassCode — Live Code & Text Dispatches';
    }
  }, [route]);

  // Record visitor traffic on public routes (/ and /submit/)
  useEffect(() => {
    if (route === 'admin') return;
    const visitPath = route === 'submit' ? '/submit/' : '/';
    void recordPageVisit(visitPath);
  }, [route]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(detectRoute());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    const targetPath =
      nextRoute === 'admin' ? '/admin/' : nextRoute === 'submit' ? '/submit/' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0 });
  }, []);

  return (
    <div className="app-shell">
      <Header
        route={route}
        onNavigate={navigate}
        realtimeState={realtimeState}
        onRefresh={() => void refresh()}
      />

      <main className="main-content">
        {route === 'visitor' && (
          <VisitorPage
            messages={messages}
            spotlightMessage={spotlightMessage}
            loading={loading}
            loadingMore={loadingMore}
            hasMore={hasMore}
            error={error}
            latestArrival={latestArrival}
            onDismissArrival={dismissLatestArrival}
            onLoadMore={() => void loadMore()}
            onNavigateSubmit={() => navigate('submit')}
          />
        )}

        {route === 'submit' && (
          <Suspense
            fallback={
              <section className="card empty-state">
                <div className="muted">Loading submission portal...</div>
              </section>
            }
          >
            <SubmitPage
              onNavigateHome={() => navigate('visitor')}
              onNavigateAdmin={() => navigate('admin')}
            />
          </Suspense>
        )}

        {route === 'admin' && (
          <Suspense
            fallback={
              <section className="card empty-state">
                <div className="muted">Loading admin console...</div>
              </section>
            }
          >
            <AdminPage
              pinnedMessage={pinnedMessage}
              onRefreshPublicFeed={() => refresh({ silent: true })}
              onNavigateSubmit={() => navigate('submit')}
            />
          </Suspense>
        )}
      </main>
    </div>
  );
}
