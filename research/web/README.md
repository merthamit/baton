# The study on the web

One address for everybody. Nurses type their entry code and see only their own session. The researcher signs in with a
password and does everything there: experts, participants, backup, report and the analysis in R.

What it needs: a 64-bit Linux server (Intel/AMD or ARM) with 2 GB of memory, a disk that is kept, Docker, and an address
that points to it. Hosts that forget their disk when they sleep or restart are only good for showing made-up data.

```
git clone <this repository> baton && cd baton/research/web
cp .env.example .env          # the address and the password
mkdir data && sudo chown 1654 data
cp <your case file> data/vakalar.json
docker compose up -d --build
```

- `data/` holds the cases, the answers (`veri`) and the automatic copy (`yedek`). It is git-ignored and never in the image.
- The automatic copy is on the same disk. Download a backup from the researcher's screen after every day with participants.
- `BATON_MADE_UP=true` marks everything as invented. Use a second folder for it; never mix invented and real answers.
- After the experts' decisions are written into the case file, Baton starts again by itself.
- Someone who has the password can read and delete every answer. Change it in `.env` and run `docker compose up -d`; every
  sign-in ends at once. A sign-in lasts 12 hours.
- Before real participants: ethics approval, and permission to keep the answers on this server and in its country.
