import {
  AppBar as MuiAppBar,
  Toolbar,
  Typography,
  Button,
  Box,
  IconButton,
  Menu,
  MenuItem,
  Drawer,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Divider,
  useTheme,
  useMediaQuery,
  Chip,
  Tooltip,
} from '@mui/material';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../../store/authStore';
import { useAccountStore } from '../../store/accountStore';
import { useLanguageStore, type Language } from '../../store/languageStore';
import { queryClient } from '../../App';
import { AccountSelector } from './AccountSelector';
import { Logo } from './Logo';
import { NotificationBell } from '../Notifications/NotificationBell';
import {
  AccountCircle,
  Menu as MenuIcon,
  Dashboard as DashboardIcon,
  Message as MessageIcon,
  Warning as WarningIcon,
  Analytics as AnalyticsIcon,
  PhoneAndroid as WhatsAppIcon,
  Settings as SettingsIcon,
  Logout as LogoutIcon,
  Lock as LockIcon,
  Language as LanguageIcon,
  Psychology as PsychologyIcon,
  Security as SecurityIcon,
} from '@mui/icons-material';
import { useState, useEffect } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { configApi, authApi, userApi } from '../../services/api';
import { motion, AnimatePresence } from 'framer-motion';
import { designTokens } from '../../theme';

