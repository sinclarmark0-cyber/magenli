import { useState, useEffect, useRef } from 'react';
import { createRoute, Navigate, useSearch } from '@tanstack/react-router';
import {
  Container,
  Typography,
  Box,
  Paper,
  Button,
  CircularProgress,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Tabs,
  Tab,
  Fade,
  Chip,
} from '@mui/material';
import { Delete, Warning, Notifications, Shield, Settings, CheckCircle, Psychology, KeyboardArrowLeft, KeyboardArrowRight, Security, Refresh } from '@mui/icons-material';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useDebouncedCallback } from 'use-debounce';
import { rootRoute } from './__root';
import { MAX_HISTORY_MESSAGES_FOR_ANALYSIS } from '../constants/analysis-limits';
import { configApi, UpdateConfigDto, messagesApi, userApi, whatsappApi } from '../services/api';

const MIN_HISTORY_MESSAGES_UI = 50;

interface SettingsSearch {
  tab?: string;
}

function clampMaxHistoryMessagesForUi(value: number | undefined): number {
  const v = value ?? 300;
  return Math.min(Math.max(v, MIN_HISTORY_MESSAGES_UI), MAX_HISTORY_MESSAGES_FOR_ANALYSIS);
}
import { useAuthStore } from '../store/authStore';
import { useAccountStore } from '../store/accountStore';
import { socketService } from '../services/socket';
import {
  TabPanel,
  NotificationsTab,
  DetectionTab,
  SystemTab,
  ChatInsightsTab,
  BehavioralAlertsTab,
} from '../components/Settings';

export const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  validateSearch: (search: Record<string, unknown>): SettingsSearch => {
    return {
      tab: typeof search.tab === 'string' ? search.tab : undefined,
    };
  },
  component: SettingsPage,
});

