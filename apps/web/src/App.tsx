import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@web/components/AppShell';
import { BannedScreen, ErrorScreen, LoadingScreen } from '@web/components/StatusScreens';
import { ToastProvider } from '@web/components/ui/toast';
import { AuthProvider, useAuth } from '@web/contexts/AuthContext';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { NotificationsProvider } from '@web/contexts/NotificationsContext';
import { LoginPage } from '@web/pages/LoginPage';
import { NotFoundPage } from '@web/pages/NotFoundPage';

// M4-F12：路由级懒加载代码分割，降低首屏主包体积（每个页面独立 chunk）。
const HomePage = React.lazy(() => import('@web/pages/HomePage').then(m => ({ default: m.HomePage })));
const PointsPage = React.lazy(() => import('@web/pages/PointsPage').then(m => ({ default: m.PointsPage })));
const TasksPage = React.lazy(() => import('@web/pages/PointsPage').then(m => ({ default: m.TasksPage })));
const SharePage = React.lazy(() => import('@web/pages/SharePage').then(m => ({ default: m.SharePage })));
const FriendsPage = React.lazy(() => import('@web/pages/FriendsPage').then(m => ({ default: m.FriendsPage })));
const AchievementsPage = React.lazy(() => import('@web/pages/AchievementsPage').then(m => ({ default: m.AchievementsPage })));
const CampaignsPage = React.lazy(() => import('@web/pages/CampaignsPage').then(m => ({ default: m.CampaignsPage })));
const FeedbackPage = React.lazy(() => import('@web/pages/FeedbackPage').then(m => ({ default: m.FeedbackPage })));
const PuzzlesPage = React.lazy(() => import('@web/pages/PuzzlesPage').then(m => ({ default: m.PuzzlesPage })));
const RewardsPage = React.lazy(() => import('@web/pages/RewardsPage').then(m => ({ default: m.RewardsPage })));
const MePage = React.lazy(() => import('@web/pages/MePage').then(m => ({ default: m.MePage })));
const NotificationsPage = React.lazy(() => import('@web/pages/NotificationsPage').then(m => ({ default: m.NotificationsPage })));
const ComingSoonPage = React.lazy(() => import('@web/pages/ComingSoonPage').then(m => ({ default: m.ComingSoonPage })));
const GamesPage = React.lazy(() => import('@web/pages/GamesPage').then(m => ({ default: m.GamesPage })));
const GamePage = React.lazy(() => import('@web/pages/GamesPage').then(m => ({ default: m.GamePage })));
const GameHistoryPage = React.lazy(() => import('@web/pages/GamesPage').then(m => ({ default: m.GameHistoryPage })));
const GameVerifyPage = React.lazy(() => import('@web/pages/GamesPage').then(m => ({ default: m.GameVerifyPage })));
const TeamPage = React.lazy(() => import('@web/pages/TeamPage').then(m => ({ default: m.TeamPage })));
const StagesPage = React.lazy(() => import('@web/pages/StagesPage').then(m => ({ default: m.StagesPage })));
const StageChallengePage = React.lazy(() => import('@web/pages/StagesPage').then(m => ({ default: m.StageChallengePage })));
const ChestPage = React.lazy(() => import('@web/pages/ChestPage').then(m => ({ default: m.ChestPage })));
const DuelPage = React.lazy(() => import('@web/pages/DuelPage').then(m => ({ default: m.DuelPage })));
const SupportPage = React.lazy(() => import('@web/pages/SupportPage').then(m => ({ default: m.SupportPage })));
const SeasonPage = React.lazy(() => import('@web/pages/SeasonPage').then(m => ({ default: m.SeasonPage })));
const LeaderboardPage = React.lazy(() => import('@web/pages/LeaderboardPage').then(m => ({ default: m.LeaderboardPage })));
const CollectionPage = React.lazy(() => import('@web/pages/CollectionPage').then(m => ({ default: m.CollectionPage })));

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
              <Route path="team" element={<TeamPage />} />
              <Route path="stages" element={<StagesPage />} />
              <Route path="stages/:no" element={<StageChallengePage />} />
              <Route path="chest" element={<ChestPage />} />
              <Route path="duel" element={<DuelPage />} />
              <Route path="support" element={<SupportPage />} />
              <Route path="season" element={<SeasonPage />} />
              <Route path="leaderboard" element={<LeaderboardPage />} />
              <Route path="collection" element={<CollectionPage />} />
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
