FROM node:22-slim

WORKDIR /app

# No runtime dependencies: the server uses only the Node standard library.
COPY package.json ./
COPY server.js ./
COPY lib ./lib
COPY data ./data
COPY public ./public

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["node", "server.js"]
