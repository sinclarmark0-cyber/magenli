import { useState } from 'react';
import { createRoute, Navigate, Link } from '@tanstack/react-router';
import {
  Container,
  Typography,
  Box,
  Paper,
  Card,
  CardContent,
  Chip,
  Button,
  TextField,
  MenuItem,
  Alert,
  AlertTitle,
  CircularProgress,
  Pagination,
  Grid,
  Divider,
} from '@mui/material';
import { Lock, Person, Group, CalendarToday, TrendingUp } from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { rootRoute } from './__root';
import { detectionsApi, configApi } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { useAccountStore } from '../store/accountStore';
import { formatDisplayName } from '../utils/formatters';
import { ContactAvatar } from '../components/ContactAvatar';

export const privacyMonitorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy-monitor',
  component: PrivacyMonitorPage,
});

const HARM_CATEGORIES = [
  'All Categories',
  'THREATS_VIOLENCE',
  'HARASSMENT',
  'HATE_SPEECH',
  'SEXUAL_CONTENT',
  'SELF_HARM',
];

function PrivacyMonitorPage() {
  const { isAuthenticated } = useAuthStore();
  const { selectedAccountId } = useAccountStore();
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState('');
  const limit = 20;

  // Redirect if not authenticated
  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  // Check if privacy mode is enabled
  const { data: config } = useQuery({
    queryKey: ['config', selectedAccountId],
    queryFn: configApi.getConfig,
    enabled: !!selectedAccountId,
  });

  // Redirect to messages if privacy mode is OFF
  if (config && !config.privacyMode) {
    return <Navigate to="/messages" />;
  }

  const { data, isLoading, error } = useQuery({
    queryKey: ['detections', selectedAccountId, page, category],
    queryFn: () =>
      detectionsApi.getDetections(page, limit, category === 'All Categories' ? undefined : category),
    enabled: !!selectedAccountId,
  });

  if (isLoading || !config) {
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
          <Alert severity="error">
            Failed to load harmful content. Please try again later.
          </Alert>
        </Box>
      </Container>
    );
  }

  const detections = data?.data || [];
  const totalPages = data?.totalPages || 1;

  // Calculate mini statistics
  const totalHarmful = data?.total || 0;
  const highConfidenceCount = detections.filter((d) => d.confidence >= 80).length;
  const averageConfidence =
    detections.length > 0
      ? Math.round(detections.reduce((sum, d) => sum + d.confidence, 0) / detections.length)
      : 0;

  return (
    <Container maxWidth="lg">
      <Box sx={{ py: 4 }}>
        {/* Header */}
        <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
          <Lock sx={{ mr: 1, color: 'primary.main' }} />
          <Typography variant="h4" component="h1">
            Privacy Monitor
          </Typography>
        </Box>

        {/* Privacy Mode Info Banner */}
        <Alert severity="info" sx={{ mb: 3 }}>
          <AlertTitle>Privacy Mode Active</AlertTitle>
          Only messages with harmful content detections are shown. Non-harmful messages are
          automatically deleted after analysis.{' '}
          <Link to="/settings" style={{ color: 'inherit', fontWeight: 'bold' }}>
            Change settings
          </Link>
        </Alert>

        {/* Mini Statistics Dashboard */}
        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid
            size={{
              xs: 12,
              sm: 6,
              md: 3
            }}>
            <Paper sx={{ p: 2, textAlign: 'center' }}>
              <Typography variant="h4" sx={{
                color: "error.main"
              }}>
                {totalHarmful}
              </Typography>
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>
                Total Harmful
              </Typography>
            </Paper>
          </Grid>
          <Grid
            size={{
              xs: 12,
              sm: 6,
              md: 3
            }}>
            <Paper sx={{ p: 2, textAlign: 'center' }}>
              <Typography variant="h4" sx={{
                color: "warning.main"
              }}>
                {highConfidenceCount}
              </Typography>
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>
                High Confidence
              </Typography>
            </Paper>
          </Grid>
          <Grid
            size={{
              xs: 12,
              sm: 6,
              md: 3
            }}>
            <Paper sx={{ p: 2, textAlign: 'center' }}>
              <Typography variant="h4" sx={{
                color: "info.main"
              }}>
                {averageConfidence}%
              </Typography>
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>
                Avg Confidence
              </Typography>
            </Paper>
          </Grid>
          <Grid
            size={{
              xs: 12,
              sm: 6,
              md: 3
            }}>
            <Paper sx={{ p: 2, textAlign: 'center' }}>
              <Typography variant="h4" sx={{
                color: "success.main"
              }}>
                {detections.length}
              </Typography>
              <Typography variant="body2" sx={{
                color: "text.secondary"
              }}>
                This Page
              </Typography>
            </Paper>
          </Grid>
        </Grid>

        {/* Filters */}
        <Paper sx={{ p: 2, mb: 3 }}>
          <Grid container spacing={2}>
            <Grid
              size={{
                xs: 12,
                md: 6
              }}>
              <TextField
                select
                fullWidth
                label="Filter by Category"
                value={category || 'All Categories'}
                onChange={(e) => {
                  setCategory(e.target.value === 'All Categories' ? '' : e.target.value);
                  setPage(1);
                }}
              >
                {HARM_CATEGORIES.map((cat) => (
                  <MenuItem key={cat} value={cat}>
                    {cat.replace(/_/g, ' ')}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>
          </Grid>
        </Paper>

        {/* Harmful Content Cards */}
        {detections.length === 0 ? (
          <Paper sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="h6" sx={{
              color: "text.secondary"
            }}>
              No harmful content detected
            </Typography>
            <Typography
              variant="body2"
              sx={{
                color: "text.secondary",
                mt: 1
              }}>
              {category ? 'Try selecting a different category' : 'All messages appear safe'}
            </Typography>
          </Paper>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {detections.map((detection) => (
              <Card key={detection.id} elevation={2}>
                <CardContent>
                  {/* Header with Category and Confidence */}
                  <Box
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      mb: 2,
                    }}
                  >
                    <Chip
                      label={detection.category.replace(/_/g, ' ')}
                      color="error"
                      size="small"
                    />
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <TrendingUp fontSize="small" />
                      <Typography variant="body2" sx={{
                        fontWeight: "bold"
                      }}>
                        {detection.confidence}%
                      </Typography>
                    </Box>
                  </Box>

                  {/* Sender and Chat Info */}
                  <Box sx={{ display: 'flex', gap: 2, mb: 2, flexWrap: 'wrap' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      <ContactAvatar
                        name={detection.Message?.senderName || 'Unknown'}
                        jid={detection.Message?.senderId}
                        accountId={selectedAccountId}
                        size="medium"
                      />
                      <Typography variant="body2" sx={{
                        color: "text.secondary"
                      }}>
                        {formatDisplayName(
                          detection.Message?.senderName,
                          detection.Message?.senderId,
                          'Unknown'
                        )}
                      </Typography>
                    </Box>
                    {detection.Message?.chatId && (
                      <Typography variant="body2" sx={{
                        color: "text.secondary"
                      }}>
                        in {formatDisplayName(
                          detection.Message.chatName,
                          detection.Message.chatId,
                          'Chat'
                        )}
                      </Typography>
                    )}
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      <CalendarToday fontSize="small" />
                      <Typography variant="body2" sx={{
                        color: "text.secondary"
                      }}>
                        {new Date(detection.createdAt).toLocaleString()}
                      </Typography>
                    </Box>
                  </Box>

                  {/* Content Preview */}
                  {detection.Message?.content && (
                    <>
                      <Typography
                        variant="body2"
                        sx={{
                          color: "text.secondary",
                          mb: 1
                        }}>
                        Content:
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{
                          p: 1.5,
                          bgcolor: 'grey.100',
                          borderRadius: 1,
                          mb: 2,
                          fontStyle: 'italic',
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {detection.Message.content.substring(0, 200)}
                        {detection.Message.content.length > 200 && '...'}
                      </Typography>
                    </>
                  )}

                  <Divider sx={{ my: 2 }} />

                  {/* Detection Reasoning */}
                  <Typography
                    variant="body2"
                    sx={{
                      color: "text.secondary",
                      mb: 1
                    }}>
                    Detection Reasoning:
                  </Typography>
                  <Typography variant="body2">
                    {detection.reasoning}
                  </Typography>
                </CardContent>
              </Card>
            ))}
          </Box>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <Box sx={{ display: 'flex', justifyContent: 'center', mt: 4 }}>
            <Pagination
              count={totalPages}
              page={page}
              onChange={(_, value) => setPage(value)}
              color="primary"
            />
          </Box>
        )}
      </Box>
    </Container>
  );
}
