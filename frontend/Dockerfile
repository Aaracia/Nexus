FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
# Work around npm optional-dependency bug (missing @rollup/rollup-*-musl on this
# platform): drop the lockfile so npm re-resolves the correct native binaries.
RUN rm -f package-lock.json && npm install

COPY . .

EXPOSE 5173

CMD ["npm", "run", "dev"]
