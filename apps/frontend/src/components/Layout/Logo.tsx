import { Box, Typography } from '@mui/material';
import { designTokens } from '../../theme';

interface LogoProps {
  variant?: 'full' | 'short';
  sx?: any;
}

export function Logo({ variant = 'full', sx }: LogoProps) {
  const isShort = variant === 'short';

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        ...sx,
      }}
    >
      {/* Bell logo mark */}
      <Box
        sx={{
          width: isShort ? 32 : 40,
          height: isShort ? 32 : 40,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Box
          component="svg"
          viewBox="0 0 100 100"
          sx={{
            width: '100%',
            height: '100%',
            display: 'block',
          }}
        >
          <circle cx="50" cy="50" r="50" fill="#25D366" />
          <g fill="#ffffff">
            <path d="M50 24c-8 0-14 6-14 14v18l-7 9v2h42v-2l-7-9V38c0-8-6-14-14-14z" />
            <path d="M45 71c0 2.8 2.2 5 5 5s5-2.2 5-5z" />
            <circle cx="50" cy="32" r="3.5" />
          </g>
        </Box>
      </Box>

      {/* App Name with gradient text */}
      <Typography
        variant={isShort ? 'body1' : 'h6'}
        sx={{
          fontWeight: 700,
          background: designTokens.colors.primary.gradient,
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          backgroundClip: 'text',
          fontFamily: '"Plus Jakarta Sans", Inter, sans-serif',
          letterSpacing: '-0.5px',
        }}
      >
        {isShort ? 'Magenli' : 'Magenli'}
      </Typography>
    </Box>
  );
}
