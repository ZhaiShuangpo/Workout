import { lazy, Suspense } from 'react';
import { Dumbbell, ClipboardList, BarChart3, ShieldAlert } from 'lucide-react';
import { FeedbackProvider } from './components/FeedbackUI';
import { useHashRoute, type AppRoute } from './hooks/useHashRoute';

const WorkoutPage = lazy(() => import('./pages/WorkoutPage').then(module => ({ default: module.WorkoutPage })));
const PlansPage = lazy(() => import('./pages/PlansPage').then(module => ({ default: module.PlansPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then(module => ({ default: module.ProfilePage })));

const NAV_ITEMS: { route: AppRoute; label: string; icon: typeof Dumbbell }[] = [
  { route: '/', label: '训练', icon: Dumbbell },
  { route: '/plans', label: '计划', icon: ClipboardList },
  { route: '/profile', label: '统计', icon: BarChart3 }
];

function PageFallback() {
  return (
    <div className="page" style={{ alignItems: 'center', justifyContent: 'center', minBlockSize: '40dvh', color: 'var(--text-muted)' }}>
      <span style={{ fontSize: '0.875rem' }}>加载中...</span>
    </div>
  );
}

function App() {
  const [route, navigate] = useHashRoute();
  const showInsecureBanner =
    typeof window !== 'undefined' && !window.isSecureContext && window.location.hostname !== 'localhost';

  return (
    <FeedbackProvider>
      <main className="app-main">
        {showInsecureBanner && (
          <div
            role="alert"
            style={{
              margin: '12px 16px 0',
              padding: '9px 12px',
              borderRadius: '12px',
              background: 'var(--amber-soft)',
              border: '1px solid var(--amber-border)',
              color: 'var(--amber-color)',
              fontSize: '0.75rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              lineHeight: 1.4
            }}
          >
            <ShieldAlert size={15} style={{ flexShrink: 0 }} />
            <span>当前为 HTTP 连接，离线安装与系统通知不可用，建议后续绑定 HTTPS 域名。</span>
          </div>
        )}

        <Suspense fallback={<PageFallback />}>
          {route === '/' && <WorkoutPage />}
          {route === '/plans' && <PlansPage />}
          {route === '/profile' && <ProfilePage />}
        </Suspense>
      </main>

      {/* 底部悬浮毛玻璃导航 Dock */}
      <div className="bottom-dock-wrap">
        <nav aria-label="主导航" className="bottom-dock">
          {NAV_ITEMS.map(({ route: itemRoute, label, icon: Icon }) => {
            const isActive = route === itemRoute;
            return (
              <button
                key={itemRoute}
                type="button"
                className="dock-item"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => navigate(itemRoute)}
              >
                <Icon size={21} strokeWidth={isActive ? 2.4 : 1.8} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </FeedbackProvider>
  );
}

export default App;
