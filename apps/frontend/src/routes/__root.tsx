import { createRootRoute, Outlet } from '@tanstack/react-router';
import { Box } from '@mui/material';
import { AppBar } from '../components/Layout/AppBar';
import { VersionFooter } from '../components/Layout/VersionFooter';
import { BudgetExhaustedBanner } from '../components/Budget/BudgetExhaustedBanner';

export const RootLayout = () => {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <AppBar />
      <BudgetExhaustedBanner />
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          overflow: 'auto',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <Outlet />
      </Box>
      <VersionFooter />
    </Box>
  );
};

export const rootRoute = createRootRoute({
  component: RootLayout,
});

