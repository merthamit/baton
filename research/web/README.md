# The study on the web

One address for everybody. Nurses type their entry code and see only their own session. The research team signs in
and does everything there: experts, participants, backup, report and the analysis in R.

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
- The password in `.env` is the admin's (name: `admin`). Change it there and run `docker compose up -d`; every sign-in ends
  at once. A sign-in lasts 12 hours.
- Everybody changes their own password under Profilim, the admin too. Forgotten: a new password in `.env` replaces the
  admin's; for others remove the account and let them register again.
- Others register on the first page (Kayıt ol) and see nothing until the admin gives them a role under Members: *report only* (explanation,
  report, analysis) or *researcher* (everything except the members and the visits, also deleting). Removing somebody ends their access at
  once. Accounts are in `data/veri/accounts`, passwords only as a hash.
- The admin sees under Visits who of the research team was here, when, and what they downloaded (no addresses, nothing about
  nurses; the newest 1000 lines, in the same folder). The page where people register says so.
- Before real participants: ethics approval, and permission to keep the answers on this server and in its country.
