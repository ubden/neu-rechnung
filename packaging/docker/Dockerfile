# syntax=docker/dockerfile:1
# Neu-Rechnung als Server. Bauen aus dem Hauptordner: docker build -f packaging/docker/Dockerfile -t neu-rechnung .

# Bis auf koffi ist alles reines JavaScript und WebAssembly. Deshalb genügt ein Bau für alle Prozessoren.
FROM --platform=$BUILDPLATFORM node:24-trixie-slim AS bau
WORKDIR /bau
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json vite.config.ts LICENSE NOTICE ./
COPY packaging/notices-head.md packaging/
COPY packaging/web packaging/web
COPY scripts scripts
COPY src src
COPY resources resources
RUN npm run build:server && npm run notices -- THIRD_PARTY_NOTICES.md pg
# Nur, was der Server zur Laufzeit lädt. Das Programm-Update gibt es hier nicht.
# koffi ruft ERiC auf, falls der Betreiber einen Ordner angibt. ERiC gibt es unter Linux nur für x64, deshalb ist der Baustein dafür immer dabei.
RUN npm ci --omit=dev --ignore-scripts --os=linux --cpu=x64 && test -d node_modules/@koromix/koffi-linux-x64 \
  && rm -rf node_modules/electron-updater node_modules/koffi/src node_modules/koffi/vendor node_modules/koffi/doc \
  && find node_modules -type f \( -name '*.map' -o -name '*.ts' -o -name '*.md' -o -name '*.flow' \) ! -iname 'licen*' -delete
RUN mkdir -p /leer/daten/tmp /leer/daten/sicherungen /leer/geheim

FROM node:24-trixie-slim
LABEL org.opencontainers.image.title="Neu-Rechnung" \
  org.opencontainers.image.description="E-Rechnungen für Deutschland im eigenen Netz: XRechnung, ZUGFeRD, mehrere Benutzer" \
  org.opencontainers.image.source="https://github.com/ubden/neu-rechnung" \
  org.opencontainers.image.vendor="Ubden®" \
  org.opencontainers.image.licenses="Apache-2.0"
ENV NODE_ENV=production TZ=Europe/Berlin NR_DATA=/daten NR_HOST=0.0.0.0 NR_PORT=8080 TMPDIR=/daten/tmp
COPY --from=bau --chown=node:node /leer/ /
COPY --from=bau /bau/package.json /bau/LICENSE /bau/NOTICE /bau/THIRD_PARTY_NOTICES.md /app/
COPY --from=bau /bau/node_modules /app/node_modules
COPY --from=bau /bau/resources /app/resources
COPY --from=bau /bau/dist-server /app/dist-server
WORKDIR /app/dist-server
USER node
VOLUME ["/daten"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=10s --start-period=90s --start-interval=3s CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.NR_PORT+'/gesund').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["node", "--disable-warning=ExperimentalWarning"]
CMD ["main.mjs"]
