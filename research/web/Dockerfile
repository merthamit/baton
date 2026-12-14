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

FROM mcr.microsoft.com/dotnet/aspnet:10.0-resolute
# Ready-built R packages as they were on one day: the versions of the replication package, so that the web and a computer
# give the same numbers. Ubuntu's own packages are older and move the third digit.
ARG R_PACKAGES=https://packagemanager.posit.co/cran/__linux__/resolute/2026-12-01
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates r-base-core libgomp1 libnlopt0 \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /usr/local/lib/R/site-library \
 && Rscript -e 'options(HTTPUserAgent = sprintf("R/%s R (%s)", getRversion(), paste(getRversion(), R.version$platform, R.version$arch, R.version$os)))' \
            -e 'need <- c("DHARMa", "emmeans", "glmmTMB", "lme4", "lmerTest", "ordinal")' \
            -e 'install.packages(need, lib = "/usr/local/lib/R/site-library", repos = Sys.getenv("R_PACKAGES"), quiet = TRUE)' \
            -e 'for (p in need) library(p, character.only = TRUE)' \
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
