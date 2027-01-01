import * as React from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AdminLayout } from '@admin/components/AdminLayout';
import { ToastProvider } from '@admin/components/ui/toast';
import { AdminAuthProvider, useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { AdminFeatureFlagsProvider } from '@admin/contexts/AdminFeatureFlagsContext';
import { LoginPage } from '@admin/pages/LoginPage';
import { NotFoundPage } from '@admin/pages/NotFoundPage';

// M4-F12：路由级懒加载代码分割，降低管理后台首屏主包体积（每个页面独立 chunk）。
const DashboardPage = React.lazy(() => import('@admin/pages/DashboardPage').then(m => ({ default: m.DashboardPage })));
const PointsPage = React.lazy(() => import('@admin/pages/PointsPage').then(m => ({ default: m.PointsPage })));
const TasksPage = React.lazy(() => import('@admin/pages/PointsPage').then(m => ({ default: m.TasksPage })));
const GamesPage = React.lazy(() => import('@admin/pages/GamesPage').then(m => ({ default: m.GamesPage })));
const AdminAchievementsPage = React.lazy(() => import('@admin/pages/AchievementsPage').then(m => ({ default: m.AdminAchievementsPage })));
const AdminCosmeticsPage = React.lazy(() => import('@admin/pages/CosmeticsPage').then(m => ({ default: m.AdminCosmeticsPage })));
const AdminRewardsPage = React.lazy(() => import('@admin/pages/RewardsPage').then(m => ({ default: m.AdminRewardsPage })));
const FeaturesPage = React.lazy(() => import('@admin/pages/FeaturesPage').then(m => ({ default: m.FeaturesPage })));
const UsersPage = React.lazy(() => import('@admin/pages/UsersPage').then(m => ({ default: m.UsersPage })));
const UserDetailPage = React.lazy(() => import('@admin/pages/UserDetailPage').then(m => ({ default: m.UserDetailPage })));
const TagsPage = React.lazy(() => import('@admin/pages/TagsPage').then(m => ({ default: m.TagsPage })));
const ChannelsPage = React.lazy(() => import('@admin/pages/ChannelsPage').then(m => ({ default: m.ChannelsPage })));
const AnalyticsPage = React.lazy(() => import('@admin/pages/AnalyticsPage').then(m => ({ default: m.AnalyticsPage })));
const GrowthPage = React.lazy(() => import('@admin/pages/GrowthPage').then(m => ({ default: m.GrowthPage })));
const CampaignsPage = React.lazy(() => import('@admin/pages/CampaignsPage').then(m => ({ default: m.CampaignsPage })));
const MessagesPage = React.lazy(() => import('@admin/pages/MessagesPage').then(m => ({ default: m.MessagesPage })));
const FeedbackPage = React.lazy(() => import('@admin/pages/FeedbackPage').then(m => ({ default: m.FeedbackPage })));
const AuditLogsPage = React.lazy(() => import('@admin/pages/AuditLogsPage').then(m => ({ default: m.AuditLogsPage })));
const SupportPage = React.lazy(() => import('@admin/pages/SupportPage').then(m => ({ default: m.SupportPage })));
const RiskPage = React.lazy(() => import('@admin/pages/RiskPage').then(m => ({ default: m.RiskPage })));
const FactoryPage = React.lazy(() => import('@admin/pages/FactoryPage').then(m => ({ default: m.FactoryPage })));
const SeasonsPage = React.lazy(() => import('@admin/pages/SeasonsPage').then(m => ({ default: m.SeasonsPage })));

const ThirdPartyAppsPage = React.lazy(() => import('@admin/pages/ThirdPartyAppsPage').then(m => ({ default: m.ThirdPartyAppsPage })));

const MembershipPage = React.lazy(() => import('@admin/pages/MembershipPage').then(m => ({ default: m.MembershipPage })));

const AdsPage = React.lazy(() => import('@admin/pages/AdsPage').then(m => ({ default: m.AdsPage })));

/** 未登录访问管理页面 → 跳转登录页，并记住原始地址（含查询参数） */
function RequireAdmin() {
  const { status } = useAdminAuth();
  const location = useLocation();
  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <Outlet />;
}

export default function App() {
  return (
    <BrowserRouter basename="/admin">
      <ToastProvider>
        <AdminAuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAdmin />}>
              <Route
                element={
                  <AdminFeatureFlagsProvider>
                    <AdminLayout />
                  </AdminFeatureFlagsProvider>
                }
              >
                <Route index element={<DashboardPage />} />
                <Route path="points" element={<PointsPage />} />
                <Route path="tasks" element={<TasksPage />} />
                <Route path="games" element={<GamesPage />} />
                <Route path="achievements" element={<AdminAchievementsPage />} />
                <Route path="cosmetics" element={<AdminCosmeticsPage />} />
                <Route path="rewards" element={<AdminRewardsPage />} />
                <Route path="features" element={<FeaturesPage />} />
                <Route path="users" element={<UsersPage />} />
                <Route path="users/:id" element={<UserDetailPage />} />
                <Route path="tags" element={<TagsPage />} />
                <Route path="channels" element={<ChannelsPage />} />
                <Route path="analytics" element={<AnalyticsPage />} />
                <Route path="growth" element={<GrowthPage />} />
                <Route path="campaigns" element={<CampaignsPage />} />
                <Route path="messages" element={<MessagesPage />} />
                <Route path="feedback" element={<FeedbackPage />} />
                <Route path="audit-logs" element={<AuditLogsPage />} />
                <Route path="support" element={<SupportPage />} />
                <Route path="risk" element={<RiskPage />} />
                <Route path="factory" element={<FactoryPage />} />
                <Route path="seasons" element={<SeasonsPage />} />
                <Route path="third-party-apps" element={<ThirdPartyAppsPage />} />
                <Route path="membership" element={<MembershipPage />} />
                <Route path="ads" element={<AdsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>
          </Routes>
        </AdminAuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
