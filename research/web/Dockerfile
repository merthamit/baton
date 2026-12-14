# Baton's study for the web: the server, the pages and R with the packages of the analysis in one image (amd64 and arm64).
#   docker build -f research/web/Dockerfile -t baton-study .
FROM --platform=$BUILDPLATFORM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS server
WORKDIR /baton
COPY global.json Directory.Build.props ./
COPY src/ src/
RUN dotnet publish src/Baton.Api -c Release -o /app -p:UseAppHost=false

# Ubuntu 26.04: the first one with every R package of the analysis (DHARMa is not in 24.04).
FROM mcr.microsoft.com/dotnet/aspnet:10.0-resolute
RUN apt-get update \
 && apt-get install -y --no-install-recommends r-base-core r-cran-lme4 r-cran-lmertest r-cran-emmeans r-cran-glmmtmb r-cran-ordinal r-cran-dharma \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir /data && chown $APP_UID /data
COPY --from=server /app /app
COPY --from=web /web/dist /app/wwwroot
COPY research/analysis /analysis
COPY research/web/start.sh /start.sh
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:8080 \
    Baton__Source=InMemory \
    Baton__StudyFile=/data/vakalar.json \
    Baton__StudyDataPath=/data/veri \
    Baton__StudyBackupPath=/data/yedek \
    Baton__Rscript=/usr/bin/Rscript \
    Baton__AnalysisPath=/analysis
USER $APP_UID
EXPOSE 8080
VOLUME /data
ENTRYPOINT ["sh", "/start.sh"]
