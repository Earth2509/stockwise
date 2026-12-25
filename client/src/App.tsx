import { BrowserRouter, Route, Routes } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { GuestOnly, RequireAuth, RequireSection } from './auth/AuthRoutes'
import { AppLayout } from './layouts/AppLayout'
import { DashboardPage } from './pages/DashboardPage'
import { UserManagementPage } from './pages/UserManagementPage'
import { ChangePasswordPage } from './pages/ChangePasswordPage'
import { ForecastingPage } from './pages/ForecastingPage'
import { ProductsPage } from './pages/ProductsPage'
import { CategoriesPage } from './pages/CategoriesPage'
import { InventoryPage } from './pages/InventoryPage'
import { InventoryHistoryPage } from './pages/InventoryHistoryPage'
import { LoginPage } from './pages/LoginPage'
import { SalesPage } from './pages/SalesPage'
import { SaleDetailPage } from './pages/SaleDetailPage'
import { NotFoundPage } from './pages/NotFoundPage'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<GuestOnly />}>
            <Route path="/login" element={<LoginPage />} />
          </Route>
          <Route element={<RequireAuth />}>
            <Route element={<AppLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="/products" element={<ProductsPage />} />
              <Route path="/change-password" element={<ChangePasswordPage />} />
              <Route path="/inventory" element={<InventoryPage />} />
              <Route path="/inventory/:productId/movements" element={<InventoryHistoryPage />} />
              <Route path="/sales" element={<SalesPage />} />
              <Route path="/sales/:saleId" element={<SaleDetailPage />} />
              <Route element={<RequireSection path="/categories" />}>
                <Route path="/categories" element={<CategoriesPage />} />
              </Route>
              <Route element={<RequireSection path="/forecasting" />}>
                <Route path="/forecasting" element={<ForecastingPage />} />
              </Route>
              <Route element={<RequireSection path="/users" />}>
                <Route path="/users" element={<UserManagementPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
