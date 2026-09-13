FROM node:20-slim

WORKDIR /app

COPY frontend/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm install

COPY frontend/ ./

EXPOSE 3000

CMD ["npm", "run", "dev"]