function SettingsPage() {
  const { t } = useTranslation('settings');
  const { isAuthenticated } = useAuthStore();
  const { selectedAccountId } = useAccountStore();
  const queryClient = useQueryClient();
  const search = useSearch({ from: settingsRoute.id });
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [formData, setFormData] = useState<UpdateConfigDto>({});
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteSuccess, setDeleteSuccess] = useState(false);
  const [deleteAccountDialogOpen, setDeleteAccountDialogOpen] = useState(false);
  const [privacyModeEnableDialog, setPrivacyModeEnableDialog] = useState(false);
  const [privacyModeDisableDialog, setPrivacyModeDisableDialog] = useState(false);
  const [regenerateQrDialogOpen, setRegenerateQrDialogOpen] = useState(false);
  const [regenerateQrSuccess, setRegenerateQrSuccess] = useState(false);
  const [activeTab, setActiveTab] = useState(0);

  // Tab scroll state
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const tabsContainerRef = useRef<HTMLDivElement>(null);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tab scroll handlers
  const checkScrollability = (): void => {
    const container = tabsContainerRef.current;
    if (!container) return;

    const { scrollLeft, scrollWidth, clientWidth } = container;

    if (scrollWidth === 0 || clientWidth === 0) return;

    setCanScrollLeft(scrollLeft > 0);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 1);
  };

  const handleScroll = (): void => {
    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current);
    }
    scrollTimeoutRef.current = setTimeout(checkScrollability, 100);
  };

  const scrollTabs = (direction: 'left' | 'right'): void => {
    const container = tabsContainerRef.current;
    if (!container) return;

    const scrollAmount = container.clientWidth * 0.7;
    const newScrollLeft = direction === 'left'
      ? container.scrollLeft - scrollAmount
      : container.scrollLeft + scrollAmount;

    container.scrollTo({
      left: newScrollLeft,
      behavior: 'smooth'
    });
  };

  // Redirect before doing anything else if not authenticated
  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  const { data: config, isLoading, error, refetch } = useQuery({
    queryKey: ['config', selectedAccountId],
    queryFn: configApi.getConfig,
    enabled: !!selectedAccountId,
  });

  const isPrivacyMode = config?.privacyMode ?? false;
  const showChatInsightsTab = !isPrivacyMode;
  const showBehavioralAlertsTab = !isPrivacyMode;

  // Initialize active tab from URL search param when available
  useEffect(() => {
    if (!search.tab) return;

    let targetTab = 0;
    switch (search.tab) {
      case 'notifications':
        targetTab = 0;
        break;
      case 'detection':
        targetTab = 1;
        break;
      case 'chat-insights':
        targetTab = showChatInsightsTab ? 2 : 0;
        break;
      case 'behavioral-alerts':
        targetTab = showChatInsightsTab ? 3 : 2;
        break;
      case 'system':
        targetTab = showChatInsightsTab && showBehavioralAlertsTab
          ? 4
          : showChatInsightsTab || showBehavioralAlertsTab
            ? 3
            : 2;
        break;
      default:
        return;
    }
    setActiveTab(targetTab);
  }, [search.tab, showChatInsightsTab, showBehavioralAlertsTab]);

  useEffect(() => {
    const NOTIFICATIONS_TAB = 0;
    const CHAT_INSIGHTS_TAB = 2;

    if (isPrivacyMode && activeTab === CHAT_INSIGHTS_TAB) {
      setActiveTab(NOTIFICATIONS_TAB);
    }
  }, [isPrivacyMode, activeTab]);

  // Setup scroll listeners for tabs
  useEffect(() => {
    const container = tabsContainerRef.current;
    if (!container) return;

    container.addEventListener('scroll', handleScroll);

    const initialCheckTimeout = setTimeout(checkScrollability, 250);
    const resizeObserver = new ResizeObserver(checkScrollability);
    resizeObserver.observe(container);

    return () => {
      container.removeEventListener('scroll', handleScroll);
      resizeObserver.disconnect();
      clearTimeout(initialCheckTimeout);
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
    };
  }, [showChatInsightsTab]);

  useEffect(() => {
    setFormData({});
  }, [selectedAccountId]);

  // Initialize form data when config loads
  useEffect(() => {
    if (!config || Object.keys(formData).length > 0) {
      return;
    }

    const {
      id,
      createdAt,
      updatedAt,
      ...editableFields
    } = config;

    setFormData({
      ...editableFields,
      enablePushAlerts: true,
      maxHistoryMessages: clampMaxHistoryMessagesForUi(editableFields.maxHistoryMessages),
    });
  }, [config, formData]);

  const updateMutation = useMutation({
    mutationFn: configApi.updateConfig,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['config'] });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    },
  });

  // Debounced auto-save function
  const debouncedSave = useDebouncedCallback(
    (data: UpdateConfigDto) => {
      // Validate alert recipient minimum length before saving
      if (data.alertRecipient && data.alertRecipient.length < 3) {
        return;
      }
      updateMutation.mutate(data);
    },
    800 // 800ms debounce delay
  );

  const deleteMutation = useMutation({
    mutationFn: messagesApi.deleteAllMessages,
    onSuccess: () => {
      setDeleteDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ['messages'] });
      queryClient.invalidateQueries({ queryKey: ['statistics'] });
      // Insights and behavioral analysis are computed from messages, so clear them too
      queryClient.invalidateQueries({ queryKey: ['chatInsights'] });
      queryClient.invalidateQueries({ queryKey: ['behavioralAlerts'] });
      queryClient.invalidateQueries({ queryKey: ['behavioralAlertsSummary'] });
      queryClient.invalidateQueries({ queryKey: ['user-insights'] });
      queryClient.invalidateQueries({ queryKey: ['timelineData'] });
      queryClient.invalidateQueries({ queryKey: ['riskProgression'] });
      queryClient.invalidateQueries({ queryKey: ['topRiskContacts'] });
      queryClient.invalidateQueries({ queryKey: ['subscribed-channels'] });
      setDeleteSuccess(true);
      setTimeout(() => setDeleteSuccess(false), 5000);
    },
  });

  const deleteAccountMutation = useMutation({
    mutationFn: userApi.deleteUser,
    onSuccess: () => {
      // Clear all React Query caches
      queryClient.clear();

      // Close WebSocket connection
      socketService.disconnect();

      // Clear auth and account state from stores
      useAuthStore.getState().clearAuth();
      useAccountStore.getState().reset();

      // Clear specific localStorage items (not all localStorage)
      localStorage.removeItem('auth-storage');
      localStorage.removeItem('account-storage');

      setDeleteAccountDialogOpen(false);

      // Redirect to login after short delay
      setTimeout(() => {
        window.location.href = '/login';
      }, 1500);
    },
  });

  const regenerateQrMutation = useMutation({
    mutationFn: () => {
      if (!selectedAccountId) {
        throw new Error('No account selected');
      }
      return whatsappApi.regenerateQR(selectedAccountId);
    },
    onSuccess: () => {
      setRegenerateQrDialogOpen(false);
      setRegenerateQrSuccess(true);
      setTimeout(() => setRegenerateQrSuccess(false), 5000);
    },
  });

  if (isLoading) {
    return (
      <Container maxWidth="lg">
        <Box
          sx={{
            py: 4,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            minHeight: '50vh',
          }}
        >
          <CircularProgress />
        </Box>
      </Container>
    );
  }

  if (error) {
    return (
      <Container maxWidth="lg">
        <Box sx={{ py: 4 }}>
          <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => refetch()}>Retry</Button>}>
            {t('loadError')}
          </Alert>
        </Box>
      </Container>
    );
  }

  if (!config) {
    return null;
  }

  const handleFormChange = (
    updates: Partial<UpdateConfigDto>,
    options?: { save?: boolean },
  ): void => {
    const mergedUpdates = { ...updates };
    if (mergedUpdates.maxHistoryMessages !== undefined) {
      mergedUpdates.maxHistoryMessages = clampMaxHistoryMessagesForUi(mergedUpdates.maxHistoryMessages);
    }
    const updatedData = { ...formData, ...mergedUpdates };
    setFormData(updatedData);
    if (options?.save !== false) {
      debouncedSave(updatedData);
    }
  };

  const handlePrivacyModeToggle = (checked: boolean): void => {
    const dialogSetter = checked ? setPrivacyModeEnableDialog : setPrivacyModeDisableDialog;
    dialogSetter(true);
  };

  const handlePrivacyModeConfirm = (enabled: boolean): void => {
    const updatedData = { ...formData, privacyMode: enabled };
    setFormData(updatedData);

    if (enabled) {
      setPrivacyModeEnableDialog(false);
    } else {
      setPrivacyModeDisableDialog(false);
    }

    updateMutation.mutate(updatedData);
  };

  const handleDeleteAllMessages = (): void => {
    deleteMutation.mutate();
  };

  const handleDeleteAccount = (): void => {
    deleteAccountMutation.mutate();
  };

  const handleRegenerateQr = (): void => {
    regenerateQrMutation.mutate();
  };

  // Merge config defaults with form data for display (cap message history for UI + saves)
  const currentFormData: UpdateConfigDto = {
    ...config,
    ...formData,
    gmailAppPasswordSet: config.gmailAppPasswordSet,
    enablePushAlerts: true,
    maxHistoryMessages: clampMaxHistoryMessagesForUi(
      formData.maxHistoryMessages ?? config.maxHistoryMessages,
    ),
  };

  return (
    <Container maxWidth="md">
      <Box sx={{ py: 4 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1 }}>
          <Typography variant="h4" component="h1">
            {t('title')}
          </Typography>
            {saveSuccess && (
              <Chip
                icon={<CheckCircle />}
                label={t('saved')}
                color="success"
                size="small"
                sx={{
                  fontWeight: 600,
                }}
              />
            )}
            {updateMutation.isPending && (
              <Chip
                icon={<CircularProgress size={16} />}
                label={t('saving')}
                size="small"
                sx={{
                  fontWeight: 600,
                }}
              />
            )}
        </Box>
        <Typography
          variant="body1"
          sx={{
            color: "text.secondary",
            mb: 4
          }}>
          {t('subtitle')}
        </Typography>

        {updateMutation.isError && (
          <Fade in={true}>
            <Alert severity="error" sx={{ mb: 3 }}>
              {t('saveError')}
            </Alert>
          </Fade>
        )}

        <Paper sx={{ p: 0, overflow: 'hidden' }}>
          <Box>
            {/* Tabs Navigation with gradient underline */}
            <Box sx={{ borderBottom: 1, borderColor: 'divider', position: 'relative' }}>
              {/* Left fade gradient */}
              <Box
                sx={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: '40px',
                  background: 'linear-gradient(to right, rgba(255, 255, 255, 0.9), transparent)',
                  pointerEvents: 'none',
                  zIndex: 1,
                  display: { xs: 'block', sm: 'none' },
                }}
              />

              {/* Right fade gradient */}
              <Box
                sx={{
                  position: 'absolute',
                  right: 0,
                  top: 0,
                  bottom: 0,
                  width: '40px',
                  background: 'linear-gradient(to left, rgba(255, 255, 255, 0.9), transparent)',
                  pointerEvents: 'none',
                  zIndex: 1,
                  display: { xs: 'block', sm: 'none' },
                }}
              />

              {/* Left scroll arrow */}
              {canScrollLeft && (
                <Box
                  sx={{
                    position: 'absolute',
                    left: 4,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    zIndex: 2,
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    backgroundColor: 'background.paper',
                    border: '1px solid',
                    borderColor: 'divider',
                    display: { xs: 'flex', sm: 'none' },
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                  onClick={() => scrollTabs('left')}
                >
                  <KeyboardArrowLeft sx={{ color: 'primary.main', fontSize: 18 }} />
                </Box>
              )}

              {/* Right scroll arrow */}
              {canScrollRight && (
                <Box
                  sx={{
                    position: 'absolute',
                    right: 4,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    zIndex: 2,
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    backgroundColor: 'background.paper',
                    border: '1px solid',
                    borderColor: 'divider',
                    display: { xs: 'flex', sm: 'none' },
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                  onClick={() => scrollTabs('right')}
                >
                  <KeyboardArrowRight sx={{ color: 'primary.main', fontSize: 18 }} />
                </Box>
              )}

              {/* Scrollable tabs container */}
              <Box
                ref={tabsContainerRef}
                sx={{
                  overflowX: 'auto',
                  overflowY: 'hidden',
                  scrollbarWidth: 'none', // Firefox
                  '&::-webkit-scrollbar': {
                    display: 'none', // Chrome, Safari, Edge
                  },
                  px: { xs: 5, sm: 0 },
                }}
              >
                <Tabs
                  value={activeTab}
                  onChange={(_, newValue) => setActiveTab(newValue)}
                  variant="standard"
                  sx={{
                    minWidth: 'max-content',
                  }}
                  slotProps={{
                    indicator: {
                      sx: {
                        height: 3,
                        borderRadius: '3px 3px 0 0',
                        backgroundColor: 'primary.main',
                      },
                    }
                  }}
                >
                  <Tab icon={<Notifications />} label={t('tabs.notifications')} iconPosition="start" />
                  <Tab icon={<Shield />} label={t('tabs.detection')} iconPosition="start" />
                  {showChatInsightsTab && (
                    <Tab icon={<Psychology />} label={t('tabs.chatInsights')} iconPosition="start" />
                  )}
                  {showBehavioralAlertsTab && (
                    <Tab icon={<Security />} label={t('tabs.behavioralAlerts')} iconPosition="start" />
                  )}
                  <Tab icon={<Settings />} label={t('tabs.system')} iconPosition="start" />
                </Tabs>
              </Box>
            </Box>

            {/* Tab 0: Notifications */}
            <TabPanel value={activeTab} index={0}>
              <NotificationsTab
                formData={currentFormData}
                onFormChange={handleFormChange}
              />
            </TabPanel>

            {/* Tab 1: Detection */}
            <TabPanel value={activeTab} index={1}>
              <DetectionTab
                formData={currentFormData}
                onFormChange={handleFormChange}
                onPrivacyModeToggle={handlePrivacyModeToggle}
              />
            </TabPanel>

            {/* Tab 2: Chat Insights (only shown when not in privacy mode) */}
            {showChatInsightsTab && (
              <TabPanel value={activeTab} index={2}>
                <ChatInsightsTab formData={currentFormData} onFormChange={handleFormChange} />
              </TabPanel>
            )}

            {/* Tab 3: Behavioral Alerts (only shown when not in privacy mode) */}
            {showBehavioralAlertsTab && (
              <TabPanel value={activeTab} index={showChatInsightsTab ? 3 : 2}>
                <BehavioralAlertsTab formData={currentFormData} onFormChange={handleFormChange} />
              </TabPanel>
            )}

            {/* Tab 4 (or 3/2): System (index adjusts based on Chat Insights and Behavioral Alerts visibility) */}
            <TabPanel value={activeTab} index={showChatInsightsTab && showBehavioralAlertsTab ? 4 : showChatInsightsTab || showBehavioralAlertsTab ? 3 : 2}>
              <SystemTab
                formData={currentFormData}
                onFormChange={handleFormChange}
                isDeleting={deleteMutation.isPending}
                deleteSuccess={deleteSuccess}
                deleteError={deleteMutation.isError}
                onDeleteClick={() => setDeleteDialogOpen(true)}
                onDeleteAccountClick={() => setDeleteAccountDialogOpen(true)}
                isDeletingAccount={deleteAccountMutation.isPending}
                onRegenerateQrClick={() => setRegenerateQrDialogOpen(true)}
                isRegeneratingQr={regenerateQrMutation.isPending}
                regenerateQrSuccess={regenerateQrSuccess}
                regenerateQrError={regenerateQrMutation.isError}
              />
            </TabPanel>
          </Box>
        </Paper>

        {/* Delete Confirmation Dialog */}
        <Dialog open={deleteDialogOpen} onClose={() => setDeleteDialogOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle sx={{ display: 'flex', alignItems: 'center', color: '#d32f2f' }}>
            <Warning sx={{ mr: 1 }} />
            {t('dialogs.deleteMessages.title')}
          </DialogTitle>
          <DialogContent>
            <DialogContentText>{t('dialogs.deleteMessages.content')}</DialogContentText>
            <DialogContentText sx={{ mt: 2, fontWeight: 'bold', color: '#d32f2f' }}>
              {t('dialogs.deleteMessages.warning')}
            </DialogContentText>
            <DialogContentText sx={{ mt: 2 }}>
              {t('dialogs.deleteMessages.willDelete')}
              <ul style={{ marginTop: '8px', marginBottom: 0 }}>
                {(t('dialogs.deleteMessages.points', { returnObjects: true }) as string[]).map(
                  (point, index) => (
                    <li key={index}>{point}</li>
                  )
                )}
              </ul>
            </DialogContentText>
            <DialogContentText sx={{ mt: 2 }}>
              {t('dialogs.deleteMessages.settingsNotAffected')}
            </DialogContentText>
          </DialogContent>
          <DialogActions sx={{ p: 2 }}>
            <Button onClick={() => setDeleteDialogOpen(false)} disabled={deleteMutation.isPending}>
              {t('dialogs.cancel')}
            </Button>
            <Button
              onClick={handleDeleteAllMessages}
              color="error"
              variant="contained"
              disabled={deleteMutation.isPending}
              startIcon={deleteMutation.isPending ? <CircularProgress size={20} /> : <Delete />}
            >
              {deleteMutation.isPending ? t('advanced.deleting') : t('dialogs.deleteMessages.confirm')}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Regenerate QR Confirmation Dialog */}
        <Dialog open={regenerateQrDialogOpen} onClose={() => setRegenerateQrDialogOpen(false)} maxWidth="sm" fullWidth>
          <DialogTitle sx={{ display: 'flex', alignItems: 'center', color: 'primary.main' }}>
            <Refresh sx={{ mr: 1 }} />
            {t('dialogs.regenerateQR.title')}
          </DialogTitle>
          <DialogContent>
            <DialogContentText>{t('dialogs.regenerateQR.content')}</DialogContentText>
            <DialogContentText sx={{ mt: 2, fontWeight: 'bold', color: 'primary.main' }}>
              {t('dialogs.regenerateQR.warning')}
            </DialogContentText>
          </DialogContent>
          <DialogActions sx={{ p: 2 }}>
            <Button onClick={() => setRegenerateQrDialogOpen(false)} disabled={regenerateQrMutation.isPending}>
              {t('dialogs.cancel')}
            </Button>
            <Button
              onClick={handleRegenerateQr}
              color="primary"
              variant="contained"
              disabled={regenerateQrMutation.isPending}
              startIcon={regenerateQrMutation.isPending ? <CircularProgress size={20} /> : <Refresh />}
            >
              {regenerateQrMutation.isPending ? t('system.regeneratingQr') : t('dialogs.regenerateQR.confirm')}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Privacy Mode Enable Confirmation Dialog */}
        <Dialog
          open={privacyModeEnableDialog}
          onClose={() => setPrivacyModeEnableDialog(false)}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle sx={{ display: 'flex', alignItems: 'center', color: '#ed6c02' }}>
            <Warning sx={{ mr: 1 }} />
            {t('dialogs.enablePrivacyMode.title')}
          </DialogTitle>
          <DialogContent>
            <DialogContentText>{t('dialogs.enablePrivacyMode.content')}</DialogContentText>
            <DialogContentText component="div" sx={{ mt: 2 }}>
              <ul style={{ marginTop: 0, marginBottom: 0 }}>
                {(t('dialogs.enablePrivacyMode.points', { returnObjects: true }) as string[]).map(
                  (point, index) => (
                    <li key={index}>{point}</li>
                  )
                )}
              </ul>
            </DialogContentText>
            <DialogContentText sx={{ mt: 2, fontWeight: 'bold', color: '#ed6c02' }}>
              {t('dialogs.enablePrivacyMode.warning')}
            </DialogContentText>
          </DialogContent>
          <DialogActions sx={{ p: 2 }}>
            <Button onClick={() => setPrivacyModeEnableDialog(false)}>{t('dialogs.cancel')}</Button>
            <Button onClick={() => handlePrivacyModeConfirm(true)} color="warning" variant="contained">
              {t('dialogs.enablePrivacyMode.confirm')}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Privacy Mode Disable Confirmation Dialog */}
        <Dialog
          open={privacyModeDisableDialog}
          onClose={() => setPrivacyModeDisableDialog(false)}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>{t('dialogs.disablePrivacyMode.title')}</DialogTitle>
          <DialogContent>
            <DialogContentText>{t('dialogs.disablePrivacyMode.content')}</DialogContentText>
            <DialogContentText component="div" sx={{ mt: 2 }}>
              <ul style={{ marginTop: 0, marginBottom: 0 }}>
                {(t('dialogs.disablePrivacyMode.points', { returnObjects: true }) as string[]).map(
                  (point, index) => (
                    <li key={index}>{point}</li>
                  )
                )}
              </ul>
            </DialogContentText>
            <DialogContentText sx={{ mt: 2, fontWeight: 'bold', color: '#1976d2' }}>
              {t('dialogs.disablePrivacyMode.warning')}
            </DialogContentText>
          </DialogContent>
          <DialogActions sx={{ p: 2 }}>
            <Button onClick={() => setPrivacyModeDisableDialog(false)}>{t('dialogs.cancel')}</Button>
            <Button onClick={() => handlePrivacyModeConfirm(false)} color="primary" variant="contained">
              {t('dialogs.disablePrivacyMode.confirm')}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Delete Account Confirmation Dialog */}
        <Dialog
          open={deleteAccountDialogOpen}
          onClose={() => setDeleteAccountDialogOpen(false)}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle sx={{ display: 'flex', alignItems: 'center', color: '#d32f2f' }}>
            <Warning sx={{ mr: 1 }} />
            {t('advanced.deleteAccountTitle')}
          </DialogTitle>
          <DialogContent>
            <DialogContentText>
              {t('advanced.deleteAccountDescription')}
            </DialogContentText>
            <ul style={{ marginTop: '1rem' }}>
              <li>{t('dialogs.deleteAccount.userAccount')}</li>
              <li>{t('dialogs.deleteAccount.whatsappAccounts')}</li>
              <li>{t('dialogs.deleteAccount.messagesAndMedia')}</li>
              <li>{t('dialogs.deleteAccount.detectionHistory')}</li>
              <li>{t('dialogs.deleteAccount.appSettings')}</li>
            </ul>
            <DialogContentText sx={{ mt: 2, fontWeight: 'bold', color: '#d32f2f' }}>
              {t('dialogs.deleteAccount.warning')}
            </DialogContentText>
          </DialogContent>
          <DialogActions sx={{ p: 2 }}>
            <Button onClick={() => setDeleteAccountDialogOpen(false)} disabled={deleteAccountMutation.isPending}>
              {t('dialogs.cancel')}
            </Button>
            <Button
              onClick={handleDeleteAccount}
              color="error"
              variant="contained"
              disabled={deleteAccountMutation.isPending}
              startIcon={deleteAccountMutation.isPending ? <CircularProgress size={20} /> : <Delete />}
            >
              {deleteAccountMutation.isPending ? t('advanced.deletingAccount') : t('advanced.deleteAccountButton')}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Container>
  );
}
