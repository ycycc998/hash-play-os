import { PointsPage, TasksPage } from '@web/pages/PointsPage';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@web/components/AppShell';
import { BannedScreen, ErrorScreen, LoadingScreen } from '@web/components/StatusScreens';
import { ToastProvider } from '@web/components/ui/toast';
import { AuthProvider, useAuth } from '@web/contexts/AuthContext';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { NotificationsProvider } from '@web/contexts/NotificationsContext';
import { AchievementsPage } from '@web/pages/AchievementsPage';
import { CampaignsPage } from '@web/pages/CampaignsPage';
import { ComingSoonPage } from '@web/pages/ComingSoonPage';
import { FeedbackPage } from '@web/pages/FeedbackPage';
import { FriendsPage } from '@web/pages/FriendsPage';
import { HomePage } from '@web/pages/HomePage';
import { LoginPage } from '@web/pages/LoginPage';
import { MePage } from '@web/pages/MePage';
import { NotFoundPage } from '@web/pages/NotFoundPage';
import { NotificationsPage } from '@web/pages/NotificationsPage';
import { PuzzlesPage } from '@web/pages/PuzzlesPage';
import { RewardsPage } from '@web/pages/RewardsPage';
import { SharePage } from '@web/pages/SharePage';

const GamesPage = React.lazy(() => import('@web/pages/GamesPage').then(m => ({ default: m.GamesPage })));
const GamePage = React.lazy(() => import('@web/pages/GamesPage').then(m => ({ default: m.GamePage })));
const GameHistoryPage = React.lazy(() => import('@web/pages/GamesPage').then(m => ({ default: m.GameHistoryPage })));
const GameVerifyPage = React.lazy(() => import('@web/pages/GamesPage').then(m => ({ default: m.GameVerifyPage })));

/** 登录门禁：按 AuthContext 状态展示加载 / 登录落地页 / 封禁页 / 错误页，登录后才挂载主界面 */
function RequireAuth({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { status, errorCode } = useAuth();

  if (status === 'authenticated') return <>{children}</>;
  if (status === 'loading') return <LoadingScreen />;
  if (status === 'needsTelegram' || status === 'loggedOut' || status === 'invalidInitData') {
    return <LoginPage />;
  }
  if (status === 'banned') return <BannedScreen />;
  if (status === 'rateLimited') {
    return <ErrorScreen title={t('auth.rateLimitedTitle')} description={t('auth.rateLimitedDesc')} />;
  }
  return <ErrorScreen code={errorCode} />;
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <React.Suspense fallback={<LoadingScreen />}><Routes>
            <Route
              element={
                <RequireAuth>
                  <FeatureFlagsProvider>
                    <NotificationsProvider>
                      <AppShell />
                    </NotificationsProvider>
                  </FeatureFlagsProvider>
                </RequireAuth>
              }
            >
              <Route index element={<HomePage />} />
              <Route path="points" element={<PointsPage />} />
                <Route path="tasks" element={<TasksPage />} />
                <Route path="games" element={<GamesPage />} />
              <Route path="games/history" element={<GameHistoryPage />} />
              <Route path="games/rounds/:id" element={<GameVerifyPage />} />
              <Route path="games/:code" element={<GamePage />} />
              <Route path="coming-soon/points" element={<Navigate to="/points" replace />} /><Route path="coming-soon/tasks" element={<Navigate to="/tasks" replace />} /><Route path="coming-soon/games" element={<Navigate to="/games" replace />} />
              <Route path="share" element={<SharePage />} />
              <Route path="friends" element={<FriendsPage />} />
              <Route path="achievements" element={<AchievementsPage />} />
              <Route path="campaigns" element={<CampaignsPage />} />
              <Route path="feedback" element={<FeedbackPage />} />
              <Route path="puzzles" element={<PuzzlesPage />} />
              <Route path="rewards" element={<RewardsPage />} />
              <Route path="rewards/history" element={<RewardsPage />} />
              <Route path="me" element={<MePage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="coming-soon/:feature" element={<ComingSoonPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes></React.Suspense>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
