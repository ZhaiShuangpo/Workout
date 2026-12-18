import { useCallback, useEffect, useState } from 'react';

export type AppRoute = '/' | '/plans' | '/profile';

const ROUTE_TITLES: Record<AppRoute, string> = {
  '/': '训练 · 健身记录',
  '/plans': '计划与动作库 · 健身记录',
  '/profile': '数据统计 · 健身记录'
};

function parseHashRoute(): AppRoute {
  if (typeof window === 'undefined') return '/';
  const raw = window.location.hash.replace(/^#/, '') || '/';
  if (raw === '/plans' || raw.startsWith('/plans/')) return '/plans';
  if (raw === '/profile' || raw.startsWith('/profile/')) return '/profile';
  return '/';
}

export function navigateTo(route: AppRoute) {
  if (typeof window === 'undefined') return;
  const targetHash = `#${route}`;
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash;
  }
}

export function useHashRoute(): [AppRoute, (route: AppRoute) => void] {
  const [route, setRoute] = useState<AppRoute>(parseHashRoute);

  useEffect(() => {
    const sync = () => {
      const next = parseHashRoute();
      setRoute(next);
      document.title = ROUTE_TITLES[next];
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    navigateTo(nextRoute);
    setRoute(nextRoute);
    document.title = ROUTE_TITLES[nextRoute];
  }, []);

  return [route, navigate];
}
