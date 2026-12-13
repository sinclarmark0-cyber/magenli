import { Card, CardContent, Typography, Box } from '@mui/material';
import { ReactNode } from 'react';
import { designTokens } from '../../theme';

interface StatisticsCardProps {
  title: string;
  value: number | string;
  icon: ReactNode;
  color?: string;
  subtitle?: string;
}

export function StatisticsCard({
  title,
  value,
  icon,
  color = 'primary.main',
  subtitle,
}: StatisticsCardProps) {
  return (
    <Card
      sx={{
        height: '100%',
        transition: `box-shadow ${designTokens.transitions.quick} ease-out`,
        '&:hover': {
          boxShadow: designTokens.shadows.level2,
        },
      }}
    >
      <CardContent sx={{ py: { xs: 1.5, sm: 2 }, px: { xs: 2, sm: 2.5 } }}>
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: { xs: 1.5, sm: 2 }
          }}>
          <Box
            sx={{
              p: { xs: 1, sm: 1.5 },
              borderRadius: `${designTokens.borderRadius.small}px`,
              backgroundColor: `${color}15`,
              color: color,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {icon}
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="body2"
              sx={{
                color: "text.secondary",
                letterSpacing: '0.01em'
              }}>
              {title}
            </Typography>
            <Typography variant="body1" sx={{
              fontWeight: 500
            }}>
              {value}
            </Typography>
            {subtitle && (
              <Typography variant="caption" sx={{
                color: "text.secondary"
              }}>
                {subtitle}
              </Typography>
            )}
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}
