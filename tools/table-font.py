"""Check the table font or rebuild it from the licensed upstream TTF."""
import argparse
import hashlib
import json
import subprocess
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen

try:
    import brotli  # Required by fontTools for WOFF2.
    from fontTools import subset
    from fontTools.ttLib import TTFont
except ImportError:
    raise SystemExit("Run python -m pip install fonttools==4.58.5 Brotli==1.1.0")

ROOT = Path(__file__).resolve().parents[1]
FONT = ROOT / "apps/web/src/art/resource-labels.woff2"
URL = ("https://raw.githubusercontent.com/google/fonts/"
       "406197b91ff39a93061c2c2eeaee67ddf2ae1f0d/ofl/mashanzheng/MaShanZheng-Regular.ttf")
SHA256 = "6d2546bb189c732a8ca29af9e22457b152387d158aa459e4ac2ce1e51788b7fb"


def coverage(font):
    return set(map(chr, font.getBestCmap()))


def build(source, required):
    if source:
        data = source.read_bytes()
    else:
        with urlopen(URL, timeout=45) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise SystemExit("Unexpected TTF checksum. See THIRD_PARTY_NOTICES.md")
    font = TTFont(BytesIO(data), recalcTimestamp=False)
    missing = required - coverage(font)
    if missing:
        raise SystemExit("原字体缺字，未写入：" + "".join(sorted(missing)))
    cutter = subset.Subsetter()
    cutter.populate(text="".join(sorted(required)))
    cutter.subset(font)
    font.flavor = "woff2"
    output = BytesIO()
    font.save(output)
    output.seek(0)
    if not required <= coverage(TTFont(output)):
        raise SystemExit("生成后仍缺字，未写入")
    if output.getvalue() != FONT.read_bytes():
        FONT.write_bytes(output.getvalue())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", action="store_true")
    parser.add_argument("--source", type=Path, help="local MaShanZheng-Regular.ttf")
    args = parser.parse_args()
    if args.source and not args.build:
        parser.error("--source requires --build")
    sources = json.loads(subprocess.check_output(["node", "tools/table-font-text.mjs"], cwd=ROOT))
    if not sources:
        raise SystemExit("未扫描到汉字，请检查源码目录")
    existing = coverage(TTFont(FONT))
    missing = sorted(sources.keys() - existing)
    print(f"源码需要 {len(sources)} 字，当前字库 {len(existing)} 字，缺 {len(missing)} 字")
    if args.build:
        build(args.source, existing.union(sources))
        print(f"已验证 {FONT.name}，共 {len(coverage(TTFont(FONT)))} 字")
    elif missing:
        for char in missing:
            print(f"{char} U+{ord(char):04X}  {sources[char]}")
        raise SystemExit("请运行 pnpm font:build 补字")


if __name__ == "__main__":
    main()
