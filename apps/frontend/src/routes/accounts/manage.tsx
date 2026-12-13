import { useState } from 'react';
import { createRoute, useNavigate, Navigate } from '@tanstack/react-router';
import {
  Container,
  Typography,
  Box,
  Paper,
  List,
  ListItem,
  ListItemText,
  ListItemIcon,
  IconButton,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  DialogContentText,
  TextField,
  Alert,
  Chip,
  CircularProgress,
} from '@mui/material';
import {
  Edit as EditIcon,
  Delete as DeleteIcon,
  Check as CheckIcon,
  Close as CloseIcon,
  Circle as CircleIcon,
  Add as AddIcon,
} from '@mui/icons-material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { rootRoute } from '../__root';
import { accountsApi, WhatsAppAccount } from '../../services/api';
import { useAccountStore } from '../../store/accountStore';
import { useAuthStore } from '../../store/authStore';

export const manageAccountsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/accounts/manage',
  component: ManageAccountsPage,
});

function ManageAccountsPage() {
  const { t } = useTranslation('accounts');
  const { isAuthenticated } = useAuthStore();
  const { accounts, updateAccount, removeAccount, selectedAccountId } = useAccountStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [accountToDelete, setAccountToDelete] = useState<WhatsAppAccount | null>(null);

  const updateMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      accountsApi.updateAccount(id, { name }),
    onSuccess: (updatedAccount) => {
      updateAccount(updatedAccount.id, updatedAccount);
      setEditingId(null);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: accountsApi.deleteAccount,
    onSuccess: () => {
      if (accountToDelete) {
        removeAccount(accountToDelete.id);
      }
      setDeleteConfirmOpen(false);
      setAccountToDelete(null);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
  });

  if (!isAuthenticated()) {
    return <Navigate to="/login" />;
  }

  const handleEditStart = (account: WhatsAppAccount) => {
    setEditingId(account.id);
    setEditName(account.name);
  };

  const handleEditCancel = () => {
    setEditingId(null);
    setEditName('');
  };

  const handleEditSave = (id: string) => {
    if (editName.trim()) {
      updateMutation.mutate({ id, name: editName.trim() });
    }
  };

  const handleDeleteClick = (account: WhatsAppAccount) => {
    setAccountToDelete(account);
    setDeleteConfirmOpen(true);
  };

  const handleDeleteConfirm = () => {
    if (accountToDelete) {
      deleteMutation.mutate(accountToDelete.id);
    }
  };

  const handleDeleteCancel = () => {
    setDeleteConfirmOpen(false);
    setAccountToDelete(null);
  };

  const canAddMore = accounts.length < 3;

  return (
    <Container maxWidth="md">
      <Box sx={{ py: 4 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
          <Typography variant="h4">
            {t('manage.title')}
          </Typography>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => navigate({ to: '/accounts/add' })}
            disabled={!canAddMore}
          >
            {t('manage.addAccount')}
          </Button>
        </Box>

        {!canAddMore && (
          <Alert severity="info" sx={{ mb: 2 }}>
            {t('limit.maxAccountsReached')}
          </Alert>
        )}

        {accounts.length === 0 ? (
          <Paper sx={{ p: 4, textAlign: 'center' }}>
            <Typography
              variant="body1"
              sx={{
                color: "text.secondary",
                mb: 2
              }}>
              {t('manage.noAccounts')}
            </Typography>
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={() => navigate({ to: '/accounts/add' })}
            >
              {t('manage.createAccount')}
            </Button>
          </Paper>
        ) : (
          <Paper>
            <List>
              {accounts.map((account, index) => (
                <ListItem
                  key={account.id}
                  divider={index < accounts.length - 1}
                  sx={{
                    bgcolor: account.id === selectedAccountId ? 'action.selected' : 'transparent',
                  }}
                >
                  <ListItemIcon>
                    <CircleIcon
                      sx={{
                        fontSize: 12,
                        color: account.isConnected ? '#4caf50' : '#9e9e9e'
                      }}
                    />
                  </ListItemIcon>

                  {editingId === account.id ? (
                    <>
                      <TextField
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        size="small"
                        autoFocus
                        fullWidth
                        disabled={updateMutation.isPending}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            handleEditSave(account.id);
                          } else if (e.key === 'Escape') {
                            handleEditCancel();
                          }
                        }}
                      />
                      <IconButton
                        onClick={() => handleEditSave(account.id)}
                        disabled={updateMutation.isPending || !editName.trim()}
                        color="primary"
                      >
                        {updateMutation.isPending ? (
                          <CircularProgress size={20} />
                        ) : (
                          <CheckIcon />
                        )}
                      </IconButton>
                      <IconButton
                        onClick={handleEditCancel}
                        disabled={updateMutation.isPending}
                      >
                        <CloseIcon />
                      </IconButton>
                    </>
                  ) : (
                    <>
                      <ListItemText
                        primary={
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            {account.name}
                            {account.id === selectedAccountId && (
                              <Chip
                                label={t('manage.selected')}
                                size="small"
                                color="primary"
                                sx={{ height: 20 }}
                              />
                            )}
                          </Box>
                        }
                        secondary={
                          account.phoneNumber
                            ? t('manage.connectedWith', { phoneNumber: account.phoneNumber })
                            : t('manage.notConnected')
                        }
                      />
                      <IconButton
                        onClick={() => handleEditStart(account)}
                        size="small"
                      >
                        <EditIcon fontSize="small" />
                      </IconButton>
                      <IconButton
                        onClick={() => handleDeleteClick(account)}
                        size="small"
                        color="error"
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </>
                  )}
                </ListItem>
              ))}
            </List>
          </Paper>
        )}

        <Box sx={{ mt: 3, display: 'flex', gap: 2 }}>
          <Button
            variant="outlined"
            onClick={() => navigate({ to: '/' })}
          >
            {t('manage.backToDashboard')}
          </Button>
          <Button
            variant="outlined"
            onClick={() => navigate({ to: '/whatsapp-setup' })}
            disabled={!selectedAccountId}
          >
            {t('manage.setupWhatsApp')}
          </Button>
        </Box>
      </Box>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteConfirmOpen}
        onClose={handleDeleteCancel}
      >
        <DialogTitle>{t('manage.deleteDialog.title')}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {t('manage.deleteDialog.content', { name: accountToDelete?.name })}
          </DialogContentText>
          <DialogContentText component="div" sx={{ mt: 2 }}>
            <ul style={{ marginTop: 0, marginBottom: 0, paddingLeft: 20 }}>
              {(t('manage.deleteDialog.points', { returnObjects: true }) as string[]).map((point, index) => (
                <li key={index}>{point}</li>
              ))}
            </ul>
          </DialogContentText>
          <DialogContentText sx={{ mt: 2, fontWeight: 'bold', color: 'error.main' }}>
            {t('manage.deleteDialog.warning')}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={handleDeleteCancel}
            disabled={deleteMutation.isPending}
          >
            {t('manage.deleteDialog.cancel')}
          </Button>
          <Button
            onClick={handleDeleteConfirm}
            color="error"
            variant="contained"
            disabled={deleteMutation.isPending}
            startIcon={deleteMutation.isPending ? <CircularProgress size={20} /> : undefined}
          >
            {deleteMutation.isPending ? t('manage.deleteDialog.deleting') : t('manage.deleteDialog.confirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}
