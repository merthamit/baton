"""python -m batonmodel run|synth|demo — see research/model/README.md."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .advisory import ALERT_AT, QUIET_BELOW
from .data import OUTCOMES, MissingTable
from .pipeline import TooFewEvents, run
from .synthetic import write_synthetic


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m batonmodel", description="Baton WP3: ED deterioration model vs NEWS2.")
    commands = parser.add_subparsers(dest="command", required=True)

    run_cmd = commands.add_parser("run", help="Fit and evaluate on a MIMIC-IV-ED folder; writes aggregate tables only.")
    run_cmd.add_argument("--data", required=True, type=Path, help="Folder with ed/, hosp/ and icu/ as downloaded from PhysioNet.")
    run_cmd.add_argument("--out", default=Path("results"), type=Path)
    run_cmd.add_argument("--outcome", default="critical", choices=list(OUTCOMES))
    run_cmd.add_argument("--boots", default=200, type=int, help="Bootstrap samples for the AUROC interval.")
    run_cmd.add_argument("--seed", default=42, type=int)
    run_cmd.add_argument("--with-acuity", action="store_true", help="Also use the triage nurse's ESI acuity.")
    run_cmd.add_argument("--quiet-below", default=QUIET_BELOW, type=float, help="WP4: below this risk the model is confidently low.")
    run_cmd.add_argument("--alert-at", default=ALERT_AT, type=float, help="WP4: at or above this risk the model alerts.")

    synth = commands.add_parser("synth", help="Write a synthetic dataset in the same layout.")
    synth.add_argument("--out", default=Path("data/synthetic"), type=Path)
    synth.add_argument("--stays", default=20000, type=int)
    synth.add_argument("--seed", default=42, type=int)

    demo = commands.add_parser("demo", help="synth + run, to see the whole pipeline without real data.")
    demo.add_argument("--root", default=Path("."), type=Path)
    demo.add_argument("--stays", default=20000, type=int)
    demo.add_argument("--boots", default=200, type=int)

    args = parser.parse_args(argv)
    try:
        if args.command == "run":
            out = run(args.data, args.out, args.outcome, args.boots, args.seed, args.with_acuity, args.quiet_below, args.alert_at)
        elif args.command == "synth":
            out = write_synthetic(args.out, args.stays, args.seed)
        else:
            data = write_synthetic(args.root / "data" / "synthetic", args.stays)
            out = run(data, args.root / "results" / "synthetic", boots=args.boots)
    except (MissingTable, TooFewEvents) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    print(f"Written to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
