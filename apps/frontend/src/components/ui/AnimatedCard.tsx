import { Card, CardProps, Box, Skeleton } from '@mui/material';
import { motion, Variants } from 'framer-motion';
import { ReactNode } from 'react';
import { designTokens } from '../../theme';

interface AnimatedCardProps extends Omit<CardProps, 'children'> {
  children: ReactNode;
  loading?: boolean;
  hoverEffect?: boolean;
  delay?: number; // Delay animation in seconds
}

const cardVariants: Variants = {
  hidden: {
    opacity: 0,
    y: 20,
  },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.5,
      ease: 'easeOut',
    },
  },
};

export function AnimatedCard({
  children,
  loading = false,
  hoverEffect = true,
  delay = 0,
  sx,
  ...props
}: AnimatedCardProps) {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (loading) {
    return (
      <Card
        {...props}
        sx={{
          ...sx,
          overflow: 'hidden',
        }}
      >
        <Box sx={{
          p: 3
        }}>
          <Skeleton
            variant="rectangular"
            height={40}
            sx={{
              mb: 2,
              borderRadius: `${designTokens.borderRadius.small}px`,
            }}
          />
          <Skeleton
            variant="rectangular"
            height={80}
            sx={{
              mb: 1,
              borderRadius: `${designTokens.borderRadius.small}px`,
            }}
          />
          <Skeleton
            variant="rectangular"
            height={60}
            sx={{
              borderRadius: `${designTokens.borderRadius.small}px`,
            }}
          />
        </Box>
      </Card>
    );
  }

  return (
    <motion.div
      variants={cardVariants}
      initial={prefersReducedMotion ? 'visible' : 'hidden'}
      animate="visible"
      transition={prefersReducedMotion ? undefined : { delay }}
      whileHover={
        hoverEffect && !prefersReducedMotion
          ? {
              y: -4,
              transition: { duration: 0.2 },
            }
          : undefined
      }
      style={{ height: '100%' }}
    >
      <Card
        {...props}
        sx={{
          height: '100%',
          position: 'relative',
          overflow: 'visible',
          transition: `all ${designTokens.transitions.quick} ease-out`,
          ...sx,
        }}
      >
        {children}
      </Card>
    </motion.div>
  );
}

// Loading skeleton component for AnimatedCard
export function AnimatedCardSkeleton() {
  return (
    <Card>
      <Box sx={{
        p: 3
      }}>
        <Skeleton
          variant="rectangular"
          height={40}
          sx={{
            mb: 2,
            borderRadius: `${designTokens.borderRadius.small}px`,
          }}
          animation="wave"
        />
        <Skeleton
          variant="rectangular"
          height={80}
          sx={{
            mb: 1,
            borderRadius: `${designTokens.borderRadius.small}px`,
          }}
          animation="wave"
        />
        <Skeleton
          variant="rectangular"
          height={60}
          sx={{
            borderRadius: `${designTokens.borderRadius.small}px`,
          }}
          animation="wave"
        />
      </Box>
    </Card>
  );
}
