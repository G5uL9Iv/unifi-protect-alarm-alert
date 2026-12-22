# Builds the container. Works on any host that runs containers.
# Node 26 gets security fixes until April 30, 2029. Use a newer version after that.
FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080

# Install exactly the versions in package-lock.json; the build fails if they differ.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY src ./src

# Run as the image's built-in unprivileged user. The files stay owned by root, so
# the app cannot change its own code.
USER node

EXPOSE 8080

# Used by Docker itself. Hosts such as App Platform do their own check of /health.
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["node", "src/server.mjs"]
