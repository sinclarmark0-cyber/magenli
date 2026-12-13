import { useState, useEffect } from 'react';
import { createRoute, Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import {
  Box,
  Container,
  Typography,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TablePagination,
  Chip,
  CircularProgress,
  Alert,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Tooltip,
  SelectChangeEvent,
  ListSubheader,
} from '@mui/material';
import { DeleteOutlineOutlined } from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { rootRoute } from '../__root';
import { detectionsApi, Detection, configApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { useAccountStore } from '../../store/accountStore';
import { DetectionDetailsDialog } from '../../components/DetectionDetailsDialog';
import { ContactAvatar } from '../../components/ContactAvatar';
import { formatDisplayName } from '../../utils/formatters';
import { CATEGORY_KEYS, getCategoryColor } from '../../utils/constants';

interface DetectionSearch {
  id?: string;
}

export const detectionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/detections',
  validateSearch: (search: Record<string, unknown>): DetectionSearch => {
    return {
      id: typeof search.id === 'string' ? search.id : undefined,
    };
  },
  component: DetectionsPage,
});

function DetectionsPage() {
  const { t } = useTranslation('detections');
  const { isAuthenticated } = useAuthStore();
  const { selectedAccountId } = useAccountStore();
  const navigate = useNavigate();
  const search = useSearch({ from: detectionsRoute.id });
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [category, setCategory] = useState<string>('');
  const [chatId, setChatId] = useState<string>('');
  const [selectedDetection, setSelectedDetection] = useState<Detection | null>(null);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);

  // Redirect before doing anything else if not authenticated
  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  // Check privacy mode and redirect if enabled
  const { data: config } = useQuery({
    queryKey: ['config', selectedAccountId],
    queryFn: configApi.getConfig,
    enabled: !!selectedAccountId,
  });

  if (config?.privacyMode) {
    return <Navigate to="/privacy-monitor" />;
  }

  const { data: detectionChats } = useQuery({
    queryKey: ['detectionChats', selectedAccountId],
    queryFn: detectionsApi.getDetectionChats,
    enabled: !!selectedAccountId,
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['detections', selectedAccountId, page + 1, rowsPerPage, category, chatId],
    queryFn: () => detectionsApi.getDetections(page + 1, rowsPerPage, category || undefined, chatId || undefined),
    placeholderData: (previousData) => previousData,
    enabled: !!selectedAccountId,
  });

  // Clear the chat filter if the selected chat no longer has any detections
  // (e.g. its last detection was deleted), so it doesn't stay active invisibly
  useEffect(() => {
    if (!chatId || !detectionChats) return;
    const allChats = [
      ...detectionChats.personalChats,
      ...detectionChats.groupChats,
    ];
    if (!allChats.some(c => c.chatId === chatId)) {
      setChatId('');
      setPage(0);
    }
  }, [detectionChats, chatId]);

  // Auto-open detection dialog when ID is present in URL (from push notification click)
  useEffect(() => {
    if (!search.id || !selectedAccountId) return;

    let cancelled = false;

    const fetchAndOpenDetection = async () => {
      try {
        const detection = await detectionsApi.getDetection(search.id!);
        
        if (!cancelled) {
          setSelectedDetection(detection);
          setDetailsDialogOpen(true);
          
          // Clear the URL parameter to prevent re-opening on refresh
          window.history.replaceState({}, '', '/detections');
        }
      } catch (err) {
        console.error('Failed to fetch detection from URL parameter:', err);
        // Could show a toast notification here
      }
    };

    fetchAndOpenDetection();

    return () => {
      cancelled = true;
    };
  }, [search.id, selectedAccountId, navigate]);

  const handleChangePage = (_: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event: React.ChangeEvent<HTMLInputElement>) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const handleCategoryChange = (event: SelectChangeEvent<string>) => {
    setCategory(event.target.value);
    setPage(0);
  };

  const handleChatChange = (event: SelectChangeEvent<string>) => {
    setChatId(event.target.value);
    setPage(0);
  };

  const handleViewDetails = (detection: Detection) => {
    setSelectedDetection(detection);
    setDetailsDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDetailsDialogOpen(false);
    setSelectedDetection(null);
  };

  const handleFeedbackSubmitted = (detection: Detection) => {
    setSelectedDetection(detection);
  };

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

  if (!data) {
    return null;
  }

  return (
    <Container maxWidth="lg">
      <Box sx={{ py: 4 }}>
        <Box sx={{ mb: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Box>
            <Typography variant="h4" component="h1" gutterBottom>
              {t('title')}
            </Typography>
            <Typography variant="body1" sx={{
              color: "text.secondary"
            }}>
              {t('subtitle')}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 2 }}>
            <FormControl sx={{ minWidth: 220 }}>
              <InputLabel shrink>{t('filters.filterByChat')}</InputLabel>
              <Select
                value={chatId}
                label={t('filters.filterByChat')}
                onChange={handleChatChange}
                displayEmpty
                notched
                renderValue={(selected) => {
                  if (!selected) {
                    return t('filters.allChats');
                  }
                  const allChats = [
                    ...(detectionChats?.personalChats || []),
                    ...(detectionChats?.groupChats || []),
                  ];
                  const chat = allChats.find(c => c.chatId === selected);
                  return chat ? formatDisplayName(chat.chatName, chat.chatId, null, t('unknown')) : selected;
                }}
              >
                <MenuItem value="">{t('filters.allChats')}</MenuItem>
                {(detectionChats?.personalChats?.length ?? 0) > 0 && (
                  <ListSubheader>{t('filters.contacts')}</ListSubheader>
                )}
                {detectionChats?.personalChats.map((chat) => (
                  <MenuItem key={chat.chatId} value={chat.chatId}>
                    {formatDisplayName(chat.chatName, chat.chatId, null, t('unknown'))}
                  </MenuItem>
                ))}
                {(detectionChats?.groupChats?.length ?? 0) > 0 && (
                  <ListSubheader>{t('filters.groupChats')}</ListSubheader>
                )}
                {detectionChats?.groupChats.map((chat) => (
                  <MenuItem key={chat.chatId} value={chat.chatId}>
                    {formatDisplayName(chat.chatName, chat.chatId, null, t('unknown'))}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl sx={{ minWidth: 200 }}>
              <InputLabel shrink>{t('filters.filterByCategory')}</InputLabel>
              <Select
                value={category}
                label={t('filters.filterByCategory')}
                onChange={handleCategoryChange}
                displayEmpty
                notched
                renderValue={(selected) => {
                  if (!selected) {
                    return t('filters.allCategories');
                  }
                  return t(`categories.${selected}`);
                }}
              >
                <MenuItem value="">{t('filters.allCategories')}</MenuItem>
                {CATEGORY_KEYS.map((key) => (
                  <MenuItem key={key} value={key}>
                    {t(`categories.${key}`)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Box>
        </Box>

        <Paper>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>{t('table.sender')}</TableCell>
                  <TableCell>{t('table.chat')}</TableCell>
                  <TableCell>{t('table.category')}</TableCell>
                  <TableCell>{t('table.confidence')}</TableCell>
                  <TableCell>{t('table.date')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {!data || data.data.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} align="center">
                      <Typography
                        sx={{
                          color: "text.secondary",
                          py: 4
                        }}>
                        {t('noDetections')}
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  data?.data.map((detection) => (
                    <TableRow
                      key={detection.id}
                      hover
                      onClick={() => handleViewDetails(detection)}
                      sx={{ cursor: 'pointer' }}
                    >
                      <TableCell>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <ContactAvatar
                            name={detection.Message?.senderName || t('unknown')}
                            jid={detection.Message?.senderId}
                            accountId={selectedAccountId}
                            size="small"
                          />
                          {formatDisplayName(
                            detection.Message?.senderName,
                            detection.Message?.senderId,
                            t('unknown')
                          )}
                        </Box>
                      </TableCell>
                      <TableCell>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
                          <Chip
                            label={detection.Message?.chatId?.includes('@g.us') ? (detection.Message?.chatName || t('badges.group')) : t('badges.private')}
                            size="small"
                            variant={detection.Message?.chatId?.includes('@g.us') ? 'filled' : 'outlined'}
                            color={detection.Message?.chatId?.includes('@g.us') ? 'primary' : 'default'}
                            sx={{
                              maxWidth: 200,
                              ...(detection.Message?.chatId?.includes('@g.us') && {
                                bgcolor: '#10B981',
                                color: 'white',
                              }),
                            }}
                          />
                          {detection.Message?.revokedOnWhatsAppAt && (
                            <Tooltip title={t('badges.whatsappDeleted')}>
                              <Chip
                                icon={<DeleteOutlineOutlined />}
                                label={t('badges.whatsappDeleted')}
                                size="small"
                                color="warning"
                                variant="outlined"
                              />
                            </Tooltip>
                          )}
                        </Box>
                      </TableCell>
                      <TableCell>
                        <Chip
                          label={t(`categories.${detection.category}`) || detection.category}
                          color={getCategoryColor(detection.category)}
                          size="small"
                        />
                      </TableCell>
                      <TableCell>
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
                      </TableCell>
                      <TableCell>
                        {new Date(detection.createdAt).toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            rowsPerPageOptions={[10, 20, 50]}
            component="div"
            count={data?.total || 0}
            rowsPerPage={rowsPerPage}
            page={page}
            onPageChange={handleChangePage}
            onRowsPerPageChange={handleChangeRowsPerPage}
          />
        </Paper>

        {/* Detection Details Dialog */}
        <DetectionDetailsDialog
          open={detailsDialogOpen}
          detection={selectedDetection}
          onClose={handleCloseDialog}
          onFeedbackSubmitted={handleFeedbackSubmitted}
        />
      </Box>
    </Container>
  );
}

