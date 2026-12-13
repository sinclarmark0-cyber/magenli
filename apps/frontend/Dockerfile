# Production stage - serve pre-built files with nginx
# NOTE: Build locally with `pnpm build` before running docker build
FROM nginx:alpine
WORKDIR /usr/share/nginx/html

# Copy pre-built application (built locally)
COPY apps/frontend/dist /usr/share/nginx/html

# Copy nginx configuration
COPY deploy/nginx/conf.d/default.conf /etc/nginx/conf.d/default.conf

# Expose port 80
EXPOSE 80

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget --quiet --tries=1 --spider http://localhost/ || exit 1

# Start nginx
CMD ["nginx", "-g", "daemon off;"]
