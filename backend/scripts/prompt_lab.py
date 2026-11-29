"""
CLI Prompt Lab (TS-04): Inspect compiled v2 prompts and applied/dropped reports with zero API calls.
Usage: python scripts/prompt_lab.py --room living_room --style japandi --provider gemini
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.ai.prompts.builder import build_design_prompt
from app.ai.prompts.options import DesignOptions


def main() -> None:
    parser = argparse.ArgumentParser(description="Inspect RoomCanvas v2 prompts offline.")
    parser.add_argument("--room", default="living_room")
    parser.add_argument("--style", default="japandi")
    parser.add_argument("--provider", default="gemini", choices=["gemini", "replicate"])
    parser.add_argument("--opts", default=None, help="Path to JSON file with DesignOptions")
    args = parser.parse_args()

    opts_data = {"room_type": args.room, "style_id": args.style}
    if args.opts:
        with open(args.opts, "r", encoding="utf-8") as f:
            opts_data.update(json.load(f))

    opts = DesignOptions(**opts_data).validate_and_clean()
    built = build_design_prompt(args.provider, opts, args.style)

    print("=" * 70)
    print(f"PROVIDER: {args.provider} | VERSION: {built.version} | WORDS: {built.words}")
    print(f"APPLIED:  {built.applied}")
    print(f"DROPPED:  {built.dropped}")
    print("-" * 70)
    print(built.text)
    print("=" * 70)


if __name__ == "__main__":
    main()
