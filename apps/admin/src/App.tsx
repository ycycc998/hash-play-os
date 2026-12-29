import { PointsPage, TasksPage } from '@admin/pages/PointsPage';
import * as React from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AdminLayout } from '@admin/components/AdminLayout';
import { ToastProvider } from '@admin/components/ui/toast';
import { AdminAuthProvider, useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { AdminFeatureFlagsProvider } from '@admin/contexts/AdminFeatureFlagsContext';
import { AdminAchievementsPage } from '@admin/pages/AchievementsPage';
import { AnalyticsPage } from '@admin/pages/AnalyticsPage';
import { AuditLogsPage } from '@admin/pages/AuditLogsPage';
import { ChannelsPage } from '@admin/pages/ChannelsPage';
import { AdminCosmeticsPage } from '@admin/pages/CosmeticsPage';
import { CampaignsPage } from '@admin/pages/CampaignsPage';
import { AdminRewardsPage } from '@admin/pages/RewardsPage';
import { DashboardPage } from '@admin/pages/DashboardPage';
import { FeedbackPage } from '@admin/pages/FeedbackPage';
import { MessagesPage } from '@admin/pages/MessagesPage';
import { FeaturesPage } from '@admin/pages/FeaturesPage';
import { GrowthPage } from '@admin/pages/GrowthPage';
import { LoginPage } from '@admin/pages/LoginPage';
import { NotFoundPage } from '@admin/pages/NotFoundPage';
import { TagsPage } from '@admin/pages/TagsPage';
import { UserDetailPage } from '@admin/pages/UserDetailPage';
import { UsersPage } from '@admin/pages/UsersPage';

import { GamesPage } from '@admin/pages/GamesPage';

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
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>
          </Routes>
        </AdminAuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
