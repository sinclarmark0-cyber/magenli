import { useState } from 'react';
import { createRoute, Link as RouterLink, Navigate, useNavigate } from '@tanstack/react-router';
import { Container, Typography, Box, TextField, Button, Alert, Link as MuiLink } from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { rootRoute } from './__root';
import { authApi } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { useLanguageStore, type Language } from '../store/languageStore';
import { queryClient } from '../App';
import { Logo } from '../components/Layout';

export const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
});

function LoginPage() {
  const { t, i18n } = useTranslation('auth');
  const { isAuthenticated, setUser } = useAuthStore();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const loginMutation = useMutation({
    mutationFn: authApi.login,
    onSuccess: (data) => {
      // Clear any cached data from previous user before setting new auth
      queryClient.clear();

      // Store user info (token is automatically set in httpOnly cookie by backend)
      setUser(data.user);

      // Apply the user's saved language preference
      if (data.user.language && ['en', 'he', 'ru'].includes(data.user.language)) {
        useLanguageStore.getState().setLanguage(data.user.language as Language);
      }

      navigate({ to: '/' });
    },
  });

  // Extract error message from backend response
  const getErrorMessage = () => {
    if (!loginMutation.error) return null;
    const error = loginMutation.error as any;
    // Backend sends detailed error messages in response.data.message
    return error.response?.data?.message || t('login.invalidCredentials');
  };

  if (isAuthenticated()) {
    return <Navigate to="/" />;
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loginMutation.mutate({ username, password });
  };

  return (
    <Container maxWidth="sm">
      <Box
        sx={{
          marginTop: 8,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <Box sx={{ mb: 3 }}>
          <Logo variant="full" />
        </Box>
        <Typography
          variant="body1"
          sx={{
            color: "text.secondary",
            mb: 3
          }}>
          {t('login.subtitle')}
        </Typography>
        <Box component="form" onSubmit={handleSubmit} sx={{ width: '100%', maxWidth: 400 }}>
          {loginMutation.isError && getErrorMessage() && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {getErrorMessage()}
            </Alert>
          )}
          <TextField
            margin="normal"
            required
            fullWidth
            id="username"
            label={t('login.username')}
            name="username"
            autoComplete="username"
            autoFocus
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <TextField
            margin="normal"
            required
            fullWidth
            name="password"
            label={t('login.password')}
            type="password"
            id="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button
            type="submit"
            fullWidth
            variant="contained"
            sx={{ mt: 2, mb: 2 }}
            disabled={loginMutation.isPending}
          >
            {loginMutation.isPending ? t('login.signingIn') : t('login.signIn')}
          </Button>
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 0.5 }}>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>
              {t('login.noAccount')}
            </Typography>
            <MuiLink
              component={RouterLink}
              to="/signup"
              variant="body2"
              underline="hover"
            >
              {t('login.signUp')}
            </MuiLink>
          </Box>
        </Box>
      </Box>
    </Container>
  );
}

