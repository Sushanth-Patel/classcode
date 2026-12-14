import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Send, ShieldAlert } from 'lucide-react';
import { AuthView } from './components/AuthView';
import { CodeSymbolsBg } from './components/CodeSymbolsBg';
import { Header, type AppRoute } from './components/Header';
import { CHAT_NICKNAME_STORAGE_KEY, JoinChatModal } from './components/JoinChatModal';
import { VisitorPage } from './components/VisitorPage';
import { useMessages } from './hooks/useMessages';
import {
  checkIsAdmin,
  deleteMessage,
  getOrCreateVisitorKey,
  isSupabaseConfigured,
  recordPageVisit,
  supabase,
} from './lib/supabase';

const AdminPage = lazy(() =>
  import('./components/AdminPage').then((mod) => ({ default: mod.AdminPage })),
);

const SubmitPage = lazy(() =>
  import('./components/SubmitPage').then((mod) => ({ default: mod.SubmitPage })),
);

const ChatPage = lazy(() =>
  import('./components/ChatPage').then((mod) => ({ default: mod.ChatPage })),
);

function detectRoute(): AppRoute {
  if (typeof window === 'undefined') return 'visitor';
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  if (path === '/admin' || path.startsWith('/admin/') || hash === '#/admin') {
    return 'admin';
  }
  if (path === '/chat' || path.startsWith('/chat/') || hash === '#/chat') {
    return 'chat';
  }
  if (path === '/submit' || path.startsWith('/submit/') || hash === '#/submit') {
    return 'submit';
  }
  if (path === '/login' || path.startsWith('/login/') || hash === '#/login') {
    return 'login';
  }
  if (path === '/register' || path.startsWith('/register/') || hash === '#/register') {
    return 'register';
  }
  return 'visitor';
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(detectRoute);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!isSupabaseConfigured);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [onlineCount, setOnlineCount] = useState<number>(0);
  const [chatNickname, setChatNickname] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem(CHAT_NICKNAME_STORAGE_KEY) ?? '';
  });
  const [joinModalOpen, setJoinModalOpen] = useState<boolean>(false);

  const {
    messages,
    pinnedMessage,
    spotlightMessage,
    loading,
    loadingMore,
    hasMore,
    error,
    latestArrival,
    dismissLatestArrival,
    refresh,
    loadMore,
  } = useMessages({ trackArrivals: route === 'visitor' });

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    const client = supabase;

    const syncUser = async (nextSession: Session | null) => {
      setSession(nextSession);
      if (nextSession?.user) {
        const ok = await checkIsAdmin(nextSession.user.id).catch(() => false);
        setIsAdmin(ok);
      } else {
        setIsAdmin(false);
      }
      setAuthReady(true);
    };

    void client.auth.getSession().then(({ data }) => {
      void syncUser(data.session);
    });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      void syncUser(nextSession);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Real-time Supabase Presence: track active visitor tabs and report live count to Admin
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !authReady) return;
    const client = supabase;
    const presenceKey = `${getOrCreateVisitorKey()}-${Math.random().toString(36).slice(2, 7)}`;

    const channel = client.channel('classcode-online-presence', {
      config: { presence: { key: presenceKey } },
    });

    const updatePresenceCount = () => {
      const state = channel.presenceState();
      setOnlineCount(Object.keys(state).length);
    };

    channel
      .on('presence', { event: 'sync' }, updatePresenceCount)
      .on('presence', { event: 'join' }, updatePresenceCount)
      .on('presence', { event: 'leave' }, updatePresenceCount)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && route !== 'admin' && !isAdmin) {
          void channel.track({
            path: route,
            online_at: new Date().toISOString(),
          });
        }
      });

    return () => {
      void client.removeChannel(channel);
    };
  }, [authReady, isAdmin, route]);

  useEffect(() => {
    if (route === 'admin') {
      document.title = 'Admin Console — ClassCode';
    } else if (route === 'chat') {
      document.title = 'Class Chat — ClassCode';
    } else if (route === 'submit') {
      document.title = 'Share & Requests — ClassCode';
    } else if (route === 'login') {
      document.title = 'Login — ClassCode';
    } else if (route === 'register') {
      document.title = 'Register — ClassCode';
    } else {
      document.title = 'ClassCode — Code & Text Dispatches';
    }
  }, [route]);

  useEffect(() => {
    if (!authReady || route === 'admin' || isAdmin) return;
    const visitPath =
      route === 'chat'
        ? '/chat/'
        : route === 'submit'
          ? '/submit/'
          : route === 'login'
            ? '/login/'
            : route === 'register'
              ? '/register/'
              : '/';
    void recordPageVisit(visitPath);
  }, [authReady, route, isAdmin]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(detectRoute());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    const targetPath =
      nextRoute === 'admin'
        ? '/admin/'
        : nextRoute === 'chat'
          ? '/chat/'
          : nextRoute === 'submit'
            ? '/submit/'
            : nextRoute === 'login'
              ? '/login/'
              : nextRoute === 'register'
                ? '/register/'
                : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0 });
  }, []);

  const handleSignOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setIsAdmin(false);
    setSession(null);
    if (route === 'admin' || route === 'submit') {
      navigate('visitor');
    }
  };

  const handleAdminDeleteFromHome = async (id: number, imagePath?: string | null) => {
    await deleteMessage(id, imagePath);
    await refresh({ silent: true });
  };

  const openJoinChatModal = () => {
    setJoinModalOpen(true);
  };

  const handleConfirmChatNickname = (nextNickname: string) => {
    setChatNickname(nextNickname);
    window.localStorage.setItem(CHAT_NICKNAME_STORAGE_KEY, nextNickname);
    setJoinModalOpen(false);
    if (route !== 'chat') {
      navigate('chat');
    }
  };

  const handleCloseJoinModal = () => {
    setJoinModalOpen(false);
    if (route === 'chat' && !chatNickname.trim()) {
      navigate('visitor');
    }
  };

  const isChatModalOpen = joinModalOpen || (route === 'chat' && !chatNickname.trim());

  return (
    <div className={`app-shell ${route === 'chat' ? 'chat-route' : ''}`}>
      <CodeSymbolsBg />
      {route !== 'chat' && (
        <Header
          route={route}
          onNavigate={navigate}
          onOpenJoinChat={openJoinChatModal}
          isAuthenticated={Boolean(session)}
          isAdmin={isAdmin}
          onSignOut={() => void handleSignOut()}
        />
      )}

      {route === 'chat' ? (
        <Suspense
          fallback={
            <main className="main-content">
              <section className="card empty-state">
                <div className="muted">Opening Class Chat...</div>
              </section>
            </main>
          }
        >
          <ChatPage
            isAdmin={isAdmin}
            onlineCount={onlineCount}
            nickname={chatNickname}
            onOpenNicknameModal={openJoinChatModal}
            onBackHome={() => navigate('visitor')}
          />
        </Suspense>
      ) : (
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
              isAdmin={isAdmin}
              onDismissArrival={dismissLatestArrival}
              onLoadMore={() => void loadMore()}
              onDeleteMessage={handleAdminDeleteFromHome}
              onJoinChat={openJoinChatModal}
            />
          )}

        {(route === 'login' || route === 'register') && (
          <AuthView
            key={route}
            initialMode={route === 'register' ? 'register' : 'login'}
            onSuccess={(adminFlag) => navigate(adminFlag ? 'admin' : 'submit')}
          />
        )}

        {route === 'submit' && (
          !authReady ? (
            <section className="card empty-state">
              <div className="muted">Checking account session...</div>
            </section>
          ) : !session ? (
            <AuthView
              initialMode="register"
              onSuccess={(adminFlag) => navigate(adminFlag ? 'admin' : 'submit')}
            />
          ) : (
            <Suspense
              fallback={
                <section className="card empty-state">
                  <div className="muted">Loading submission portal...</div>
                </section>
              }
            >
              <SubmitPage
                session={session}
                isAdmin={isAdmin}
                onNavigateHome={() => navigate('visitor')}
                onNavigateAdmin={() => navigate('admin')}
              />
            </Suspense>
          )
        )}

        {route === 'admin' && (
          !authReady ? (
            <section className="card empty-state">
              <div className="muted">Checking session...</div>
            </section>
          ) : !session ? (
            <AuthView
              initialMode="login"
              onSuccess={(adminFlag) => navigate(adminFlag ? 'admin' : 'submit')}
            />
          ) : !isAdmin ? (
            <section className="card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="alert alert-error">
                <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Admin Access Restricted</strong>
                  <div style={{ marginTop: 4 }}>
                    Only the single ClassCode administrator can open the Admin Dashboard. Use{' '}
                    <strong>Share / Request</strong> to submit code, text, or pictures for approval.
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn btn-primary" onClick={() => navigate('submit')}>
                  <Send size={14} />
                  <span>Go to Share / Request</span>
                </button>
              </div>
            </section>
          ) : (
            <Suspense
              fallback={
                <section className="card empty-state">
                  <div className="muted">Loading admin console...</div>
                </section>
              }
            >
              <AdminPage
                session={session}
                pinnedMessage={pinnedMessage}
                onlineCount={onlineCount}
                onRefreshPublicFeed={() => refresh({ silent: true })}
              />
            </Suspense>
          )
        )}
        </main>
      )}

      <JoinChatModal
        open={isChatModalOpen}
        initialNickname={chatNickname}
        isSwitchingNickname={route === 'chat' && Boolean(chatNickname.trim())}
        onClose={handleCloseJoinModal}
        onConfirm={handleConfirmChatNickname}
      />
    </div>
  );
}
