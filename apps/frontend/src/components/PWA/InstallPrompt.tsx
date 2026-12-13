import { useState } from 'react';
import {
  Box,
  Paper,
  Typography,
  Button,
  IconButton,
  Collapse,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
} from '@mui/material';
import {
  GetApp as InstallIcon,
  Close as CloseIcon,
  PhoneIphone as IOSIcon,
  Android as AndroidIcon,
  CheckCircle as CheckIcon,
} from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { designTokens } from '../../theme';

interface InstallPromptProps {
  /** Show as a full banner (default) or compact badge */
  variant?: 'banner' | 'badge';
  /** Where to show the prompt */
  position?: 'top' | 'bottom';
  /** Callback when user dismisses the prompt */
  onDismiss?: () => void;
}

export function InstallPrompt({
  variant = 'banner',
  position = 'bottom',
  onDismiss,
}: InstallPromptProps) {
  const { t } = useTranslation('pwa');
  const [dismissed, setDismissed] = useState(false);
  const [showIOSInstructions, setShowIOSInstructions] = useState(false);

  const {
    isInstalled,
    installPromptAvailable,
    isIOS,
    isAndroid,
    canShowNativePrompt,
    promptInstall,
    getIOSInstructions,
  } = usePWAInstall();

  // Don't show if already installed or dismissed
  if (isInstalled || dismissed) {
    return null;
  }

  // Only show if install is available (native prompt or iOS instructions)
  if (!canShowNativePrompt && !isIOS) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    onDismiss?.();
    // Remember dismissal for this session
    sessionStorage.setItem('pwa-install-dismissed', 'true');
  };

  const handleInstall = async () => {
    if (canShowNativePrompt) {
      const result = await promptInstall();
      if (result.outcome === 'accepted') {
        setDismissed(true);
      }
    } else if (isIOS) {
      setShowIOSInstructions(!showIOSInstructions);
    }
  };

  const iosInstructions = getIOSInstructions();

  if (variant === 'badge') {
    return (
      <AnimatePresence>
        <motion.div
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0, opacity: 0 }}
          style={{
            position: 'fixed',
            [position]: 20,
            right: 20,
            zIndex: 1200,
          }}
        >
          <Button
            variant="contained"
            startIcon={<InstallIcon />}
            onClick={handleInstall}
            sx={{
              background: designTokens.colors.primary.gradient,
              borderRadius: '24px',
              px: 2,
              boxShadow: 3,
            }}
          >
            {t('install', { defaultValue: 'Install App' })}
          </Button>
        </motion.div>
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ y: position === 'bottom' ? 100 : -100, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: position === 'bottom' ? 100 : -100, opacity: 0 }}
        style={{
          position: 'fixed',
          [position]: 0,
          left: 0,
          right: 0,
          zIndex: 1200,
        }}
      >
        <Paper
          elevation={8}
          sx={{
            m: 2,
            borderRadius: `${designTokens.borderRadius.medium}px`,
            overflow: 'hidden',
          }}
        >
          <Box
            sx={{
              background: designTokens.colors.primary.gradient,
              color: 'white',
              p: 2,
              display: 'flex',
              alignItems: 'center',
              gap: 2,
            }}
          >
            <Box
              sx={{
                width: 48,
                height: 48,
                borderRadius: '12px',
                bgcolor: 'rgba(255,255,255,0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {isIOS ? <IOSIcon /> : isAndroid ? <AndroidIcon /> : <InstallIcon />}
            </Box>

            <Box sx={{ flex: 1 }}>
              <Typography variant="subtitle1" sx={{
                fontWeight: 600
              }}>
                {t('installTitle', { defaultValue: 'Install Magenli' })}
              </Typography>
              <Typography variant="body2" sx={{ opacity: 0.9 }}>
                {t('installDescription', {
                  defaultValue: 'Get instant alerts even when the app is closed',
                })}
              </Typography>
            </Box>

            <IconButton
              size="small"
              onClick={handleDismiss}
              sx={{ color: 'white', opacity: 0.7, '&:hover': { opacity: 1 } }}
            >
              <CloseIcon />
            </IconButton>
          </Box>

          <Box sx={{ p: 2 }}>
            <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
              <Button
                variant="contained"
                startIcon={<InstallIcon />}
                onClick={handleInstall}
                sx={{
                  flex: 1,
                  background: designTokens.colors.primary.gradient,
                }}
              >
                {isIOS
                  ? t('showInstructions', { defaultValue: 'How to Install' })
                  : t('install', { defaultValue: 'Install Now' })}
              </Button>
              <Button variant="outlined" onClick={handleDismiss} sx={{ minWidth: 80 }}>
                {t('later', { defaultValue: 'Later' })}
              </Button>
            </Box>

            {/* iOS Installation Instructions */}
            <Collapse in={showIOSInstructions && isIOS}>
              <Box
                sx={{
                  mt: 2,
                  p: 2,
                  bgcolor: 'grey.50',
                  borderRadius: 1,
                }}
              >
                <Typography variant="subtitle2" gutterBottom>
                  {t('iosInstructionsTitle', {
                    defaultValue: 'Add to Home Screen:',
                  })}
                </Typography>
                <List dense disablePadding>
                  {iosInstructions.map((instruction, index) => (
                    <ListItem key={index} disableGutters sx={{ py: 0.5 }}>
                      <ListItemIcon sx={{ minWidth: 32 }}>
                        <CheckIcon color="primary" fontSize="small" />
                      </ListItemIcon>
                      <ListItemText
                        primary={instruction}
                        slotProps={{
                          primary: { variant: 'body2' }
                        }}
                      />
                    </ListItem>
                  ))}
                </List>
              </Box>
            </Collapse>
          </Box>
        </Paper>
      </motion.div>
    </AnimatePresence>
  );
}
