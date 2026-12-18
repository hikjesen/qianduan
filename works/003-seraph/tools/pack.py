"""Bundle the gallery entry and component into a single offline HTML file."""
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
page = (root / "index.html").read_text(encoding="utf-8")
script = (root / "seraph.js").read_text(encoding="utf-8")
tag = '<script src="seraph.js"></script>'
assert page.count(tag) == 1 and "</script" not in script.lower()
out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("Seraph.html")
out.write_text(page.replace(tag, "<script>\n" + script + "</script>"), encoding="utf-8")
print(out.resolve())
