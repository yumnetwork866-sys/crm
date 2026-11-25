import { ALL_BUSINESS_PHONES, scopeThreadId } from '../shared/whatsappScope';
import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { ActiveTab, AppUser, Customer } from './types';
import { useAuth } from './contexts/AuthContext';
import { useCustomers } from './hooks/useCustomers';
import { useCentralMessages } from './hooks/useCentralMessages';
import { useOrders } from './hooks/useOrders';
import { useProducts } from './hooks/useProducts';
import { useCampaigns } from './hooks/useCampaigns';
import { useMarketingReports } from './hooks/useMarketingReports';
import { useBusinessPhones } from './features/messages/hooks/useBusinessPhones';

import { Header } from './components/Header';
import { NotificationToast } from './components/Common/NotificationToast';

import { CustomerDetailModal } from './components/CustomerManagement/CustomerDetailModal';
import { CustomerFormModal } from './components/CustomerManagement/CustomerFormModal';
import { AddOrderModal } from './components/CustomerManagement/AddOrderModal';
import { CustomerChatModal } from './components/CustomerManagement/CustomerChatModal';
import { LoginModal } from './components/Auth/LoginModal';
import { UserFormModal } from './components/UserManagement/UserFormModal';
import type { AutomationSection } from './components/Automation/AutomationHub';
import { Permission } from './lib/permissions';
import type { OrchestraSettings } from '../shared/aiOrchestraSettings';

// Lazy-loaded route components for Code Splitting
const CustomerList = React.lazy(() =>
  import('./components/CustomerManagement/CustomerList').then((m) => ({ default: m.CustomerList }))
);
const CommerceManagementView = React.lazy(() =>
  import('./components/CommerceManagement/CommerceManagementView').then((m) => ({ default: m.CommerceManagementView }))
);
const ProductManagementView = React.lazy(() =>
  import('./components/ProductManagement/ProductManagementView').then((m) => ({ default: m.ProductManagementView }))
);
const SegmentationView = React.lazy(() =>
  import('./components/CustomerSegmentation/SegmentationView').then((m) => ({ default: m.SegmentationView }))
);
const AutomationHub = React.lazy(() =>
  import('./components/Automation/AutomationHub').then((m) => ({ default: m.AutomationHub }))
);
const ReportsDashboard = React.lazy(() =>
  import('./components/Reports/ReportsDashboard').then((m) => ({ default: m.ReportsDashboard }))
);
const AiManagementView = React.lazy(() =>
  import('./components/Ai/AiManagementView').then((m) => ({ default: m.AiManagementView }))
);
const AiOrchestraWorkflowPage = React.lazy(() =>
  import('./components/Ai/AiOrchestraWorkflowPage').then((m) => ({ default: m.AiOrchestraWorkflowPage }))
);
const UserManagementView = React.lazy(() =>
  import('./components/UserManagement/UserManagementView').then((m) => ({ default: m.UserManagementView }))
);
const CentralizedMessageView = React.lazy(() =>
  import('./components/Messages/CentralizedMessageView').then((m) => ({ default: m.CentralizedMessageView }))
);
const MetaVerificationView = React.lazy(() =>
  import('./components/Meta/MetaVerificationView').then((m) => ({ default: m.MetaVerificationView }))
);
const PublicLandingView = React.lazy(() =>
  import('./components/Landing/PublicLandingView').then((m) => ({ default: m.PublicLandingView }))
);
const PrivacyPolicyView = React.lazy(() =>
  import('./components/Legal/PrivacyPolicyView').then((m) => ({ default: m.PrivacyPolicyView }))
);
const TermsOfServiceView = React.lazy(() =>
  import('./components/Legal/TermsOfServiceView').then((m) => ({ default: m.TermsOfServiceView }))
);
const DataDeletionView = React.lazy(() =>
  import('./components/Legal/DataDeletionView').then((m) => ({ default: m.DataDeletionView }))
);

const RouteLoading: React.FC = () => (
  <div className="flex-1 flex flex-col items-center justify-center min-h-100 py-12">
    <div className="w-10 h-10 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin mb-3" />
    <span className="text-xs font-semibold text-slate-500">Đang tải trang...</span>
  </div>
);

