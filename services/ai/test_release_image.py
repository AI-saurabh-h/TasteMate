"""The release image copies files by name, so a new module is easy to forget."""

import ast
import re
from pathlib import Path

HERE = Path(__file__).parent


def imported_by(module: str, found: set[str]) -> set[str]:
    path = HERE / f"{module}.py"
    if module in found or not path.exists():
        return found
    found.add(module)
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        names = (
            [alias.name for alias in node.names]
            if isinstance(node, ast.Import)
            else [node.module or ""]
            if isinstance(node, ast.ImportFrom)
            else []
        )
        for name in names:
            imported_by(name, found)
    return found


def test_release_image_has_every_module_the_service_imports() -> None:
    dockerfile = (HERE.parents[1] / "infra" / "release" / "Dockerfile").read_text(
        encoding="utf-8"
    )
    copied = set(re.findall(r"services/ai/(\w+)\.py", dockerfile))
    needed = imported_by("app", set())
    assert copied == needed
    # The shared data files those modules open must be there too.
    for module in needed:
        source = (HERE / f"{module}.py").read_text(encoding="utf-8")
        for shared in re.findall(r"packages/shared/[\w-]+\.json\"", source):
            assert shared.rstrip('"') in dockerfile, shared
