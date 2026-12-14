import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Header } from './components/Header';
import { VisitorPage } from './components/VisitorPage';
import { useMessages } from './hooks/useMessages';
import { useTheme } from './hooks/useTheme';

const AdminPage = lazy(() =>
  import('./components/AdminPage').then((mod) => ({ default: mod.AdminPage })),
);

type Route = 'visitor' | 'admin';

function detectRoute(): Route {
  if (typeof window === 'undefined') return 'visitor';
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  if (path === '/admin' || path.startsWith('/admin/') || hash === '#/admin') {
    return 'admin';
  }
  return 'visitor';
}

export function App() {
  const [route, setRoute] = useState<Route>(detectRoute);
  const { theme, toggleTheme } = useTheme();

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
    document.title =
      route === 'admin'
        ? 'Admin Console — Text Viewer'
        : 'Text Viewer — Live Admin Dispatches';
  }, [route]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(detectRoute());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextRoute: Route) => {
    const targetPath = nextRoute === 'admin' ? '/admin/' : '/';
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
        theme={theme}
        onToggleTheme={toggleTheme}
        realtimeState={realtimeState}
        onRefresh={() => void refresh()}
      />

      <main className="main-content">
        {route === 'visitor' ? (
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
            onNavigateAdmin={() => navigate('admin')}
          />
        ) : (
          <Suspense
            fallback={
              <section className="card empty-state">
                <div className="muted">Loading admin console...</div>
              </section>
            }
          >
            <AdminPage
              messages={messages}
              pinnedMessage={pinnedMessage}
              loadingMessages={loading}
              hasMore={hasMore}
              loadingMore={loadingMore}
              onLoadMore={() => void loadMore()}
              onRefreshMessages={() => refresh({ silent: true })}
            />
          </Suspense>
        )}
      </main>
    </div>
  );
}
