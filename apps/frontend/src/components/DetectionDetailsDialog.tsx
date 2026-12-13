import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  Typography,
  Chip,
  Paper,
  Divider,
  Alert,
} from '@mui/material';
import { ThumbUpAlt, ThumbDownAlt } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Detection, detectionsApi } from '../services/api';
import { getCategoryColor } from '../utils/constants';
import { formatDisplayName } from '../utils/formatters';
import { ContactAvatar } from './ContactAvatar';
import { useAccountStore } from '../store/accountStore';

interface DetectionDetailsDialogProps {
  open: boolean;
  detection: Detection | null;
  onClose: () => void;
  onFeedbackSubmitted?: (detection: Detection) => void;
}

export function DetectionDetailsDialog({
  open,
  detection,
  onClose,
  onFeedbackSubmitted,
}: DetectionDetailsDialogProps) {
  const { t } = useTranslation('detections');
  const { selectedAccountId } = useAccountStore();
  const queryClient = useQueryClient();

  const feedbackMutation = useMutation({
    mutationFn: ({ id, feedback }: { id: string; feedback: 'CORRECT' | 'FALSE_POSITIVE' }) =>
      detectionsApi.updateFeedback(id, feedback),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['detections'] });
      onFeedbackSubmitted?.(data);
    },
  });

  const handleFeedback = (feedback: 'CORRECT' | 'FALSE_POSITIVE') => {
    if (!detection) return;
    feedbackMutation.mutate({ id: detection.id, feedback });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
    >
      <DialogTitle>
        {t('dialog.title')}
      </DialogTitle>
      <DialogContent>
        {detection && (
          <Box sx={{ pt: 2 }}>
            {/* Message Information */}
            <Typography variant="h6" gutterBottom>
              {t('dialog.messageInfo')}
            </Typography>
            <Box sx={{ mb: 3 }}>
              <Box sx={{ display: 'flex', mb: 1, alignItems: 'center', gap: 1 }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    minWidth: 120
                  }}>
                  {t('dialog.sender')}:
                </Typography>
                <ContactAvatar
                  name={detection.Message?.senderName || t('dialog.unknown')}
                  jid={detection.Message?.senderId}
                  accountId={selectedAccountId}
                  size="large"
                />
                <Typography variant="body2">
                  {formatDisplayName(
                    detection.Message?.senderName,
                    detection.Message?.senderId,
                    t('dialog.unknown')
                  )}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', mb: 1, alignItems: 'center', gap: 1 }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    minWidth: 120
                  }}>
                  {t('dialog.chat')}:
                </Typography>
                <ContactAvatar
                  name={detection.Message?.chatName || t('dialog.na')}
                  jid={detection.Message?.chatId}
                  accountId={selectedAccountId}
                  size="large"
                />
                <Typography variant="body2">
                  {formatDisplayName(
                    detection.Message?.chatName,
                    detection.Message?.chatId,
                    t('dialog.na')
                  )}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', mb: 1 }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    minWidth: 120
                  }}>
                  {t('dialog.messageType')}:
                </Typography>
                <Typography variant="body2">
                  {detection.Message?.type || t('dialog.na')}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', mb: 1 }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    minWidth: 120
                  }}>
                  {t('dialog.timestamp')}:
                </Typography>
                <Typography variant="body2">
                  {detection.Message?.timestamp
                    ? new Date(detection.Message.timestamp).toLocaleString()
                    : t('dialog.na')}
                </Typography>
              </Box>
              {detection.Message?.content && (
                <Box sx={{ mt: 2 }}>
                  <Typography variant="body2" gutterBottom sx={{
                    color: "text.secondary"
                  }}>
                    {t('dialog.messageContent')}:
                  </Typography>
                  <Paper variant="outlined" sx={{ p: 2, bgcolor: 'grey.50' }}>
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                      {detection.Message.content}
                    </Typography>
                  </Paper>
                </Box>
              )}
            </Box>

            <Divider sx={{ my: 2 }} />

            {/* Detection Information */}
            <Typography variant="h6" gutterBottom>
              {t('dialog.detectionInfo')}
            </Typography>
            <Box sx={{ mb: 3 }}>
              <Box sx={{ display: 'flex', mb: 1, alignItems: 'center' }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    minWidth: 120
                  }}>
                  {t('dialog.category')}:
                </Typography>
                <Chip
                  label={t(`categories.${detection.category}`) || detection.category}
                  color={getCategoryColor(detection.category)}
                  size="small"
                />
              </Box>
              <Box sx={{ display: 'flex', mb: 1, alignItems: 'center' }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    minWidth: 120
                  }}>
                  {t('dialog.confidence')}:
                </Typography>
                <Chip
                  label={`${detection.confidence}%`}
                  size="small"
                  variant="outlined"
                  color={
                    detection.confidence >= 80
                      ? 'error'
                      : detection.confidence >= 60
                      ? 'warning'
                      : 'default'
                  }
                />
              </Box>
              <Box sx={{ display: 'flex', mb: 1 }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    minWidth: 120
                  }}>
                  {t('dialog.detectedAt')}:
                </Typography>
                <Typography variant="body2">
                  {new Date(detection.createdAt).toLocaleString()}
                </Typography>
              </Box>
              <Box sx={{ mt: 2 }}>
                <Typography variant="body2" gutterBottom sx={{
                  color: "text.secondary"
                }}>
                  {t('dialog.reasoning')}:
                </Typography>
                <Paper variant="outlined" sx={{ p: 2, bgcolor: 'grey.50' }}>
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {detection.reasoning}
                  </Typography>
                </Paper>
              </Box>
            </Box>

            <Divider sx={{ my: 2 }} />

            {/* Status Information */}
            <Typography variant="h6" gutterBottom>
              {t('dialog.status')}
            </Typography>
            <Box>
              <Box sx={{ display: 'flex', mb: 1 }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: "text.secondary",
                    minWidth: 120
                  }}>
                  {t('dialog.forwarded')}:
                </Typography>
                <Chip
                  label={detection.isForwarded ? t('dialog.yes') : t('dialog.no')}
                  size="small"
                  color={detection.isForwarded ? 'success' : 'default'}
                  variant="outlined"
                />
              </Box>
              {detection.isForwarded && detection.forwardedAt && (
                <Box sx={{ display: 'flex', mb: 1 }}>
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.secondary",
                      minWidth: 120
                    }}>
                    {t('dialog.forwardedAt')}:
                  </Typography>
                  <Typography variant="body2">
                    {new Date(detection.forwardedAt).toLocaleString()}
                  </Typography>
                </Box>
              )}
              {detection.userFeedback && (
                <Box sx={{ display: 'flex', mb: 1 }}>
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.secondary",
                      minWidth: 120
                    }}>
                    {t('dialog.userFeedback')}:
                  </Typography>
                  <Chip
                    label={detection.userFeedback === 'CORRECT' ? t('dialog.feedbackCorrect') : t('dialog.feedbackIncorrect')}
                    size="small"
                    color={detection.userFeedback === 'CORRECT' ? 'success' : 'warning'}
                    variant="outlined"
                  />
                </Box>
              )}
            </Box>

            <Divider sx={{ my: 2 }} />

            {/* Parent Feedback */}
            <Typography variant="h6" gutterBottom>
              {t('dialog.feedbackQuestion')}
            </Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box sx={{ display: 'flex', gap: 1.5 }}>
                <Button
                  variant={detection.userFeedback === 'CORRECT' ? 'contained' : 'outlined'}
                  color="success"
                  startIcon={<ThumbUpAlt />}
                  onClick={() => handleFeedback('CORRECT')}
                  disabled={feedbackMutation.isPending}
                >
                  {t('dialog.feedbackCorrect')}
                </Button>
                <Button
                  variant={detection.userFeedback === 'FALSE_POSITIVE' ? 'contained' : 'outlined'}
                  color="warning"
                  startIcon={<ThumbDownAlt />}
                  onClick={() => handleFeedback('FALSE_POSITIVE')}
                  disabled={feedbackMutation.isPending}
                >
                  {t('dialog.feedbackIncorrect')}
                </Button>
              </Box>
              {feedbackMutation.isSuccess && (
                <Alert severity="success" sx={{ py: 0 }}>
                  {t('dialog.feedbackSubmitSuccess')}
                </Alert>
              )}
              {feedbackMutation.isError && (
                <Alert severity="error" sx={{ py: 0 }}>
                  {t('dialog.feedbackSubmitError')}
                </Alert>
              )}
            </Box>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('dialog.close')}</Button>
      </DialogActions>
    </Dialog>
  );
}
