FROM node:22-alpine AS dependencies

WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM dependencies AS builder

COPY . .
RUN pnpm run build:linux && node scripts/copy-akinator-runtime.mjs && node scripts/test-akinator-build.mjs

FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# Akinator's transport loads compressed runtime data which static tracing can
# otherwise miss. Fail the image build, not the live API, if it is incomplete.
RUN cd .next && node --input-type=module -e "const {readdirSync}=await import('node:fs'); const names=readdirSync('node_modules'); for(const prefix of ['got-scraping','cheerio']) { const name=names.find(name=>name===prefix||name.startsWith(prefix+'-')); if(!name) throw Error('Missing runtime package: '+prefix); await import(name); } console.log('Akinator runtime dependencies ready')"

EXPOSE 3000
CMD ["node", "server.js"]