export function AppBar() {
  const { t } = useTranslation('navigation');
  const { user, clearAuth } = useAuthStore();
  const { accounts, selectedAccountId } = useAccountStore();
  const { language, setLanguage } = useLanguageStore();
  const navigate = useNavigate();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [languageAnchorEl, setLanguageAnchorEl] = useState<null | HTMLElement>(null);
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);
  const routerState = useRouterState();
  const currentPath = routerState.location.pathname;

  // Mutation to persist language preference to the user's account
  const updateUserLanguageMutation = useMutation({
    mutationFn: (lang: string) => userApi.updateLanguage(lang),
    onSuccess: (updated) => {
      // Sync the ['auth', 'me'] cache and auth store so App.tsx's language-sync
      // effect doesn't revert the switch with a stale value
      queryClient.setQueryData(['auth', 'me'], (old: any) => ({ ...old, ...updated }));
      const currentUser = useAuthStore.getState().user;
      if (currentUser) {
        useAuthStore.getState().setUser({ ...currentUser, language: updated.language });
      }
    },
    onError: (error: any) => {
      console.warn('Failed to persist language to user account:', error?.message || error);
    },
  });

  // Mutation to persist language preference to per-account backend config
  const updateLanguageMutation = useMutation({
    mutationFn: (lang: string) => configApi.updateConfig({ language: lang }),
    onError: (error: any) => {
      console.warn('Failed to persist language to backend:', error?.message || error);
    },
  });

  // Sync language preference to backend on mount (for existing users)
  useEffect(() => {
    if (selectedAccountId) {
      updateLanguageMutation.mutate(language);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccountId]);

  // Language menu handlers
  const handleLanguageMenuOpen = (event: React.MouseEvent<HTMLElement>) => {
    setLanguageAnchorEl(event.currentTarget);
  };

  const handleLanguageMenuClose = () => {
    setLanguageAnchorEl(null);
  };

  const handleLanguageChange = (newLanguage: Language) => {
    setLanguage(newLanguage);
    // Persist language to the user's account so it survives logins/sessions
    if (user) {
      updateUserLanguageMutation.mutate(newLanguage);
    }
    // Keep per-account config in sync if an account is selected
    if (selectedAccountId) {
      updateLanguageMutation.mutate(newLanguage);
    }
    handleLanguageMenuClose();
  };

  // Check if user has any accounts
  const hasAccounts = accounts.length > 0;

  // Fetch config to check privacy mode (only if account selected)
  const { data: config } = useQuery({
    queryKey: ['config', selectedAccountId],
    queryFn: configApi.getConfig,
    staleTime: 60000, // Cache for 1 minute
    enabled: hasAccounts && !!selectedAccountId,
  });

  const isPrivacyMode = config?.privacyMode ?? false;

  // Logout mutation
  const logoutMutation = useMutation({
    mutationFn: authApi.logout,
    onSuccess: () => {
      // Clear authentication state
      clearAuth();

      // Clear all React Query cache to remove previous user's data
      queryClient.clear();

      handleClose();
      navigate({ to: '/login' });
    },
  });

  const handleMenu = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleClose = () => {
    setAnchorEl(null);
  };

  const handleSignOut = () => {
    logoutMutation.mutate();
  };

  const toggleDrawer = (open: boolean) => () => {
    setDrawerOpen(open);
  };

  const handleNavClick = (to: string) => () => {
    setDrawerOpen(false);
    navigate({ to });
  };

  if (!user) {
    return null;
  }

  // Dynamic navigation items based on privacy mode
  const navItems = [
    { to: '/', label: t('dashboard'), icon: <DashboardIcon /> },
    // Show Privacy Monitor in privacy mode, otherwise show Messages, Detections, and Chat Insights
    ...(isPrivacyMode
      ? [{ to: '/privacy-monitor', label: t('privacyMonitor'), icon: <LockIcon /> }]
        : [
            { to: '/messages', label: t('messages'), icon: <MessageIcon /> },
            { to: '/detections', label: t('detections'), icon: <WarningIcon /> },
            { to: '/chat-insights', label: t('chatInsights'), icon: <PsychologyIcon /> },
            { to: '/behavioral-alerts', label: t('behavioralAlerts'), icon: <SecurityIcon /> },
          ]),
    { to: '/analytics', label: t('analytics'), icon: <AnalyticsIcon /> },
    { to: '/whatsapp-setup', label: t('whatsapp'), icon: <WhatsAppIcon /> },
    { to: '/settings', label: t('settings'), icon: <SettingsIcon /> },
  ];

  return (
    <>
      <MuiAppBar
        position="sticky"
        sx={{
          bgcolor: 'background.paper',
          color: 'text.primary',
        }}
      >
        <Toolbar>
          {isMobile && (
            <IconButton
              aria-label="open menu"
              edge="start"
              onClick={toggleDrawer(true)}
              sx={{
                mr: 2,
                color: 'text.primary',
              }}
            >
              <MenuIcon />
            </IconButton>
          )}

          {/* Logo Component */}
          <Logo
            variant={isMobile ? 'short' : 'full'}
            sx={{
              flexGrow: isMobile ? 1 : 0,
              mr: isMobile ? 0 : 4,
            }}
          />

          {!isMobile && hasAccounts && (
            <Box sx={{ flexGrow: 1, display: 'flex', gap: 0.5 }}>
              {navItems.map((item) => {
                const isActive = currentPath === item.to;
                return (
                  <Box
                    key={item.to}
                    sx={{ position: 'relative' }}
                    onMouseEnter={() => setHoveredItem(item.to)}
                    onMouseLeave={() => setHoveredItem(null)}
                  >
                    <Button
                      color="inherit"
                      component={Link}
                      to={item.to}
                      sx={{
                        color: isActive ? designTokens.colors.primary.main : 'text.primary',
                        fontWeight: isActive ? 600 : 500,
                        px: 2,
                        py: 1,
                        transition: `color ${designTokens.transitions.quick} ease-out`,
                        '&:hover': {
                          color: designTokens.colors.primary.main,
                          backgroundColor: 'transparent',
                        },
                      }}
                    >
                      {item.label}
                    </Button>

                    {/* Animated gradient underline */}
                    <AnimatePresence>
                      {(isActive || hoveredItem === item.to) && (
                        <motion.div
                          initial={{ scaleX: 0, opacity: 0 }}
                          animate={{ scaleX: 1, opacity: 1 }}
                          exit={{ scaleX: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          style={{
                            position: 'absolute',
                            bottom: 0,
                            left: 0,
                            right: 0,
                            height: '3px',
                            background: isActive
                              ? designTokens.colors.primary.gradient
                              : `linear-gradient(90deg, transparent, ${designTokens.colors.primary.light}, transparent)`,
                            borderRadius: '2px 2px 0 0',
                            transformOrigin: 'center',
                          }}
                        />
                      )}
                    </AnimatePresence>
                  </Box>
                );
              })}
            </Box>
          )}

          {!isMobile && !hasAccounts && <Box sx={{ flexGrow: 1 }} />}

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {!isMobile && (
              <>
                <AccountSelector />
                <Typography variant="body2" sx={{ mr: 1, fontWeight: 500 }}>
                  {user.username}
                </Typography>
              </>
            )}
            {/* Notification Bell */}
            {hasAccounts && <NotificationBell />}
            {isPrivacyMode && (
              <Chip
                icon={<LockIcon />}
                label={t('privacyMode')}
                size="small"
                color="primary"
                variant="filled"
                sx={{
                  background: designTokens.colors.primary.gradient,
                  color: 'white',
                  fontWeight: 600,
                  '& .MuiChip-icon': {
                    color: 'white',
                  },
                }}
              />
            )}
            {/* Language Dropdown */}
            <Tooltip title={t('changeLanguage')}>
              <IconButton
                onClick={handleLanguageMenuOpen}
                sx={{
                  color: 'text.primary',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.5,
                }}
              >
                <LanguageIcon fontSize="small" />
                <Typography variant="caption" sx={{ fontWeight: 600, fontSize: '0.75rem' }}>
                  {language.toUpperCase()}
                </Typography>
              </IconButton>
            </Tooltip>
            <Menu
              id="language-menu"
              anchorEl={languageAnchorEl}
              anchorOrigin={{
                vertical: 'top',
                horizontal: 'right',
              }}
              keepMounted
              transformOrigin={{
                vertical: 'top',
                horizontal: 'right',
              }}
              open={Boolean(languageAnchorEl)}
              onClose={handleLanguageMenuClose}
              slotProps={{
                paper: {
                  sx: {
                    mt: 1,
                    borderRadius: `${designTokens.borderRadius.small}px`,
                    minWidth: 160,
                  },
                },
              }}
            >
              <MenuItem
                selected={language === 'en'}
                onClick={() => handleLanguageChange('en')}
              >
                <ListItemIcon>
                  <Typography
                    variant="body2"
                    sx={{
                      fontWeight: language === 'en' ? 600 : 400,
                      minWidth: 24,
                      textAlign: 'center',
                    }}
                  >
                    {language === 'en' ? '✓' : ''}
                  </Typography>
                </ListItemIcon>
                <Typography
                  variant="body2"
                  sx={{ fontWeight: language === 'en' ? 600 : 400 }}
                >
                  English
                </Typography>
              </MenuItem>
              <MenuItem
                selected={language === 'he'}
                onClick={() => handleLanguageChange('he')}
              >
                <ListItemIcon>
                  <Typography
                    variant="body2"
                    sx={{
                      fontWeight: language === 'he' ? 600 : 400,
                      minWidth: 24,
                      textAlign: 'center',
                    }}
                  >
                    {language === 'he' ? '✓' : ''}
                  </Typography>
                </ListItemIcon>
                <Typography
                  variant="body2"
                  sx={{ fontWeight: language === 'he' ? 600 : 400 }}
                >
                  עברית (Hebrew)
                </Typography>
              </MenuItem>
              <MenuItem
                selected={language === 'ru'}
                onClick={() => handleLanguageChange('ru')}
              >
                <ListItemIcon>
                  <Typography
                    variant="body2"
                    sx={{
                      fontWeight: language === 'ru' ? 600 : 400,
                      minWidth: 24,
                      textAlign: 'center',
                    }}
                  >
                    {language === 'ru' ? '✓' : ''}
                  </Typography>
                </ListItemIcon>
                <Typography
                  variant="body2"
                  sx={{ fontWeight: language === 'ru' ? 600 : 400 }}
                >
                  Русский
                </Typography>
              </MenuItem>
            </Menu>
            <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
              <IconButton
                size="large"
                aria-label="account menu"
                aria-controls="menu-appbar"
                aria-haspopup="true"
                onClick={handleMenu}
                sx={{
                  color: 'text.primary',
                }}
              >
                <AccountCircle />
              </IconButton>
            </motion.div>
            <Menu
              id="menu-appbar"
              anchorEl={anchorEl}
              anchorOrigin={{
                vertical: 'top',
                horizontal: 'right',
              }}
              keepMounted
              transformOrigin={{
                vertical: 'top',
                horizontal: 'right',
              }}
              open={Boolean(anchorEl)}
              onClose={handleClose}
              slotProps={{
                paper: {
                  sx: {
                    mt: 1,
                    borderRadius: `${designTokens.borderRadius.small}px`,
                  },
                },
              }}
            >
              {isMobile && (
                <MenuItem disabled>
                  <Typography variant="body2" sx={{
                    color: "text.secondary"
                  }}>
                    {user.username}
                  </Typography>
                </MenuItem>
              )}
              {isMobile && <Divider />}
              <MenuItem onClick={handleSignOut}>
                <ListItemIcon>
                  <LogoutIcon fontSize="small" />
                </ListItemIcon>
                {t('signOut')}
              </MenuItem>
            </Menu>
          </Box>
        </Toolbar>
      </MuiAppBar>

      {/* Mobile Navigation Drawer with animations */}
      <AnimatePresence>
        {drawerOpen && (
          <Drawer
            anchor={theme.direction === 'rtl' ? 'right' : 'left'}
            open={drawerOpen}
            onClose={toggleDrawer(false)}
            slotProps={{
              backdrop: {
                sx: {
                  backgroundColor: 'rgba(0, 0, 0, 0.5)',
                },
              },
            }}
          >
            <motion.div
              initial={{ x: theme.direction === 'rtl' ? 250 : -250 }}
              animate={{ x: 0 }}
              exit={{ x: theme.direction === 'rtl' ? 250 : -250 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            >
              <Box sx={{ width: 250 }} role="presentation">
                <Box
                  sx={{
                    p: 2,
                    background: designTokens.colors.primary.gradient,
                    color: 'white',
                  }}
                >
                  <Box sx={{ mb: 1 }}>
                    <Logo
                      variant="short"
                      sx={{
                        '& .MuiTypography-root': {
                          color: 'white !important',
                          WebkitTextFillColor: 'white !important',
                        },
                      }}
                    />
                  </Box>
                  <Typography variant="body2" sx={{ opacity: 0.9, mb: 1 }}>
                    {user.username}
                  </Typography>
                  <AccountSelector />
                </Box>
                <Divider />
                {hasAccounts ? (
                  <List>
                    {navItems.map((item, index) => (
                      <motion.div
                        key={item.to}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.05 }}
                      >
                        <ListItem disablePadding>
                          <ListItemButton
                            onClick={handleNavClick(item.to)}
                            selected={currentPath === item.to}
                            sx={{
                              '&.Mui-selected': {
                                background: `${designTokens.colors.primary.main}14`,
                              },
                            }}
                          >
                            <ListItemIcon
                              sx={{
                                color:
                                  currentPath === item.to
                                    ? designTokens.colors.primary.main
                                    : 'inherit',
                              }}
                            >
                              {item.icon}
                            </ListItemIcon>
                            <ListItemText
                              primary={item.label}
                              slotProps={{
                                primary: {
                                  sx: { fontWeight: currentPath === item.to ? 600 : 400 },
                                }
                              }}
                            />
                          </ListItemButton>
                        </ListItem>
                      </motion.div>
                    ))}
                  </List>
                ) : (
                  <Box sx={{ p: 2 }}>
                    <Typography variant="body2" align="center" sx={{
                      color: "text.secondary"
                    }}>
                      {t('createAccountToStart')}
                    </Typography>
                  </Box>
                )}
              </Box>
            </motion.div>
          </Drawer>
        )}
      </AnimatePresence>
    </>
  );
}