const getActiveTabFromPath = (pathname: string): ActiveTab => {
  const segment = pathname.replace(/^\//, '').split('/')[0];
  const validTabs: ActiveTab[] = [
    'crm',
    'orders',
    'products',
    'catalog',
    'segmentation',
    'automation',
    'ai',
    'reports',
    'users',
    'messages',
    'meta-verification',
  ];
  return validTabs.includes(segment as ActiveTab) ? (segment as ActiveTab) : 'crm';
};

const getAutomationSectionFromPath = (pathname: string): AutomationSection => {
  const section = pathname.split('/')[2];
  return section === 'broadcast' || section === 'templates' ? section : 'workflow';
};

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const activeTab = useMemo(() => getActiveTabFromPath(location.pathname), [location.pathname]);
  const isOrchestraEditor = /^\/ai\/orchestra\/[^/]+\/?$/.test(location.pathname);
  const [workflowDrafts, setWorkflowDrafts] = useState<Record<string, Record<string, OrchestraSettings>>>({});
  const routeSegment = location.pathname.replace(/^\//, '').split('/')[0];
  const shouldLoadCustomers = ['crm', 'orders', 'segmentation', 'automation', 'reports', 'messages'].includes(routeSegment);
  const shouldLoadProducts = ['crm', 'orders', 'catalog', 'products', 'automation', 'messages', 'meta-verification'].includes(routeSegment);
  const shouldLoadCampaigns = routeSegment === 'automation';
  const shouldLoadReports = routeSegment === 'reports';
  const shouldLoadFullMessages = routeSegment === 'crm' || routeSegment === 'messages';

  // Backward compatibility with previous hash routes
  useEffect(() => {
    const hash = window.location.hash;
    if (hash === '#privacy') void navigate('/privacy', { replace: true });
    else if (hash === '#terms') void navigate('/terms', { replace: true });
    else if (hash === '#data-deletion' || hash.startsWith('#data-deletion')) void navigate('/data-deletion', { replace: true });
    else if (hash === '#meta-verification') void navigate('/meta-verification', { replace: true });
  }, [navigate]);

  const {
    users,
    currentUser,
    isAuthLoading,
    hasPermission,
    saveUser: handleSaveUser,
    deleteUser: handleDeleteUser,
    toggleUserStatus: handleToggleUserStatus,
  } = useAuth();

  const { marketingReports, saveReports: setMarketingReports } = useMarketingReports(currentUser, shouldLoadReports);
  const {
    businessPhones,
    selectedPhoneId,
    selectBusinessPhone: handleSelectBusinessPhone,
    unreadMessagesCount,
  } = useBusinessPhones(Boolean(currentUser));

  const {
    customers,
    setCustomers,
    saveCustomer: handleSaveCustomer,
    importCustomers: handleImportCustomers,
    quickAssignCustomers: handleQuickAssignCustomers,
    deleteCustomer,
    updateStatus: handleUpdateStatus,
    addNote: handleAddNote,
    deleteNote: handleDeleteNote,
    runAutomationSimulation,
    buildFilterModel,
    isError: isCustomersError,
  } = useCustomers(currentUser, shouldLoadCustomers);
  const {
    products,
    addProduct: handleAddProduct,
    editProduct: handleEditProduct,
    deleteProduct: handleDeleteProduct,
    importProducts: handleImportProducts,
    isError: isProductsError,
  } = useProducts(currentUser, shouldLoadProducts);
  const {
    campaigns,
    whatsappTemplates,
    approvedTemplates,
    isTemplatesLoading,
    templatesError,
    refetchTemplates,
    createTemplate: handleCreateTemplate,
    isCreateTemplatePending,
    createTemplateError,
    resetCreateTemplateError,
    previewCampaign: handlePreviewCampaign,
    launchCampaign: handleLaunchCampaign,
    isError: isCampaignsError,
    isLaunchPending: isCampaignLaunchPending,
    launchError: campaignLaunchError,
    resetLaunchError: resetCampaignLaunchError,
  } = useCampaigns(currentUser, shouldLoadCampaigns);
  const {
    addOrder: handleAddOrder,
    createOrder: handleCreateOrderCentral,
    updateOrderStatus: handleUpdateOrderStatus,
    deleteOrder: handleDeleteOrder,
    importOrders: handleImportOrders,
    isError: isOrdersError,
  } = useOrders();
  const {
    conversations: centralConversations,
    threadMessages: activeThreadMessages,
    messages: centralMessages,
    toastNotification,
    setToastNotification,
    selectedCustomerId: selectedChatCustomerId,
    selectCustomerThread: handleSelectCustomerThread,
    sendMessage: handleSendCentralMessage,
    retryMessage: handleRetryCentralMessage,
    deleteThread: handleDeleteThread,
    deleteMessage: handleDeleteMessage,
    hasOlderMessages,
    isLoadingOlderMessages,
    isLoadingThreads,
    hasMoreThreads,
    isLoadingMoreThreads,
    isThreadsError,
    loadMoreThreads,
    retryThreads,
    loadOlderMessages,
    isError: isMessagesError,
  } = useCentralMessages({
    customers,
    setCustomers,
    currentUser,
    phoneNumberId: selectedPhoneId,
    loadMessages: shouldLoadFullMessages,
  });
  const customerFilterModel = useMemo(
    () => buildFilterModel(),
    [buildFilterModel]
  );
  const hasDataError = isCustomersError || isProductsError || isCampaignsError
    || isMessagesError || isOrdersError;

  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  const [orderCustomer, setOrderCustomer] = useState<Customer | null>(null);
  const [isOrderOpen, setIsOrderOpen] = useState(false);

  const [chatCustomer, setChatCustomer] = useState<Customer | null>(null);
  const [isChatOpen, setIsChatOpen] = useState(false);

  const [broadcastDefaultGroup, setBroadcastDefaultGroup] = useState<string>('Tất cả khách hàng');
  const automationSection = useMemo(
    () => getAutomationSectionFromPath(location.pathname),
    [location.pathname]
  );

  // Auth & User Management Modals
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [isUserFormOpen, setIsUserFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);

  useEffect(() => {
    if (!selectedCustomer) return;
    const latestCustomer = customers.find((customer) => customer.id === selectedCustomer.id);
    if (!latestCustomer) {
      setSelectedCustomer(null);
      setIsDetailOpen(false);
      return;
    }
    if (latestCustomer !== selectedCustomer) setSelectedCustomer(latestCustomer);
  }, [customers, selectedCustomer]);

  const handleDeleteCustomer = async (customerId: string) => {
    const wasDeleted = await deleteCustomer(customerId);
    if (wasDeleted && selectedCustomer?.id === customerId) setIsDetailOpen(false);
  };

  const handleSendCustomMessage = (
    customerId: string,
    messageText: string,
    phone?: string,
    name?: string
  ) => {
    void handleSendCentralMessage(customerId, messageText, 'WhatsApp', phone, name);
  };

  const handleRunAutomationSim = async () => {
    await runAutomationSimulation();
    alert('Đã kích hoạt mô phỏng chạy gửi tin nhắn Automation Ngày +3, +5, +7, +15 thành công cho tất cả khách hàng!');
  };

  const handleNavigateToBroadcastGroup = (groupName: string) => {
    setBroadcastDefaultGroup(groupName);
    void navigate('/automation/broadcast');
  };

  const canManageUsers = hasPermission(Permission.USERS_MANAGE);

  const handleTabChange = (tab: ActiveTab) => {
    if (tab === 'users' && !canManageUsers) {
      void navigate('/crm');
    } else {
      void navigate(tab === 'automation' ? '/automation/workflow' : tab === 'users' ? '/users/accounts' : `/${tab}`);
    }
  };

  return (
    <Suspense fallback={<RouteLoading />}>
      <Routes>
        {/* Public Legal & Review Routes (Accessible with or without login) */}
        <Route
          path="/privacy"
          element={<PrivacyPolicyView onBackToApp={() => { void navigate(currentUser ? '/crm' : '/'); }} />}
        />
        <Route
          path="/terms"
          element={<TermsOfServiceView onBackToApp={() => { void navigate(currentUser ? '/crm' : '/'); }} />}
        />
        <Route
          path="/data-deletion"
          element={<DataDeletionView onBackToApp={() => { void navigate(currentUser ? '/crm' : '/'); }} />}
        />
        {/* Public Landing & Login flow for unauthenticated users */}
        {isAuthLoading ? (
          <Route path="*" element={<RouteLoading />} />
        ) : !currentUser ? (
          <Route
            path="*"
            element={
              <>
                <PublicLandingView
                  onOpenLogin={() => setIsLoginOpen(true)}
                  onNavigateLegal={(page) => { void navigate(`/${page === 'deletion' ? 'data-deletion' : page}`); }}
                  onQuickDemoLogin={() => setIsLoginOpen(true)}
                />
                <LoginModal
                  isOpen={isLoginOpen}
                  isMandatory={false}
                  onClose={() => setIsLoginOpen(false)}
                />
              </>
            }
          />
        ) : (
          /* Authenticated CRM Layout & Routes */
          <Route
            element={
              <div
                className={`light-mode bg-slate-50 text-slate-900 flex flex-col font-sans transition-colors duration-200 ${
                  isOrchestraEditor ? 'h-dvh overflow-hidden' : activeTab === 'messages' ? 'h-screen overflow-hidden' : 'min-h-screen'
                }`}
              >
                {!isOrchestraEditor && (
                  <Header
                    onChangeTab={handleTabChange}
                    currentUser={currentUser}
                    unreadMessagesCount={unreadMessagesCount}
                    onOpenLoginModal={() => setIsLoginOpen(true)}
                  />
                )}

                {!isOrchestraEditor && hasDataError && (
                  <div
                    role="alert"
                    className="px-4 py-2 text-center text-xs font-bold bg-amber-50 text-amber-800 border-b border-amber-200"
                  >
                    Một số dữ liệu chưa đồng bộ được. Hệ thống đang hiển thị cache gần nhất và sẽ tự thử lại.
                  </div>
                )}

                <main
                  className={`flex-1 w-full ${
                    activeTab === 'messages' || isOrchestraEditor
                      ? 'p-0 flex flex-col min-h-0 overflow-hidden'
                      : 'max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6'
                  }`}
                >
                  <Suspense fallback={<RouteLoading />}>
                    <Outlet />
                  </Suspense>
                </main>


                {/* Modals */}
                <CustomerDetailModal
                  isOpen={isDetailOpen}
                  onClose={() => setIsDetailOpen(false)}
                  customer={selectedCustomer}
                  products={products}
                  onOpenAddOrder={(cust) => {
                    setIsDetailOpen(false);
                    setOrderCustomer(cust);
                    setIsOrderOpen(true);
                  }}

                  onEditCustomer={(cust) => {
                    setIsDetailOpen(false);
                    setEditingCustomer(cust);
                    setIsFormOpen(true);
                  }}
                  onAddNote={handleAddNote}
                  onDeleteNote={handleDeleteNote}
                  onUpdateStatus={handleUpdateStatus}
                />

                <CustomerFormModal
                  isOpen={isFormOpen}
                  onClose={() => setIsFormOpen(false)}
                  onSave={handleSaveCustomer}
                  initialData={editingCustomer}
                  products={products}
                />

                <AddOrderModal
                  isOpen={isOrderOpen}
                  onClose={() => setIsOrderOpen(false)}
                  customer={orderCustomer}
                  products={products}
                  onAddOrder={handleAddOrder}
                />

                <CustomerChatModal
                  isOpen={isChatOpen}
                  onClose={() => setIsChatOpen(false)}
                  customer={chatCustomer}
                  currentUser={currentUser}
                  centralMessages={centralMessages}
                  onSendMessage={handleSendCustomMessage}
                />

                <LoginModal
                  isOpen={isLoginOpen}
                  onClose={() => setIsLoginOpen(false)}
                />

                <UserFormModal
                  isOpen={isUserFormOpen}
                  onClose={() => setIsUserFormOpen(false)}
                  onSave={handleSaveUser}
                  initialUser={editingUser}
                />

                {activeTab !== 'messages' && (
                  <NotificationToast
                    toast={toastNotification}
                    customers={customers}
                    onClose={() => setToastNotification(null)}
                    onOpenMessage={(msg) => {
                      void navigate('/messages');
                      handleSelectCustomerThread(
                        selectedPhoneId === ALL_BUSINESS_PHONES && msg.businessPhoneNumberId
                          ? scopeThreadId(msg.businessPhoneNumberId, msg.customerId) : msg.customerId,
                        msg.customerPhone,
                      );
                    }}
                  />
                )}
              </div>
            }
          >
            <Route path="/" element={<Navigate to="/crm" replace />} />
            <Route
              path="/crm"
              element={
                <CustomerList
                  customers={customers}
                  centralMessages={centralMessages}
                  businessPhones={businessPhones}
                  currentUser={currentUser}
                  filterModel={customerFilterModel}
                  onSelectCustomer={(cust) => {
                    setSelectedCustomer(cust);
                    setIsDetailOpen(true);
                  }}
                  onEditCustomer={(cust) => {
                    setEditingCustomer(cust);
                    setIsFormOpen(true);
                  }}
                  onDeleteCustomer={handleDeleteCustomer}
                  onOpenAddModal={() => {
                    setEditingCustomer(null);
                    setIsFormOpen(true);
                  }}
                  onOpenAddOrder={(cust) => {
                    setOrderCustomer(cust);
                    setIsOrderOpen(true);
                  }}
                  onOpenChat={(cust) => {
                    setChatCustomer(cust);
                    setIsChatOpen(true);
                    handleSelectCustomerThread(cust.id, cust.phone);
                  }}
                  onUpdateStatus={handleUpdateStatus}
                  onUpdateOwner={(customerId, owner) => {
                    void handleSaveCustomer({ id: customerId, owner });
                  }}
                  onQuickAssignCustomers={handleQuickAssignCustomers}
                  onImportCustomers={handleImportCustomers}
                />
              }
            />
            <Route
              path="/orders"
              element={
                <CommerceManagementView
                  customers={customers}
                  products={products}
                  onCreateOrder={handleCreateOrderCentral}
                  onUpdateOrderStatus={handleUpdateOrderStatus}
                  onDeleteOrder={handleDeleteOrder}
                  onImportOrders={handleImportOrders}
                  onAddProduct={handleAddProduct}
                  onEditProduct={handleEditProduct}
                  onDeleteProduct={handleDeleteProduct}
                  onImportProducts={handleImportProducts}
                />
              }
            />
            <Route
              path="/catalog"
              element={
                <ProductManagementView
                  products={products}
                  onAddProduct={handleAddProduct}
                  onEditProduct={handleEditProduct}
                  onDeleteProduct={handleDeleteProduct}
                  onImportProducts={handleImportProducts}
                />
              }
            />
            <Route path="/products" element={<Navigate to="/orders?tab=products" replace />} />
            <Route
              path="/segmentation"
              element={
                <SegmentationView
                  customers={customers}
                  onSelectCustomer={(cust) => {
                    setSelectedCustomer(cust);
                    setIsDetailOpen(true);
                  }}
                  onNavigateToBroadcast={handleNavigateToBroadcastGroup}
                />
              }
            />
            <Route path="/automation" element={<Navigate to="/automation/workflow" replace />} />
            <Route
              path="/automation/*"
              element={
                <AutomationHub
                  activeSection={automationSection}
                  onChangeSection={(section) => { void navigate(`/automation/${section}`); }}
                  customers={customers}
                  products={products}
                  campaigns={campaigns}
                  templates={whatsappTemplates}
                  approvedTemplates={approvedTemplates}
                  isTemplatesLoading={isTemplatesLoading}
                  templatesError={templatesError}
                  onRefetchTemplates={() => void refetchTemplates()}
                  defaultTargetGroup={broadcastDefaultGroup}
                  onRunSimulation={handleRunAutomationSim}
                  onSelectCustomer={(cust) => {
                    setSelectedCustomer(cust);
                    setIsDetailOpen(true);
                  }}
                  onPreviewCampaign={handlePreviewCampaign}
                  onLaunchCampaign={handleLaunchCampaign}
                  isLaunchPending={isCampaignLaunchPending}
                  launchError={campaignLaunchError}
                  onResetLaunchError={resetCampaignLaunchError}
                  onCreateTemplate={handleCreateTemplate}
                  isCreateTemplatePending={isCreateTemplatePending}
                  createTemplateError={createTemplateError}
                  onResetCreateTemplateError={resetCreateTemplateError}
                />
              }
            />
            <Route
              path="/reports"
              element={
                <ReportsDashboard customers={customers} />
              }
            />
            <Route
              path="/ai"
              element={
                hasPermission(Permission.AI_VIEW) ? (
                  <AiManagementView />
                ) : (
                  <Navigate to="/crm" replace />
                )
              }
            />
            <Route
              path="/ai/orchestra/:workflowId"
              element={
                hasPermission(Permission.AI_VIEW) ? (
                  <AiOrchestraWorkflowPage
                    canManage={hasPermission(Permission.AI_MANAGE)}
                    drafts={workflowDrafts[currentUser.id] ?? {}}
                    onDraftChange={(id, draft) => {
                      setWorkflowDrafts((previous) => {
                        const next = { ...previous[currentUser.id] };
                        if (draft) next[id] = draft;
                        else delete next[id];
                        return { ...previous, [currentUser.id]: next };
                      });
                    }}
                  />
                ) : (
                  <Navigate to="/crm" replace />
                )
              }
            />
            <Route
              path="/users"
              element={
                canManageUsers ? (
                  <Navigate to="/users/accounts" replace />
                ) : (
                  <Navigate to="/crm" replace />
                )
              }
            />
            <Route path="/users/ai" element={<Navigate to="/ai" replace />} />
            <Route
              path="/users/*"
              element={
                canManageUsers ? (
                  <UserManagementView
                    users={users}
                    currentUser={currentUser}
                    onAddUser={() => {
                      setEditingUser(null);
                      setIsUserFormOpen(true);
                    }}
                    onEditUser={(u) => {
                      setEditingUser(u);
                      setIsUserFormOpen(true);
                    }}
                    onDeleteUser={handleDeleteUser}
                    onToggleUserStatus={handleToggleUserStatus}
                  />
                ) : (
                  <Navigate to="/crm" replace />
                )
              }
            />
            <Route
              path="/messages"
              element={
                <CentralizedMessageView
                  messages={activeThreadMessages}
                  conversations={centralConversations}
                  customers={customers}
                  currentUser={currentUser}
                  businessPhones={businessPhones}
                  selectedPhoneId={selectedPhoneId}
                  onSelectBusinessPhone={handleSelectBusinessPhone}
                  selectedCustomerId={selectedChatCustomerId}
                  onSelectCustomerThread={handleSelectCustomerThread}
                  onSendMessage={handleSendCentralMessage}
                  onRetryMessage={handleRetryCentralMessage}
                  onOpenAddOrder={(cust) => {
                    setOrderCustomer(cust);
                    setIsOrderOpen(true);
                  }}
                  onSelectCustomerDetail={(cust) => {
                    setSelectedCustomer(cust);
                    setIsDetailOpen(true);
                  }}
                  onAddNote={handleAddNote}
                  onDeleteNote={handleDeleteNote}
                  onDeleteThread={handleDeleteThread}
                  onDeleteMessage={handleDeleteMessage}
                  hasOlderMessages={hasOlderMessages}
                  isLoadingOlderMessages={isLoadingOlderMessages}
                  isLoadingThreads={isLoadingThreads}
                  hasMoreThreads={hasMoreThreads}
                  isLoadingMoreThreads={isLoadingMoreThreads}
                  isThreadsError={isThreadsError}
                  onLoadMoreThreads={loadMoreThreads}
                  onRetryThreads={retryThreads}
                  onLoadOlderMessages={loadOlderMessages}
                />
              }
            />
            <Route
              path="/meta-verification"
              element={
                hasPermission(Permission.ADMINISTRATOR) ? (
                  <MetaVerificationView
                    products={products}
                    onAddProduct={handleAddProduct}
                    onEditProduct={handleEditProduct}
                    onDeleteProduct={handleDeleteProduct}
                    onImportProducts={handleImportProducts}
                    onNavigateLegal={(page) => { void navigate(`/${page === 'deletion' ? 'data-deletion' : page}`); }}
                  />
                ) : (
                  <Navigate to="/crm" replace />
                )
              }
            />
            <Route path="*" element={<Navigate to="/crm" replace />} />
          </Route>
        )}
      </Routes>
    </Suspense>
  );
}
