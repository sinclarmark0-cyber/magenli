import { Button, ButtonProps, CircularProgress } from '@mui/material';
import { motion } from 'framer-motion';
import { ReactNode } from 'react';
import { designTokens } from '../../theme';

interface GradientButtonProps extends Omit<ButtonProps, 'variant'> {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'accent' | 'success';
  loading?: boolean;
  fullWidth?: boolean;
}

export function GradientButton({
  children,
  variant = 'primary',
  loading = false,
  disabled = false,
  fullWidth = false,
  onClick,
  ...props
}: GradientButtonProps) {
  const getGradient = () => {
    switch (variant) {
      case 'primary':
        return designTokens.colors.primary.gradient;
      case 'secondary':
        return designTokens.colors.secondary.gradient;
      case 'accent':
        return designTokens.colors.accent.gradient;
      case 'success':
        return designTokens.colors.success.gradient;
      default:
        return designTokens.colors.primary.gradient;
    }
  };

  return (
    <motion.div
      whileHover={{ scale: disabled || loading ? 1 : 1.02 }}
      whileTap={{ scale: disabled || loading ? 1 : 0.98 }}
      transition={{ duration: 0.15 }}
      style={{ width: fullWidth ? '100%' : 'auto' }}
    >
      <Button
        {...props}
        disabled={disabled || loading}
        onClick={onClick}
        fullWidth={fullWidth}
        sx={{
          background: getGradient(),
          color: 'white',
          fontWeight: 600,
          padding: '12px 32px',
          borderRadius: `${designTokens.borderRadius.small}px`,
          textTransform: 'none',
          fontSize: '1rem',
          boxShadow: designTokens.shadows.level2,
          border: 'none',
          position: 'relative',
          overflow: 'hidden',
          transition: `all ${designTokens.transitions.quick} ease-out`,
          '&:hover': {
            background: getGradient(),
            boxShadow: designTokens.shadows.level3,
            filter: 'brightness(1.05)',
          },
          '&:active': {
            boxShadow: designTokens.shadows.level1,
          },
          '&:disabled': {
            background: 'rgba(0, 0, 0, 0.12)',
            color: 'rgba(0, 0, 0, 0.26)',
            boxShadow: 'none',
          },
          '&::before': {
            content: '""',
            position: 'absolute',
            top: 0,
            left: '-100%',
            width: '100%',
            height: '100%',
            background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.2), transparent)',
            transition: 'left 0.5s',
          },
          '&:hover::before': {
            left: '100%',
          },
          ...props.sx,
        }}
      >
        {loading ? (
          <>
            <CircularProgress
              size={20}
              sx={{
                color: 'white',
                mr: 1,
              }}
            />
            Loading...
          </>
        ) : (
          children
        )}
      </Button>
    </motion.div>
  );
}
