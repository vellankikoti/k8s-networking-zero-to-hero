"""MkDocs hooks that turn this repository into the network.learnk8s.in website.

The module READMEs stay the single source of truth: they are read straight from
the repository (no copies), and only adjusted in memory while the site builds.

  on_files          add the root README (home page), every module README, the
                    diagrams (docs/images) and the animations (served at /animations/)
  on_page_markdown  * relative links to manifests, scripts and folders -> GitHub,
                      so a click shows the file instead of downloading it
                    * links to the animations -> this site's /animations/
                    * GitHub-style <details> blocks -> collapsible admonitions
"""
import os
import re
import posixpath

from mkdocs.structure.files import File

REPO = "https://github.com/vellankikoti/k8s-networking-zero-to-hero"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODULE_DIR = re.compile(r"^(\d\d-[a-z0-9-]+|big-picture)$")
ASSET_EXT = (".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp")


def _add(files, config, src_dir, path, dest=None):
    f = File(path, src_dir, config["site_dir"], config["use_directory_urls"])
    if dest:
        f.dest_uri = dest
        f.abs_dest_path = os.path.normpath(os.path.join(config["site_dir"], dest))
        f.url = dest
    files.append(f)


def on_files(files, config):
    _add(files, config, ROOT, "README.md")
    for name in sorted(os.listdir(ROOT)):
        if MODULE_DIR.match(name) and os.path.isfile(os.path.join(ROOT, name, "README.md")):
            _add(files, config, ROOT, f"{name}/README.md")
    for dirpath, _, names in os.walk(os.path.join(ROOT, "docs")):
        for n in names:
            rel = os.path.relpath(os.path.join(dirpath, n), ROOT).replace(os.sep, "/")
            if rel.startswith("docs/images/") and n.endswith(ASSET_EXT):
                _add(files, config, ROOT, rel)
            elif rel.startswith("docs/animations/") and not n.endswith(".md"):
                _add(files, config, ROOT, rel, dest="animations/" + rel[len("docs/animations/"):])
            elif rel.startswith("docs/explorer/") and not n.endswith(".md"):
                _add(files, config, ROOT, rel, dest="explorer/" + rel[len("docs/explorer/"):])
    return files


LINK = re.compile(r"(!?)\[([^\]]*)\]\(([^)\s]+)\)")
ANIM_ABS = re.compile(r"https://(?:vellankikoti\.github\.io/k8s-networking-zero-to-hero|network\.learnk8s\.in)/animations/")


def _rewrite_link(m, page_dir):
    bang, text, target = m.groups()
    if bang or re.match(r"^[a-z]+:|^#|^/", target):
        return m.group(0)
    path, frag = (target.split("#", 1) + [""])[:2]
    repo_path = posixpath.normpath(posixpath.join(page_dir, path))
    if repo_path.startswith("docs/animations") and not repo_path.endswith(".md"):
        rest = repo_path[len("docs/animations"):].lstrip("/").replace("index.html", "")
        new = "/animations/" + rest
    elif repo_path.startswith("docs/images/"):
        return m.group(0)
    elif path.endswith(".md") and (repo_path == "README.md" or (
            MODULE_DIR.match(repo_path.split("/")[0]) and repo_path.endswith("/README.md"))):
        return m.group(0)  # a page of this site
    else:
        is_dir = path.endswith("/") or os.path.isdir(os.path.join(ROOT, repo_path))
        new = f"{REPO}/{'tree' if is_dir else 'blob'}/main/{repo_path}"
    return f"[{text}]({new}{'#' + frag if frag else ''})"


DETAILS = re.compile(
    r"<details>\s*<summary>(?:<b>)?(.*?)(?:</b>)?</summary>\s*\n(.*?)\n</details>", re.S
)


def _details(m):
    title = re.sub(r"<[^>]+>", "", m.group(1)).strip().replace('"', "'")
    body = "\n".join(("    " + l) if l.strip() else "" for l in m.group(2).strip("\n").split("\n"))
    kind = "tip" if "hint" in title.lower() else "success" if title.startswith("✅") else "question"
    return f'??? {kind} "{title}"\n\n{body}\n'


def on_page_markdown(markdown, page, config, files):
    src = page.file.src_uri
    page_dir = posixpath.dirname(src)
    # links to the animations: always to this site's copy (served at /animations/)
    markdown = ANIM_ABS.sub("/animations/", markdown)
    # rewrite links outside fenced code blocks only
    parts = re.split(r"(^```.*?^```)", markdown, flags=re.S | re.M)
    for i in range(0, len(parts), 2):
        parts[i] = LINK.sub(lambda m: _rewrite_link(m, page_dir), parts[i])
    markdown = "".join(parts)
    return DETAILS.sub(_details, markdown)
