# Optional local gateway only — used by docker-compose.scale.yml
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1/api/health/live || exit 1
CMD ["nginx", "-g", "daemon off;"]
