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

export const signupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signup',
  component: SignupPage,
});

function SignupPage() {
  const { t } = useTranslation('auth');
  const { isAuthenticated, setUser } = useAuthStore();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const registerMutation = useMutation({
    mutationFn: authApi.register,
    onSuccess: (data) => {
      queryClient.clear();
      setUser(data.user);

      if (data.user.language && ['en', 'he', 'ru'].includes(data.user.language)) {
        useLanguageStore.getState().setLanguage(data.user.language as Language);
      }

      navigate({ to: '/' });
    },
  });

  const passwordChecks = {
    minLength: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /\d/.test(password),
  };
  const isPasswordValid = Object.values(passwordChecks).every(Boolean);
  const usernameValid = /^[a-zA-Z0-9_-]{3,30}$/.test(username);

  const getErrorMessage = () => {
    if (validationError) return validationError;
    if (!registerMutation.error) return null;
    const error = registerMutation.error as any;
    return error.response?.data?.message || t('signup.userExists');
  };

  if (isAuthenticated()) {
    return <Navigate to="/" />;
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (!isPasswordValid) {
      setValidationError(t('signup.passwordRequirements'));
      return;
    }
    if (password !== confirmPassword) {
      setValidationError(t('signup.passwordMismatch'));
      return;
    }

    registerMutation.mutate({
      username,
      ...(email.trim() ? { email: email.trim() } : {}),
      password,
    });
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
        <Typography variant="h5" sx={{ mb: 1 }}>
          {t('signup.title')}
        </Typography>
        <Typography
          variant="body1"
          sx={{
            color: "text.secondary",
            mb: 3
          }}>
          {t('signup.subtitle')}
        </Typography>
        <Box component="form" onSubmit={handleSubmit} sx={{ width: '100%', maxWidth: 400 }}>
          {getErrorMessage() && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {getErrorMessage()}
            </Alert>
          )}
          <TextField
            margin="normal"
            required
            fullWidth
            id="username"
            label={t('signup.username')}
            name="username"
            autoComplete="username"
            autoFocus
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              if (validationError) setValidationError(null);
            }}
            helperText={t('signup.usernameRequirements')}
            error={username.length > 0 && !usernameValid}
          />
          <TextField
            margin="normal"
            fullWidth
            id="email"
            label={t('signup.email')}
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <TextField
            margin="normal"
            required
            fullWidth
            name="password"
            label={t('signup.password')}
            type="password"
            id="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (validationError) setValidationError(null);
            }}
          />
          <Box sx={{ mt: 1, mb: 1 }}>
            <Typography variant="caption" sx={{
              color: "text.secondary"
            }}>
              {t('signup.passwordRequirements')}
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 3 }}>
              <Typography component="li" variant="caption" color={passwordChecks.minLength ? 'success.main' : 'text.secondary'}>
                {t('signup.passwordMinLength')}
              </Typography>
              <Typography component="li" variant="caption" color={passwordChecks.uppercase ? 'success.main' : 'text.secondary'}>
                {t('signup.passwordUppercase')}
              </Typography>
              <Typography component="li" variant="caption" color={passwordChecks.lowercase ? 'success.main' : 'text.secondary'}>
                {t('signup.passwordLowercase')}
              </Typography>
              <Typography component="li" variant="caption" color={passwordChecks.number ? 'success.main' : 'text.secondary'}>
                {t('signup.passwordNumber')}
              </Typography>
            </Box>
          </Box>
          <TextField
            margin="normal"
            required
            fullWidth
            name="confirmPassword"
            label={t('signup.confirmPassword')}
            type="password"
            id="confirmPassword"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              if (validationError) setValidationError(null);
            }}
            error={confirmPassword.length > 0 && password !== confirmPassword}
            helperText={confirmPassword.length > 0 && password !== confirmPassword ? t('signup.passwordMismatch') : undefined}
          />
          <Button
            type="submit"
            fullWidth
            variant="contained"
            sx={{ mt: 2, mb: 2 }}
            disabled={registerMutation.isPending || !usernameValid || !isPasswordValid || password !== confirmPassword}
          >
            {registerMutation.isPending ? t('signup.creatingAccount') : t('signup.signUp')}
          </Button>
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 0.5 }}>
            <Typography variant="body2" sx={{
              color: "text.secondary"
            }}>
              {t('signup.hasAccount')}
            </Typography>
            <MuiLink component={RouterLink} to="/login" variant="body2" underline="hover">
              {t('signup.signIn')}
            </MuiLink>
          </Box>
        </Box>
      </Box>
    </Container>
  );
}
