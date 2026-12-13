import { createRoute, Navigate } from '@tanstack/react-router';
import { Container, Typography, Box, Paper, CircularProgress, Alert, Button, Stepper, Step, StepLabel, LinearProgress } from '@mui/material';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle, Phone, QrCode2 } from '@mui/icons-material';
import confetti from 'canvas-confetti';
import { useTranslation } from 'react-i18next';
import { rootRoute } from './__root';
import { api, whatsappApi, WhatsAppStatus } from '../services/api';
import { useState, useEffect, useRef } from 'react';
import { useAuthStore } from '../store/authStore';
import { useAccountStore } from '../store/accountStore';
import { designTokens } from '../theme';
import { GradientButton } from '../components/ui/GradientButton';

export const whatsappSetupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/whatsapp-setup',
  component: WhatsAppSetupPage,
});

// QR Countdown Timer Component
interface QRCountdownProps {
  duration?: number; // seconds
  onExpire?: () => void;
  expiresLabel: string;
}

function QRCountdown({ duration = 60, onExpire, expiresLabel }: QRCountdownProps) {
  const [timeLeft, setTimeLeft] = useState(duration);
  const [progress, setProgress] = useState(100);

  useEffect(() => {
    setTimeLeft(duration);
    setProgress(100);

    const interval = setInterval(() => {
      setTimeLeft((prev) => {
        const newTime = prev - 1;
        const newProgress = (newTime / duration) * 100;
        setProgress(newProgress);

        if (newTime <= 0) {
          clearInterval(interval);
          onExpire?.();
          return 0;
        }
        return newTime;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [duration, onExpire]);

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const isExpiringSoon = timeLeft <= 10;

  return (
    <Box sx={{ mt: 2 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
        <Typography variant="body2" sx={{
          color: "text.secondary"
        }}>
          {expiresLabel}
        </Typography>
        <Typography
          variant="body2"
          sx={{
            fontWeight: 600,
            color: isExpiringSoon ? 'error.main' : 'text.primary',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {minutes}:{seconds.toString().padStart(2, '0')}
        </Typography>
      </Box>
      <LinearProgress
        variant="determinate"
        value={progress}
        sx={{
          height: 6,
          borderRadius: 3,
          backgroundColor: 'rgba(0, 0, 0, 0.05)',
          '& .MuiLinearProgress-bar': {
            borderRadius: 3,
            background: isExpiringSoon
              ? designTokens.colors.error.main
              : designTokens.colors.primary.gradient,
            transition: 'background 0.3s ease',
          },
        }}
      />
    </Box>
  );
}

function WhatsAppSetupPage() {
  const { t } = useTranslation('whatsapp');
  const { isAuthenticated } = useAuthStore();
  const { selectedAccountId } = useAccountStore();
  const [status, setStatus] = useState<WhatsAppStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectSuccess, setDisconnectSuccess] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const hasShownConfetti = useRef(false);

  // Trigger confetti when connection is successful
  const triggerConfetti = () => {
    const duration = 3000;
    const animationEnd = Date.now() + duration;
    const defaults = { startVelocity: 30, spread: 360, ticks: 60, zIndex: 9999 };

    const randomInRange = (min: number, max: number) => Math.random() * (max - min) + min;

    const interval = setInterval(() => {
      const timeLeft = animationEnd - Date.now();

      if (timeLeft <= 0) {
        return clearInterval(interval);
      }

      const particleCount = 50 * (timeLeft / duration);

      confetti({
        ...defaults,
        particleCount,
        origin: { x: randomInRange(0.1, 0.3), y: Math.random() - 0.2 },
        colors: ['#10B981', '#34D399', '#84CC16', '#22C55E', '#14B8A6'],
      });
      confetti({
        ...defaults,
        particleCount,
        origin: { x: randomInRange(0.7, 0.9), y: Math.random() - 0.2 },
        colors: ['#10B981', '#34D399', '#84CC16', '#22C55E', '#14B8A6'],
      });
    }, 250);
  };

  // Fetch QR code with authentication
  const fetchQrCode = async () => {
    if (!selectedAccountId) return;

    try {
      const blob = await whatsappApi.getQR(selectedAccountId);

      // Validate blob before creating object URL
      if (!blob || !(blob instanceof Blob)) {
        throw new Error('Invalid QR code data: expected Blob');
      }

      // QR codes should be PNG images
      if (!blob.type.startsWith('image/')) {
        throw new Error(`Invalid QR code MIME type: expected image/, got ${blob.type}`);
      }

      const objectUrl = URL.createObjectURL(blob);
      setQrCodeUrl(objectUrl);
    } catch (err: any) {
      console.error('Failed to fetch QR code:', err);
      // Don't set error here, let the status check handle it
    }
  };

  useEffect(() => {
    if (!isAuthenticated() || !selectedAccountId) return;

    const checkStatus = async () => {
      try {
        const response = await whatsappApi.getStatus(selectedAccountId);

        // Trigger confetti on first connection
        if (response.ready && !hasShownConfetti.current) {
          hasShownConfetti.current = true;
          triggerConfetti();
        }

        setStatus(response);

        // Auto-initialize client if it doesn't exist yet
        if (!response.clientExists && !initializing) {
          setInitializing(true);
          try {
            await whatsappApi.initialize(selectedAccountId);
            setError(null);
          } catch (err: any) {
            console.error('Auto-initialize failed:', err);
            setError('Failed to initialize WhatsApp client. Please try refreshing the page.');
          } finally {
            setInitializing(false);
          }
        }

        if (response.hasQrCode) {
          // Fetch QR code with authentication
          await fetchQrCode();
        } else if (response.ready) {
          // Clean up old QR code URL if exists
          if (qrCodeUrl) {
            URL.revokeObjectURL(qrCodeUrl);
          }
          setQrCodeUrl(null);
        }
      } catch (err: any) {
        let errorMessage = 'Failed to check WhatsApp status';

        if (err.code === 'ERR_NETWORK' || err.message?.includes('Network Error')) {
          errorMessage = 'Cannot connect to backend server. Please ensure the backend is running on port 3000.';
        } else if (err.response) {
          // Server responded with error status
          errorMessage = err.response.data?.message || `Server error: ${err.response.status}`;
        } else if (err.message) {
          errorMessage = err.message;
        }

        setError(errorMessage);
        console.error('WhatsApp status check error:', err);
      } finally {
        setLoading(false);
      }
    };

    checkStatus();
    // Poll every 5 seconds to check for QR code updates
    const interval = setInterval(checkStatus, 5000);

    return () => {
      clearInterval(interval);
      // Clean up object URL on unmount
      if (qrCodeUrl) {
        URL.revokeObjectURL(qrCodeUrl);
      }
    };
  }, [isAuthenticated, selectedAccountId, initializing]);

  const handleRefresh = async () => {
    setLoading(true);
    await fetchQrCode();
    setTimeout(() => setLoading(false), 500);
  };

  const handleDisconnect = async () => {
    if (!selectedAccountId) return;

    if (!confirm(t('connection.disconnectConfirm'))) {
      return;
    }

    setDisconnecting(true);
    setError(null);
    setDisconnectSuccess(null);

    try {
      const result = await whatsappApi.disconnect(selectedAccountId);
      setDisconnectSuccess(result.message);
      setStatus({ ready: false, hasQrCode: false, clientExists: false });
      setQrCodeUrl(null);
      hasShownConfetti.current = false; // Reset confetti flag for next connection

      // Refresh status after a short delay to get the new QR code
      setTimeout(() => {
        setLoading(true);
      }, 2000);
    } catch (err: any) {
      let errorMessage = 'Failed to disconnect from WhatsApp';
      if (err.response?.data?.message) {
        errorMessage = err.response.data.message;
      } else if (err.message) {
        errorMessage = err.message;
      }
      setError(errorMessage);
      console.error('Disconnect error:', err);
    } finally {
      setDisconnecting(false);
    }
  };

  // Determine current step
  const getCurrentStep = () => {
    if (status?.ready) return 2;
    if (status?.hasQrCode) return 1;
    return 0;
  };

  const steps = [
    { label: t('stepper.initialize'), icon: <Phone /> },
    { label: t('stepper.scanQr'), icon: <QrCode2 /> },
    { label: t('stepper.connected'), icon: <CheckCircle /> },
  ];

  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  if (loading && !status) {
    return (
      <Container maxWidth="md">
        <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '50vh' }}>
          <CircularProgress size={48} sx={{ color: designTokens.colors.primary.main }} />
        </Box>
      </Container>
    );
  }

  const currentStep = getCurrentStep();

  return (
    <Container maxWidth="md">
      <Box sx={{ py: 4 }}>
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
        >
          <Typography variant="h4" component="h1" gutterBottom>
            {t('title')}
          </Typography>
          <Typography
            variant="body1"
            sx={{
              color: "text.secondary",
              mb: 4
            }}>
            {t('subtitle')}
          </Typography>
        </motion.div>

        {/* Step Indicator */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
        >
          <Paper sx={{ p: 3, mb: 3 }}>
            <Stepper activeStep={currentStep} alternativeLabel>
              {steps.map((step, index) => (
                <Step key={step.label} completed={index < currentStep}>
                  <StepLabel
                    slots={{
                      stepIcon: () => (
                        <Box
                          sx={{
                            width: 48,
                            height: 48,
                            borderRadius: '50%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background:
                              index < currentStep
                                ? designTokens.colors.success.gradient
                                : index === currentStep
                                ? designTokens.colors.primary.gradient
                                : 'rgba(0, 0, 0, 0.08)',
                            color: index <= currentStep ? '#fff' : 'rgba(0, 0, 0, 0.38)',
                            transition: 'all 0.3s ease',
                          }}
                        >
                          {step.icon}
                        </Box>
                      )
                    }}
                  >
                    <Typography
                      variant="body2"
                      sx={{
                        mt: 1,
                        fontWeight: index === currentStep ? 600 : 400,
                        color: index === currentStep ? 'text.primary' : 'text.secondary',
                      }}
                    >
                      {step.label}
                    </Typography>
                  </StepLabel>
                </Step>
              ))}
            </Stepper>
          </Paper>
        </motion.div>

        {/* Alerts */}
        <AnimatePresence mode="wait">
          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3 }}
            >
              <Alert severity="error" sx={{ mb: 3 }}>
                {error}
                <Box sx={{ mt: 1, fontSize: '0.875rem' }}>
                  {t('errors.backendHint')}
                </Box>
              </Alert>
            </motion.div>
          )}

          {disconnectSuccess && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.3 }}
            >
              <Alert severity="success" sx={{ mb: 3 }} onClose={() => setDisconnectSuccess(null)}>
                {disconnectSuccess}
              </Alert>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Content based on status */}
        <AnimatePresence mode="wait">
          {status?.ready ? (
            <motion.div
              key="connected"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.4 }}
            >
              <Paper
                sx={{
                  p: 4,
                  textAlign: 'center',
                  position: 'relative',
                  overflow: 'hidden',
                  '&::before': {
                    content: '""',
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: '4px',
                    background: designTokens.colors.success.gradient,
                  },
                }}
              >
                <Box
                  sx={{
                    width: 80,
                    height: 80,
                    margin: '0 auto 20px',
                    borderRadius: '50%',
                    background: designTokens.colors.success.gradient,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 8px 24px rgba(16, 185, 129, 0.3)',
                  }}
                >
                  <CheckCircle sx={{ fontSize: 48, color: '#fff' }} />
                </Box>

                <Typography variant="h5" gutterBottom sx={{ fontWeight: 600 }}>
                  {t('connection.title')}
                </Typography>
                <Typography
                  variant="body1"
                  sx={{
                    color: "text.secondary",
                    mb: 4,
                    maxWidth: 400,
                    margin: '0 auto 32px'
                  }}>
                  {t('connection.description')}
                </Typography>

                <GradientButton
                  variant="secondary"
                  onClick={handleDisconnect}
                  loading={disconnecting}
                  sx={{ minWidth: 200 }}
                >
                  {disconnecting ? t('connection.disconnecting') : t('connection.disconnect')}
                </GradientButton>
              </Paper>
            </motion.div>
          ) : status?.hasQrCode ? (
            <motion.div
              key="qr-code"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.4 }}
            >
              <Paper sx={{ p: 4 }}>
                <Typography variant="h6" gutterBottom sx={{
                  textAlign: "center"
                }}>
                  {t('qrCode.title')}
                </Typography>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    mb: 3,
                    textAlign: 'center'
                  }}>
                  {t('qrCode.description')}
                </Typography>

                {/* QR Code with animated gradient border */}
                <Box
                  sx={{
                    display: 'flex',
                    justifyContent: 'center',
                    mb: 2,
                  }}
                >
                  <Box
                    sx={{
                      position: 'relative',
                      padding: '8px',
                      borderRadius: 3,
                      background: '#fff',
                      boxShadow: designTokens.shadows.level2,
                      '@keyframes rotate': {
                        '0%': { transform: 'rotate(0deg)' },
                        '100%': { transform: 'rotate(360deg)' },
                      },
                      '&::before': {
                        content: '""',
                        position: 'absolute',
                        top: '-4px',
                        left: '-4px',
                        right: '-4px',
                        bottom: '-4px',
                        background: designTokens.colors.primary.gradient,
                        borderRadius: 3,
                        zIndex: -1,
                        animation: 'rotate 3s linear infinite',
                        backgroundSize: '200% 200%',
                      },
                      '&::after': {
                        content: '""',
                        position: 'absolute',
                        top: '2px',
                        left: '2px',
                        right: '2px',
                        bottom: '2px',
                        background: '#fff',
                        borderRadius: 2,
                        zIndex: -1,
                      },
                    }}
                  >
                    {qrCodeUrl ? (
                      <img
                        src={qrCodeUrl}
                        alt="WhatsApp QR Code"
                        style={{
                          maxWidth: '280px',
                          height: 'auto',
                          display: 'block',
                          borderRadius: '12px',
                        }}
                        onError={() => {
                          setError('Failed to load QR code. Please refresh.');
                        }}
                      />
                    ) : (
                      <Box
                        sx={{
                          width: 280,
                          height: 280,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <CircularProgress size={48} />
                      </Box>
                    )}
                  </Box>
                </Box>

                {/* Countdown Timer */}
                {qrCodeUrl && <QRCountdown duration={60} onExpire={handleRefresh} expiresLabel={t('qrCode.expiresIn')} />}

                {/* Refresh Button */}
                <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
                  <GradientButton variant="primary" onClick={handleRefresh} sx={{ minWidth: 180 }}>
                    {t('qrCode.refresh')}
                  </GradientButton>
                </Box>

                <Alert severity="info" sx={{ mt: 3 }}>
                  <Typography variant="body2">
                    <strong>Tip:</strong> {t('qrCode.tip')}
                  </Typography>
                </Alert>
              </Paper>
            </motion.div>
          ) : (
            <motion.div
              key="initializing"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.4 }}
            >
              <Paper sx={{ p: 4, textAlign: 'center' }}>
                <CircularProgress size={64} sx={{ mb: 3 }} />
                <Typography variant="h6" gutterBottom>
                  {t('initializing.title')}
                </Typography>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    mb: 3
                  }}>
                  {t('initializing.description')}
                </Typography>
                <GradientButton variant="primary" onClick={() => window.location.reload()} sx={{ minWidth: 160 }}>
                  {t('initializing.refresh')}
                </GradientButton>
              </Paper>
            </motion.div>
          )}
        </AnimatePresence>
      </Box>
    </Container>
  );
}

